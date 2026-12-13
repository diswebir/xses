'use strict';

/**
 * کتابخانه نصب — مشترک بین ویزارد و CLI
 * ---------------------------------------------------
 * - runMigrations: اجرای schema.sql به صورت تقسیم‌شده (سازگار با cPanel و
 *   MariaDB نسخه‌های قدیمی‌تر که multipleStatements را در some hosts محدود می‌کنند)
 * - seedBase: تنظیمات اولیه، بسته‌ها
 * - seedExam: درج آزمون NEO PI-R + دامنه‌ها + facet ها + بانک ۴۵۰ سوالی
 */

const fs = require('fs');
const path = require('path');

const loader = require('../src/services/exam/loader');

/** تقسیم SQL به دستورهای جداگانه با احترام به نقل‌قول‌ها/کامنت‌ها */
function splitStatements(sql) {
  const out = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const prev = i > 0 ? sql[i - 1] : '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      cur += ch;
      continue;
    }
    if (inBlockComment) {
      if (ch === '/' && prev === '*') {
        inBlockComment = false;
      }
      cur += ch;
      continue;
    }
    if (!inSingle && !inDouble && !inBacktick) {
      if (ch === '-' && sql[i + 1] === '-') {
        inLineComment = true;
        cur += ch;
        continue;
      }
      if (ch === '#') {
        inLineComment = true;
        cur += ch;
        continue;
      }
      if (ch === '/' && sql[i + 1] === '*') {
        inBlockComment = true;
        cur += ch;
        continue;
      }
    }
    if (ch === "'" && !inDouble && !inBacktick && prev !== '\\') inSingle = !inSingle;
    else if (ch === '"' && !inSingle && !inBacktick && prev !== '\\') inDouble = !inDouble;
    else if (ch === '`' && !inSingle && !inDouble) inBacktick = !inBacktick;
    if (ch === ';' && !inSingle && !inDouble && !inBacktick) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter((s) => stripComments(s).trim().length > 0);
}

function stripComments(s) {
  return s.replace(/--[^\n]*/g, '').replace(/#[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * اجرای مهاجرت‌ها
 * @param {object} adapter آداپتور db
 * @param {string} schemaPath
 */
async function runMigrations(adapter, schemaPath) {
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const statements = splitStatements(sql);
  // اجرای دستورات تنظیمات اتصال جداگانه (SET NAMES / FOREIGN_KEY_CHECKS)
  for (const stmt of statements) {
    const s = stripComments(stmt).trim();
    if (!s) continue;
    await adapter.exec(s + ';');
  }
  // ثبت نسخه
  try {
    await adapter.run(
      'INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?) ON DUPLICATE KEY UPDATE applied_at = VALUES(applied_at)',
      ['1.0.0', new Date().toISOString().slice(0, 19).replace('T', ' ')]
    );
  } catch (e) {
    /* ممکن است جدول وجود نداشته باشد در اسکیمای قدیمی */
  }
}

/** seedBase: بسته‌ها + تنظیمات پیش‌فرض */
async function seedBase(adapter, opts = {}) {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const packages = [
    {
      code: 'starter',
      name: 'بسته شروع (۵۰ مراجع)',
      description: 'مناسب مراکز کوچک و تازه‌کار؛ ۵۰ مراجع و آزمون NEO PI-R.',
      client_limit: 50,
      exam_codes: JSON.stringify(['NEO-PIR']),
      price: 0,
      sort_order: 1,
    },
    {
      code: 'pro',
      name: 'بسته حرفه‌ای (۲۰۰ مراجع)',
      description: 'مناسب کلینیک‌های فعال؛ ۲۰۰ مراجع و آزمون NEO PI-R.',
      client_limit: 200,
      exam_codes: JSON.stringify(['NEO-PIR']),
      price: 0,
      sort_order: 2,
    },
    {
      code: 'enterprise',
      name: 'بسته سازمانی (۱۰۰۰ مراجع)',
      description: 'مناسب سازمان‌ها و مراکز بزرگ؛ ۱۰۰۰ مراجع و آزمون NEO PI-R.',
      client_limit: 1000,
      exam_codes: JSON.stringify(['NEO-PIR']),
      price: 0,
      sort_order: 3,
    },
  ];
  for (const p of packages) {
    await adapter.run(
      `INSERT INTO packages (code, name, description, client_limit, exam_codes, price, status, sort_order, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), client_limit = VALUES(client_limit), exam_codes = VALUES(exam_codes)`,
      [p.code, p.name, p.description, p.client_limit, p.exam_codes, p.price, 'active', p.sort_order, now, now]
    );
  }
  const settings = {
    app_name: opts.appName || 'روان‌سنج',
    allow_center_self_service: '0',
    token_ttl_hours: '48',
    exam_duration_minutes: '45',
    version: '1.0.0',
  };
  for (const [k, v] of Object.entries(settings)) {
    await adapter.run('INSERT INTO settings (skey, svalue, updated_at) VALUES (?,?,?) ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)', [k, v, now]);
  }
}

/** درج آزمون NEO PI-R در صورت نبود */
async function seedExam(adapter) {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  let exam = await adapter.get('SELECT * FROM exams WHERE code = ?', ['NEO-PIR']);
  if (!exam) {
    const res = await adapter.run(
      `INSERT INTO exams (code, name, short_name, description, version, author, question_count, duration_min, min_minutes, status, settings, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        'NEO-PIR',
        'آزمون شخصیت پنج‌عاملی NEO PI-R — فرم بلند تطبیقی',
        'NEO PI-R',
        'پرسشنامه جامع پنج‌عامل شخصیت بر مبنای مدل کاستا و مک‌کری؛ ۲۴۰ سوال استاندارد + ۱۸۰ سوال ذخیره + سوالات اعتبارسنجی پاسخ. اجرا به صورت تطبیقی و با پرسش پراکنده بین زیرمقیاس‌ها.',
        '1.0',
        'Costa & McCrae (adapted)',
        451,
        45,
        8,
        'active',
        JSON.stringify({ minPerFacet: 3, targetPerFacet: 4, maxPerFacet: 8, seTarget: 0.56, maxItems: 155, validityItems: 10 }),
        now,
        now,
      ]
    );
    exam = { id: res.insertId };
  }

  // دامنه‌ها
  const doms = loader.domainRows();
  for (const d of doms) {
    await adapter.run(
      `INSERT INTO domains (exam_id, code, name_fa, short_fa, definition_fa, high_fa, low_fa, color, sort_order)
       VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name_fa = VALUES(name_fa), definition_fa = VALUES(definition_fa), high_fa = VALUES(high_fa), low_fa = VALUES(low_fa)`,
      [exam.id, d.code, d.name_fa, d.short_fa, d.definition_fa, d.high_fa, d.low_fa, d.color, d.sort_order]
    );
  }
  // facet ها
  const fcs = loader.facetRows();
  for (const f of fcs) {
    await adapter.run(
      `INSERT INTO facets (exam_id, code, domain_code, name_fa, short_fa, definition_fa, high_fa, low_fa, sort_order)
       VALUES (?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name_fa = VALUES(name_fa), definition_fa = VALUES(definition_fa), high_fa = VALUES(high_fa), low_fa = VALUES(low_fa)`,
      [exam.id, f.code, f.domain_code, f.name_fa, f.short_fa, f.definition_fa, f.high_fa, f.low_fa, f.sort_order]
    );
  }
  // سوالات: درج دسته‌جمعی فقط در صورت نبود
  const count = await adapter.scalar('SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?', [exam.id]);
  if (Number(count) === 0) {
    const rows = loader.questionRows();
    for (const q of rows) {
      await adapter.run(
        `INSERT INTO questions (exam_id, external_id, facet_code, domain_code, text_fa, reverse, weight, bank_origin, role, validity_type, expected_value, tolerance, difficulty, discrimination, status, sort_order, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          exam.id,
          q.external_id,
          q.facet_code,
          q.domain_code,
          q.text_fa,
          q.reverse,
          q.weight,
          q.bank_origin,
          q.role,
          q.validity_type,
          q.expected_value,
          q.tolerance,
          q.difficulty,
          q.discrimination,
          'active',
          q.sort_order,
          now,
        ]
      );
    }
  }
  return exam.id;
}

/** حذف کامل جداول (برای نصب مجدد — CLI) */
const TABLE_ORDER = [
  'responses', 'integrity_events', 'result_reports', 'sessions', 'tokens', 'clients',
  'questions', 'facets', 'domains', 'norms', 'exams', 'licenses', 'accounts', 'centers',
  'packages', 'audit_logs', 'settings', 'schema_migrations',
];
async function dropAll(adapter) {
  for (const t of TABLE_ORDER) {
    try {
      await adapter.exec(`DROP TABLE IF EXISTS \`${t}\``);
    } catch (e) {
      /* ignore */
    }
  }
}

module.exports = { splitStatements, runMigrations, seedBase, seedExam, dropAll, TABLE_ORDER };

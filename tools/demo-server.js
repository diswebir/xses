'use strict';

/**
 * سرور دمو برای بازبینی بصری (Preview)
 * ---------------------------------------------------
 * فقط برای محیط توسعه/بازبینی — روی هاست واقعی از server.js استفاده می‌شود.
 * پایگاه‌داده: MariaDB-WASM در حافظه + داده نمونه کامل (مرکز، مراجع، آزمون، گزارش)
 */

const fs = require('fs');
const path = require('path');

async function boot() {
  process.env.RS_TEST_MODE = '1';
  process.env.RS_INSTALLED_OVERRIDE = '1';
  process.env.RS_STORAGE_DIR = path.join('/tmp', 'rs-demo-storage');
  process.env.APP_SECRET = process.env.APP_SECRET || 'demo-app-secret-for-preview-only-0001';
  process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'demo-session-secret-for-preview-only-01';

  const { makeTestDb } = require('../tests/helpers/maria');
  const db = require('../src/db');
  const { runMigrations, seedBase, seedExam } = require('../tools/installer-lib');
  const { hashPassword } = require('../src/lib/security');

  const adapter = await makeTestDb();
  db.setAdapter(adapter);
  await runMigrations(adapter, path.join(__dirname, '..', 'database', 'schema.sql'));
  await seedBase(adapter, { appName: 'روان‌سنج' });
  await seedExam(adapter);

  const now = db.nowUtc();
  const pw = await hashPassword('Admin12345');
  await adapter.run(
    `INSERT INTO accounts (role,status,name,username,password_hash,created_at,updated_at) VALUES ('superadmin','active','مدیر پلتفرم','admin',?,?,?)`,
    [pw, now, now]
  );

  const centers = [
    ['مرکز مشاوره آرامش', 'aramesh', 'تهران', '02188334455', 'active', 'starter', 50],
    ['کلینیک روان‌شناختی مهر', 'mehr', 'اصفهان', '03132221100', 'active', 'pro', 200],
    ['مرکز سلامت روان پارس', 'pars', 'شیراز', '07132334400', 'active', 'enterprise', 1000],
    ['مرکز مشاوره نگاه نو', 'negah', 'مشهد', '05137778899', 'suspended', 'starter', 50],
  ];
  for (const [name, slug, city, phone, status, pkg, limit] of centers) {
    const r = await adapter.run(
      `INSERT INTO centers (name,slug,status,city,phone,mobile,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`,
      [name, slug, status, city, phone, '0912' + Math.floor(1000000 + Math.random() * 8999999), now, now]
    );
    const centerId = r.insertId;
    const code = 'RS-' + slug.slice(0, 2).toUpperCase() + '-' + String(1000 + centerId);
    await adapter.run(
      `INSERT INTO licenses (center_id,code,package_code,package_name,exam_codes,client_limit,clients_used,status,activated_at,expires_at,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [centerId, code, pkg, pkg === 'starter' ? 'بسته شروع' : pkg === 'pro' ? 'بسته حرفه‌ای' : 'بسته سازمانی', JSON.stringify(['NEO-PIR']), limit, 0, 'active', now, '2027-06-01 00:00:00', now, now]
    );
    const cpw = await hashPassword('Center12345');
    await adapter.run(
      `INSERT INTO accounts (role,status,name,username,password_hash,center_id,license_code,license_status,invoice_limit,created_at,updated_at)
       VALUES ('center','active',?,?,?,?,?,?,?,?,?)`,
      ['مسئول ' + name, slug, cpw, centerId, code, 'active', limit, now, now]
    );
    // مشتریان نمونه
    const names = ['سارا احمدی', 'محمد کریمی', 'نگار موسوی', 'امیر حسینی', 'لیلا رضایی'];
    for (let i = 0; i < (centerId === 1 ? 5 : 3); i++) {
      await adapter.run(
        `INSERT INTO clients (center_id,full_name,mobile,gender,birth_date,national_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)`,
        [centerId, names[i], '0912' + String(1000000 + centerId * 1000 + i), i % 2 ? 'male' : 'female', '1992-04-1' + (i % 9), String(1000000000 + centerId * 100 + i), now, now]
      );
    }
  }

  // آزمون نمونه با گزارش برای مرکز اول
  const { computeScores } = require('../src/services/exam/scoring');
  const { buildNarrative } = require('../src/services/exam/narrative');
  const { ExamEngine, DEFAULT_SETTINGS } = require('../src/services/exam/engine');
  const { questionRows } = require('../src/services/exam/loader');

  const exam = await adapter.get('SELECT * FROM exams WHERE code = ?', ['NEO-PIR']);
  const qs = await adapter.all('SELECT * FROM questions WHERE exam_id = ?', [exam.id]);
  const items = questionRows().map((r, i) => ({ ...r, id: qs[i] ? qs[i].id : i + 1 }));
  const qmap = new Map(items.map((x) => [x.id, x]));
  const engine = new ExamEngine({ exam, items, settings: DEFAULT_SETTINGS });
  const { plan } = engine.createPlan({ seed: 2024 });

  const profiles = [
    { centerId: 1, clientIdx: 0, pattern: 'high', uuid: '11111111-1111-4111-8111-111111111111' },
    { centerId: 1, clientIdx: 1, pattern: 'middle', uuid: '22222222-2222-4222-8222-222222222222' },
    { centerId: 1, clientIdx: 2, pattern: 'low', uuid: '33333333-3333-4333-8333-333333333333' },
  ];

  for (const prof of profiles) {
    const client = await adapter.get('SELECT * FROM clients WHERE center_id = ? ORDER BY id LIMIT 1 OFFSET ?', [prof.centerId, prof.clientIdx]);
    const sres = await adapter.run(
      `INSERT INTO sessions (uuid,center_id,exam_id,client_id,guest_token,status,mode,started_at,completed_at,time_total_sec,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [prof.uuid, prof.centerId, exam.id, client.id, 'demo-' + prof.uuid, 'completed', 'adaptive', now, now, 1380, now, now]
    );
    const sessionId = sres.insertId;
    // اجرای واقعی موتور تطبیقی تا پایان (مثل مسیر واقعی آزمون)
    const responses = [];
    for (let guard = 0; guard < 300; guard++) {
      const state = { plan, responses };
      if (engine.isComplete(state).done) break;
      const next = engine.nextItem(state);
      if (!next) break;
      const it = qmap.get(next.question_id);
      if (!it || responses.some((r) => r.question_id === it.id)) break;
      let value;
      if (prof.pattern === 'high') value = it.reverse ? 1 : 3;
      else if (prof.pattern === 'low') value = it.reverse ? 3 : 1;
      else value = 2;
      if (it.role === 'validity') value = it.expected_value != null ? Number(it.expected_value) : 1;
      responses.push({ question_id: it.id, value, reaction_ms: 1400 + Math.floor(Math.random() * 1800), position: responses.length + 1, facet_code: it.facet_code, role: it.role, reverse: it.reverse, validity_type: it.validity_type });
      await adapter.run(
        `INSERT INTO responses (session_id,question_id,position,value,reaction_ms,answered_at) VALUES (?,?,?,?,?,?)`,
        [sessionId, it.id, responses.length, value, responses[responses.length - 1].reaction_ms, now]
      );
    }
    const scores = computeScores({ questions: qmap, responses });
    const nar = buildNarrative(scores, { fullName: client.full_name });
    const rep = await adapter.run(
      `INSERT INTO result_reports (session_id,center_id,exam_id,validity_json,scores_json,narrative_json,summary_json,flags_json,status,generated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [sessionId, prof.centerId, exam.id, JSON.stringify(scores.validity), JSON.stringify({ domains: scores.domains, facets: scores.facets }), JSON.stringify(nar), JSON.stringify(scores.summary), JSON.stringify([]), 'ready', now]
    );
    // توکن‌های باز برای نمایش QR
    const pub = 'DEMO' + (sessionId + 1) + 'XYZ';
    await adapter.run(
      `INSERT INTO tokens (center_id,exam_id,public_code,secret_hash,client_name,client_mobile,status,expires_at,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [prof.centerId, exam.id, pub, 'x', 'مراجع نمونه', '0912000000' + sessionId, 'open', '2027-01-01 00:00:00', now, now]
    );
    void rep;
  }

  // توکن اضافی برای مرکز اول
  await adapter.run(
    `INSERT INTO tokens (center_id,exam_id,public_code,secret_hash,client_name,client_mobile,status,expires_at,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [1, exam.id, 'OPENTOKEN1', 'x', 'آقای آزمون‌دهنده', '09125556677', 'open', '2027-01-01 00:00:00', now, now]
  );

  // همگام‌سازی سهمیه با تعداد واقعی کارت‌های صادرشده (چون در دمو مستقیم درج شدند)
  await adapter.run(
    'UPDATE licenses l SET clients_used = (SELECT COUNT(*) FROM tokens t WHERE t.center_id = l.center_id)'
  );

  const { createApp } = require('../src/app');
  const app = createApp();
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`[demo] روان‌سنج روی http://0.0.0.0:${port} اجرا شد`);
    console.log('[demo] admin/Admin12345 | aramesh/Center12345 | mehr/Center12345 | pars/Center12345');
    console.log('[demo] لینک آزمون: /t/OPENTOKEN1');
  });
}

boot().catch((e) => {
  console.error('[demo] boot failed:', e);
  process.exit(1);
});

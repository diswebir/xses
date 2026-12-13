#!/usr/bin/env node
'use strict';
/**
 * Item-bank readability gate (docs/00-PLAN.md §روان‌خوانی).
 *
 *   node tools/readability.js              human report, exit 1 on violations
 *   node tools/readability.js --json       for CI
 *   node tools/readability.js --verbose    list every flagged item
 *   node tools/readability.js --max-words 12
 *
 * Hard rules (build fail):
 *   • more than --max-words words in the stem
 *   • two or more standalone «و» conjunctions — they force a double judgement
 *   • a value-laden term from the banned list (the client must describe, not label)
 *   • an empty stem, or a stem that is not a single statement (no '?')
 * Soft rules (warning only):
 *   • Arabic letter forms instead of Persian (ي ك ه ة)
 *   • duplicated stems (mirror pairs are exempt)
 *   • more than 60 characters without a space (unlikely to scan on a phone)
 */

const path = require('path');
const ARGV = process.argv.slice(2);
const bank = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'neo-bank'));

const JSON_OUT = ARGV.indexOf('--json') >= 0;
const VERBOSE = ARGV.indexOf('--verbose') >= 0;
const mw = ARGV.indexOf('--max-words');
const MAX_WORDS = mw >= 0 ? parseInt(ARGV[mw + 1], 10) : 12;

const BANNED = bank.BANNED || [];
const ZWNJ = '‌';            // ‌
const SPACE = ' ';

function words(stem) {
  return String(stem || '').replace(/[.,!?;:»«"']/g, SPACE).split(/\s+/).filter((w) => w && w !== ZWNJ);
}
function andCount(tokens) {
  return tokens.filter((t) => t === 'و' || t === 'و' + ZWNJ).length;
}
function stripDigits(s) { return String(s).replace(/[۰-۹0-9]/g, ''); }

function audit() {
  const items = bank.ITEMS || [];
  const errors = [];
  const warnings = [];
  const seen = new Map();
  const mirrors = new Set(bank.MIRRORS || []);

  items.forEach((it, idx) => {
    const where = (it.code || '#' + idx) + (it.facet ? ' [' + it.facet + ']' : '');
    const toks = words(it.stem);
    if (!toks.length) { errors.push({ where, rule: 'empty', msg: 'بدون متن' }); return; }
    if (toks.length > MAX_WORDS) errors.push({ where, rule: 'words', msg: toks.length + ' واژه (سقف ' + MAX_WORDS + ')', stem: it.stem });
    const ands = andCount(toks);
    if (ands >= 2) errors.push({ where, rule: 'and', msg: ands + ' بار «و» — پاسخ‌دهنده مجبور به قضاوت دو چیز است', stem: it.stem });
    const bare = stripDigits(it.stem || '');
    const hit = BANNED.filter((b) => bare.indexOf(b) >= 0);
    if (hit.length) errors.push({ where, rule: 'banned', msg: 'واژه جهت‌دار: ' + hit.join('، '), stem: it.stem });
    if (/\?/.test(it.stem || '')) errors.push({ where, rule: 'question', msg: 'آیتم باید گزاره باشد نه پرسش', stem: it.stem });
    // only the three genuinely Arabic forms: ي (U+064A), ك (U+0643), ة (U+0629).
    // ه (U+0647) is the correct Persian letter and must not be flagged.
    if (/[\u064A\u0643\u0629]/.test(bare)) warnings.push({ where, rule: 'arabic', msg: 'حروف عربی (ي/ك/ة) به‌جای شکل فارسی' });
    if (!it.facet) warnings.push({ where, rule: 'facet', msg: 'زیرمقیاس مشخص نیست — در انتخاب تطبیقی استفاده نمی‌شود' });
    const longRun = (String(it.stem || '').match(/\S{61,}/g) || [])[0];
    if (longRun) warnings.push({ where, rule: 'longtoken', msg: 'رشته بدون فاصله بیش از ۶۰ نویسه' });
    const key = String(it.stem || '').trim().replace(/\s+/g, ' ');
    if (seen.has(key)) {
      const other = seen.get(key);
      const paired = mirrors.has(it.code + '|' + other) || mirrors.has(other + '|' + it.code);
      if (!paired) warnings.push({ where, rule: 'duplicate', msg: 'متن تکراری با ' + other });
    } else seen.set(key, it.code);
  });

  // the bank ships its own structural audit; keep it wired into the same gate
  let internal = null;
  try { internal = typeof bank.audit === 'function' ? bank.audit() : null; } catch (e) { internal = { ok: false, error: e.message }; }
  if (internal && internal.ok === false) (internal.problems || []).forEach((p) => errors.push({ where: 'بانک', rule: 'bank', msg: typeof p === 'string' ? p : JSON.stringify(p) }));

  const byRule = {};
  errors.forEach((e) => { byRule[e.rule] = (byRule[e.rule] || 0) + 1; });

  return { total: items.length, trait: (items.filter((i) => !i.validity || i.validity === false)).length, maxWords: MAX_WORDS, errors, warnings, byRule, internal };
}

function main() {
  const r = audit();
  if (JSON_OUT) { console.log(JSON.stringify(r, null, 2)); process.exit(r.errors.length ? 1 : 0); }

  console.log('\nروان‌خوانی بانک آیتم‌ها — ' + r.total + ' پرسش، سقف ' + r.maxWords + ' واژه');
  if (r.internal) console.log('ممیزی داخلی بانک: ' + (r.internal.ok ? '✓ سالم' : '✗ ' + JSON.stringify(r.internal.problems).slice(0, 200)) +
    ' · اعتباری L/F/SD/ATT = ' + JSON.stringify(r.internal.counts) + ' · آیینه‌ای ' + r.internal.mirrorCount);

  console.log('\nخطاها (' + r.errors.length + '):');
  const rules = { words: 'بیش از سقف واژه', and: 'دو یا چند «و»', banned: 'واژه جهت‌دار', question: 'پرسش به‌جای گزاره', empty: 'متن خالی', facet: 'بی‌زیرمقیاس', bank: 'ساختار بانک' };
  Object.keys(rules).forEach((k) => { if (r.byRule[k]) console.log('  • ' + rules[k] + ': ' + r.byRule[k]); });
  if (!r.errors.length) console.log('  — موردی نیست');
  else if (VERBOSE) r.errors.slice(0, 60).forEach((e) => console.log('  ✗ ' + e.where + ' — ' + e.msg + (e.stem ? '\n      «' + e.stem + '»' : '')));

  console.log('\nهشدارها (' + r.warnings.length + '):');
  if (!r.warnings.length) console.log('  — موردی نیست');
  else {
    const g = {};
    r.warnings.forEach((w) => { g[w.rule] = g[w.rule] || []; g[w.rule].push(w); });
    Object.keys(g).forEach((k) => {
      console.log('  ! ' + k + ': ' + g[k].length);
      if (VERBOSE) g[k].slice(0, 12).forEach((w) => console.log('      ' + w.where + ' — ' + w.msg));
    });
  }

  console.log('\n' + (r.errors.length ? '✗ Build fail — ' + r.errors.length + ' آیتم باید بازنویسی شود' : '✓ بانک از دریچه روان‌خوانی گذشته است') + '\n');
  process.exit(r.errors.length ? 1 : 0);
}

main();

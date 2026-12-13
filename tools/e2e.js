'use strict';
/**
 * End-to-end pipeline smoke test (no HTTP, no DB):
 *   engine → scoring → validity → integrity → narratives → report snapshot
 * Usage: node tools/e2e.js [--profile highN] [--cheat paste|fast|random] [--fixed]
 */

const path = require('path');
const AD = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'adaptive'));
const bank = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'neo-bank'));
const meta = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'neo-meta'));
const grm = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'grm'));
const scoring = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'scoring'));
const integrity = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'integrity'));
const report = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'report'));
const cfg = require(path.join(__dirname, '..', 'app', 'src', 'core', 'config')).adaptive;

const DOMAINS = meta.DOMAINS.map((d) => d.code);

function pool() {
  const clone = (a) => JSON.parse(JSON.stringify(a));
  return {
    traits: clone(bank.TRAIT),
    validity: {
      L: clone(bank.ITEMS.filter((i) => i.scale === 'L')),
      F: clone(bank.ITEMS.filter((i) => i.scale === 'F')),
      SD: clone(bank.ITEMS.filter((i) => i.scale === 'SD')),
      ATT: clone(bank.ITEMS.filter((i) => i.scale === 'ATT'))
    },
    domains: DOMAINS,
    facetsByDomain: DOMAINS.reduce((a, d) => {
      a[d] = meta.DOMAINS.find((x) => x.code === d).facets.map((f) => f.code);
      return a;
    }, {})
  };
}

let s = 4242;
function rnd() { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }
function gauss() { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

function run(opts) {
  const o = opts || {};
  const mode = o.fixed ? 'fixed_full' : 'adaptive';
  const eng = new AD.AdaptiveEngine(pool(), cfg, {
    mode, seed: 'e2e-' + (o.seed || 1),
    minItemsPerParam: mode === 'fixed_full' ? 50 : cfg.minItemsPerParam,
    maxItemsPerParam: mode === 'fixed_full' ? 50 : cfg.maxItemsPerParam
  });
  const truth = Object.assign({ N: 0, E: 0, O: 0, A: 0, C: 0 }, o.theta || {});
  const events = [];
  const started = Date.now();
  let n = eng.next();
  let guard = 0;
  while (n && guard++ < 400) {
    const it = n.item;
    let value;
    if (it.kind === 'attention') value = o.cheat === 'random' ? Math.floor(rnd() * 5) : it.must;
    else if (it.kind === 'validity') {
      if (o.cheat === 'good') value = 4;                                  // faking good
      else if (o.cheat === 'bad') value = it.scale === 'F' ? 4 : 0;       // faking bad
      else if (o.cheat === 'random') value = Math.floor(rnd() * 5);
      else value = rnd() < 0.4 ? 3 : 1;
    } else {
      const th = truth[it.domain] + (o.facetNoise === false ? 0 : gauss() * 0.25);
      if (o.cheat === 'good') value = it.keying === 1 ? (rnd() < 0.85 ? 4 : 3) : (rnd() < 0.85 ? 0 : 1);
      else if (o.cheat === 'random') value = Math.floor(rnd() * 5);
      else if (o.cheat === 'flat') value = 3;
      else value = AD.catToValue(sample(th, it), it.keying);
    }
    const rt = o.cheat === 'fast' ? 380 : 1200 + Math.round(rnd() * 3000);
    if (o.cheat === 'paste' && guard % 17 === 0) events.push({ type: 'PASTE', meta: {}, ts: Date.now() });
    if (o.cheat === 'paste' && guard % 23 === 0) events.push({ type: 'VIS_HIDDEN', meta: { hidden_ms: 26000 }, ts: Date.now() });
    if (o.cheat === 'devtools') events.push({ type: 'DEVTOOLS_KEY', meta: {}, ts: Date.now() });
    if (it.kind === 'trait' && rt < cfg_min()) events.push({ type: 'TOO_FAST', meta: { rt }, ts: Date.now() });
    const r = eng.submit(value, { rt, ts: Date.now() });
    n = r.next;
  }
  const res = eng.result();

  const rows = res.items.map((x) => Object.assign({}, x, { item: bank.BY_CODE[x.code] }));
  const mirrorPairs = require(path.join(__dirname, '..', 'app', 'src', 'domain', 'validity')).pairsFromBank(bank.ITEMS, res.items.map((x) => x.code));
  const scored = scoring.scoreSession(
    { items: rows, perDomain: res.perDomain, respondent: { age: o.age || 31, gender: o.gender || 'female' } },
    { mode, mirrorPairs, minMsPerItem: cfg_min(), grid: eng.grid }
  );
  const integ = integrity.evaluate(events, {
    validity: scored.validity,
    minutes: (Date.now() - started) / 60000 + rows.length * 0.18,
    estMinutes: mode === 'fixed_full' ? 55 : 32,
    completed: true,
    maxAbsenceSeconds: 60
  });
  const rep = report.assemble({
    scored, integrity: integ,
    respondent: { first_name: 'زهرا', last_name: 'م.', code: 'MRJ-7K2QF9', age: o.age || 31, gender: o.gender || 'female', education: 'کارشناسی' },
    center: { name: 'مرکز رشد مهر', code: 'CTR-A1B2C3', city: 'تهران' },
    session: { id: 1, code: 'SES-XYZ', started_at: new Date().toISOString(), completed_at: new Date().toISOString(), duration_ms: rows.length * 9000, mode },
    test: { code: 'NEO-PIR', name: 'نئو پرسیون', version: '1.0' },
    engine: res, staff: { name: 'منشی', review_name: 'دکتر رضایی' },
    reportCode: 'RPT-DEMO01', includeItemLog: true
  });
  return { res, scored, integ, rep, mode, truth };
}

function sample(theta, item) {
  const p = grm.categoryProbs(theta, item);
  let r = rnd(), acc = 0;
  for (let k = 0; k < p.length; k++) { acc += p[k]; if (r <= acc) return k; }
  return 4;
}
function cfg_min() { return 900; }

function show(o) {
  const r = run(o);
  console.log('--- mode:', r.mode, o && o.cheat ? '| cheat: ' + o.cheat : '');
  console.log('items:', r.res.answered, '| trait:', r.scored.meta.trait_items, '| validity:', r.scored.meta.validity_items);
  console.log('domains:');
  r.scored.domains.forEach((d) => {
    console.log(`  ${d.code} n=${String(d.n).padStart(2)} raw=${String(d.raw).padStart(3)} θ=${String(d.theta).padStart(6)} T=${String(d.T).padStart(5)} (کلاسیک ${String(d.T_classical).padStart(5)}) SE=${d.se} band=${d.band_label}${d.boundary ? ' [مرزی]' : ''} stop=${d.stop_reason}`);
  });
  console.log('validity:', r.scored.validity.verdict, r.scored.validity.validity_score, r.scored.validity.indices.map((i) => `${i.code}=${i.value}(${i.verdict})`).join(' '));
  console.log('integrity:', r.integ.verdict, 'score=', r.integ.integrity_score, 'hard=', JSON.stringify(r.integ.hard_fail), 'soft=', JSON.stringify(r.integ.soft_warn));
  console.log('headline:', r.rep.headline.one_line);
  console.log('child:', r.rep.headline.child_summary);
  console.log('referrals:', r.rep.clinical.referrals.map((x) => x.title).join(' / ') || '—');
  console.log('recommend:', r.rep.clinical.release_recommendation.code, '-', r.rep.clinical.release_recommendation.text);
  console.log('plan:', r.rep.action.plan.map((p) => `[هفته ${p.week}] ${p.focus}: ${p.action.slice(0, 60)}…`).join('\n        '));
  console.log('digest:', r.rep.digest, '| sample facet text:', r.rep.interpretation.domains[0].facets[0].body.slice(0, 120));
  return r;
}

if (require.main === module) {
  const arg = process.argv[2] || '';
  if (arg === '--fixed') show({ fixed: true, theta: { N: 1.1, C: -0.8 } });
  else if (arg.startsWith('--cheat=')) show({ cheat: arg.split('=')[1] });
  else { show({}); console.log('\n'); show({ theta: { N: 1.3, E: -1.0 }, cheat: 'good' }); console.log('\n'); show({ cheat: 'random' }); }
}
module.exports = { run, show, pool };

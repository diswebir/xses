'use strict';
/**
 * Test runtime API — server-authoritative execution.
 *
 * The client can never: fetch an item it has not been given, answer out of
 * order, replay an answer, or skip a question. Each answer is chained with an
 * HMAC (hash chain) so a tampered log is detectable after the fact, and every
 * behavioural event from the hardened client page is timestamped server-side.
 */

const db = require('../core/db');
const config = require('../core/config');
const cr = require('../core/crypto');
const ids = require('../core/ids');
const logger = require('../core/logger');
const { E } = require('../core/errors');
const validate = require('../core/validate');
const sec = require('../http/security');
const bank = require('../domain/neo-bank');
const meta = require('../domain/neo-meta');
const AD = require('../domain/adaptive');
const scoring = require('../domain/scoring');
const integrityMod = require('../domain/integrity');
const reportMod = require('../domain/report');
const tenancy = require('../services/tenancy');

const poolCache = new Map();

/** item pool for a test id — from the DB, cached 60s per process */
async function loadPool(testId) {
  const hit = poolCache.get(testId);
  if (hit && hit.until > Date.now()) return hit.pool;
  const rows = await db.all(
    'SELECT code, domain, facet, facet_name, stem, keying, a, b, loading, reserve, kind, scale, must_answer, mirror, words, min_ms, gloss, usage_count FROM test_items WHERE test_id = ? AND status = ?',
    [testId, 'active']
  );
  const traits = rows.filter((r) => r.kind === 'trait').map(mapItem);
  const validity = { L: [], F: [], SD: [], ATT: [] };
  rows.filter((r) => r.kind !== 'trait').forEach((r) => { if (validity[r.scale]) validity[r.scale].push(mapItem(r)); });
  const facetsByDomain = {};
  meta.DOMAINS.forEach((d) => { facetsByDomain[d.code] = d.facets.map((f) => f.code); });
  const pool = { traits, validity, domains: meta.DOMAINS.map((d) => d.code), facetsByDomain };
  poolCache.set(testId, { pool, until: Date.now() + 60000 });
  return pool;
}

function mapItem(r) {
  return {
    code: r.code, domain: r.domain, facet: r.facet, facet_name: r.facet_name,
    stem: r.stem, keying: Number(r.keying) === -1 ? -1 : 1,
    a: Number(r.a), b: Number(r.b), d: r.d ? ids.parseJsonSafe(r.d, null) : null,
    loading: Number(r.loading) || 1, reserve: !!Number(r.reserve),
    kind: r.kind, scale: r.scale, must: r.must_answer === null || r.must_answer === undefined ? null : Number(r.must_answer),
    mirror: r.mirror || '', words: r.words || 8, min_ms: r.min_ms || 900,
    gloss: r.gloss || '', usage: Number(r.usage_count) || 0
  };
}

/** build (or rebuild) the engine for a session */
async function engineFor(sess, cfg, pool) {
  const eng = new AD.AdaptiveEngine(pool, cfg, {
    mode: sess.mode, seed: 'xses|' + sess.code + '|' + sess.id,
    minItemsPerParam: cfg.minItemsPerParam,
    maxItemsPerParam: sess.mode === 'fixed_full' ? 50 : Math.min(cfg.absoluteMaxItemsPerParam, cfg.maxItemsPerParam),
    seThreshold: cfg.seThreshold,
    bandConfidence: cfg.bandConfidence,
    facetMin: cfg.facetMinObservations,
    attentionEvery: cfg.attentionEvery,
    validityShare: cfg.validityShare,
    globalMaxItems: sess.mode === 'fixed_full' ? 0 : 0
  });
  const snap = ids.parseJsonSafe(sess.engine_state, null);
  const records = await db.all('SELECT item_code AS code, value, rt_ms AS rt, shown_at AS ts, seq FROM session_items WHERE session_id = ? AND value IS NOT NULL ORDER BY seq', [sess.id]);
  if (snap) eng.restore(snap, records);
  else if (records.length) eng.replay(records.map((r) => ({ code: r.code, value: r.value, rt: r.rt, ts: Date.now() })));
  return eng;
}

async function loadSession(ctx, sessionId) {
  const sess = await db.one(
    `SELECT s.*, t.name AS test_name, t.est_minutes, t.rubric, t.code AS test_code,
            c.settings AS center_settings, c.name AS center_name
     FROM assessment_sessions s JOIN tests t ON t.id = s.test_id JOIN centers c ON c.id = s.center_id
     WHERE s.id = ? AND s.center_id = ? AND s.client_id = ? LIMIT 1`,
    [sessionId, ctx.respondent.center_id, ctx.respondent.client_id]
  );
  if (!sess) throw E.notFound('جلسه آزمون یافت نشد.');
  if (sess.status === 'completed') return sess;
  if (sess.status !== 'started') throw E.badRequest('این جلسه قابل ادامه نیست.');
  return sess;
}

function cfgFor(sess) {
  const cs = ids.parseJsonSafe(sess.center_settings, {}) || {};
  const base = JSON.parse(JSON.stringify(config.adaptive));
  return Object.assign(base, cs.adaptive || {});
}

function publicItem(it, sess, pos) {
  return {
    code: it.code,
    text: it.stem,
    kind: it.kind,
    is_attention: it.kind === 'attention',
    hint: it.kind === 'attention' ? 'دقیقاً همان کاری را بکنید که در جمله نوشته شده است.' : (it.gloss ? it.gloss : null),
    min_ms: it.min_ms,
    n: pos + 1,
    progress: null
  };
}

/* ------------------------------- endpoints -------------------------------- */

async function state(ctx, mustRespondent, reSeal) {
  const rs = await mustRespondent(ctx);
  if (!rs.session_id) throw E.badRequest('نشست آزمون شروع نشده است.');
  const sess = await loadSession(ctx, rs.session_id);
  const cfg = cfgFor(sess);
  const pool = await loadPool(sess.test_id);
  const eng = await engineFor(sess, cfg, pool);
  const asked = eng.answeredCount();
  const events = await db.all('SELECT type, COUNT(*) AS n FROM session_events WHERE session_id = ? GROUP BY type', [sess.id]);
  return {
    session: sess.code,
    status: sess.status,
    mode: sess.mode,
    items: asked,
    progress: Math.round(eng.progress() * 100),
    estimate: eng.estimateTotal(),
    per_domain: Object.keys(eng.st).reduce((a, d) => { a[d] = { n: eng.st[d].n, se: Math.round(eng.st[d].se * 1000) / 1000, stop: !!eng.st[d].stop }; return a; }, {}),
    events,
    finished: !!eng.finished || sess.status === 'completed',
    anticheat: tenancy.settings({ settings: sess.center_settings }, 'anticheat', {})
  };
}

async function nextItem(ctx, mustRespondent) {
  const rs = await mustRespondent(ctx);
  if (!rs.session_id) throw E.badRequest('شروع نشده است.');
  await sec.limit(ctx, 'next', 40, 20);
  const sess = await loadSession(ctx, rs.session_id);
  const cfg = cfgFor(sess);
  const pool = await loadPool(sess.test_id);
  const eng = await engineFor(sess, cfg, pool);
  const served = eng.serve();
  if (!served) {
    await finalize(ctx, sess, eng, rs, 'auto_all_domains_complete');
    return { done: true };
  }
  const now = ids.sqlDate(new Date());
  await db.run(
    `INSERT INTO session_items (session_id, center_id, seq, item_code, domain, facet, kind, scale, shown_at, hmac)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE shown_at = VALUES(shown_at)`,
    [sess.id, sess.center_id, served.seq, served.item.code, served.item.domain, served.item.facet,
      served.item.kind, served.item.scale || null, now,
      cr.hmac(rs.key || config.security.appKey, `${served.seq}|${served.item.code}|shown`)]
  );
  await db.run('UPDATE assessment_sessions SET pending_item = ?, current_seq = ?, engine_state = ?, last_activity_at = NOW() WHERE id = ?',
    [served.item.code, served.seq, JSON.stringify(eng.snapshot()), sess.id]);
  return {
    done: false,
    item: publicItem(served.item, sess, served.seq),
    scale: meta.SCALE.map((s) => ({ v: s.value, label: s.label, hint: s.hint })),
    n: served.seq + 1,
    total: eng.estimateTotal(),
    progress: Math.round(eng.progress() * 100)
  };
}

async function answer(ctx, mustRespondent, reSeal) {
  const rs = await mustRespondent(ctx);
  const b = validate(ctx.body, {
    code: { type: 'code', label: 'کد سوال', required: true, max: 24 },
    seq: { type: 'int', label: 'شماره', required: true, min: 0, max: 600 },
    value: { type: 'int', label: 'پاسخ', required: true, min: 0, max: 4 },
    rt: { type: 'int', label: 'زمان پاسخ', min: 0, max: 3600000 },
    client_ts: { type: 'int', max: 99999999999999 },
    focus_lost: { type: 'int', min: 0, max: 500, default: 0 },
    offline: { type: 'bool' }
  });
  if (!rs.session_id) throw E.badRequest('شروع نشده است.');
  const sess = await loadSession(ctx, rs.session_id);
  if (sess.status === 'completed') return { done: true, code: 'ALREADY_DONE' };

  await sec.limit(ctx, 'answer', 120, 90);
  const cfg = cfgFor(sess);
  const pool = await loadPool(sess.test_id);
  const eng = await engineFor(sess, cfg, pool);

  // --- authoritative checks -------------------------------------------------
  const pending = eng.pending;
  if (!pending || pending.code !== b.code) {
    await logEvent(sess, eng.currentSeq ? eng.currentSeq() : sess.current_seq, 'FORGED_SEQ', 5, { expected: pending ? pending.code : null, given: b.code, ip: ctx.ip });
    throw E.integrity('توالی پاسخ‌ها نامعتبر است. صفحه را تازه‌سازی کنید.');
  }
  if (b.seq !== pending.seq) {
    await logEvent(sess, b.seq, 'SEQ_MISMATCH', 4, { expected: pending.seq, given: b.seq });
    throw E.integrity('شماره سوال نمی‌خواند.');
  }
  const already = await db.one('SELECT id, value FROM session_items WHERE session_id = ? AND seq = ?', [sess.id, b.seq]);
  if (already && already.value !== null && already.item_code !== undefined) {
    if (already.value === b.value) return { ok: true, duplicate: true, next: await nextItem(ctx, mustRespondent) };
    await logEvent(sess, b.seq, 'REWRITE_ATTEMPT', 5, { old: already.value, nu: b.value });
    throw E.integrity('این پاسخ قبلاً ثبت شده و قابل تغییر نیست.');
  }

  // --- record ---------------------------------------------------------------
  const ac = tenancy.settings({ settings: sess.center_settings }, 'anticheat', {});
  const minRt = ac.minRenderMs || 900;
  const rt = b.rt === null ? null : b.rt;
  const tooFast = rt !== null && rt < minRt * 0.7;
  const chain = cr.hmac(rs.key || config.security.appKey, `${sess.chain_hash}|${b.seq}|${b.code}|${b.value}|${rt || 0}`, 'hex');
  const now = ids.sqlDate(new Date());

  await db.run(
    `INSERT INTO session_items (session_id, center_id, seq, item_code, domain, facet, kind, scale, value, scored, rt_ms,
       shown_at, answered_at, client_ts, hmac, flagged, source)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE value = VALUES(value)`,
    [sess.id, sess.center_id, b.seq, b.code,
      (eng.byCode[b.code] || {}).domain || null, (eng.byCode[b.code] || {}).facet || null,
      (eng.byCode[b.code] || {}).kind || 'trait', (eng.byCode[b.code] || {}).scale || null,
      b.value, null, rt, now, now, b.client_ts || Date.now(), chain, tooFast ? 'TOO_FAST' : null,
      b.offline ? 'offline' : 'online']
  );
  if (tooFast) await logEvent(sess, b.seq, 'TOO_FAST', 2, { rt, min: minRt, code: b.code });
  if (b.focus_lost > 3) await logEvent(sess, b.seq, 'FOCUS_LOSS', 1, { n: b.focus_lost });

  const res = eng.submit(b.value, { rt: rt || undefined, ts: Date.now() });

  const asked = eng.answeredCount();
  const traitN = Object.keys(eng.answers).filter((c) => (eng.byCode[c] || {}).kind === 'trait').length;
  await db.run(
    `UPDATE assessment_sessions SET items_asked = ?, trait_items = ?, validity_items = ?, chain_hash = ?,
            pending_item = NULL, engine_state = ?, last_activity_at = NOW(), duration_ms = TIMESTAMPDIFF(SECOND, started_at, NOW()) * 1000
     WHERE id = ?`,
    [asked, traitN, asked - traitN, chain, JSON.stringify(eng.snapshot()), sess.id]
  );
  await db.run('UPDATE test_items SET usage_count = usage_count + 1, last_used_at = NOW() WHERE test_id = ? AND code = ?', [sess.test_id, b.code]);

  if (res.done) {
    const fin = await finalize(ctx, sess, eng, rs, 'client_submit');
    return { done: true, next: null, report: fin };
  }
  return { ok: true, next: await nextItem(ctx, mustRespondent) };
}

async function syncBatch(ctx, mustRespondent) {
  const rs = await mustRespondent(ctx);
  const rows = validate(ctx.body, { batch: { type: 'list', max: 400 } }).batch;
  if (!Array.isArray(rows) || !rows.length) return { ok: true, applied: 0 };
  let applied = 0, skipped = 0;
  for (const r of rows) {
    try {
      ctx.body = {
        code: String(r.c || r.code || ''), seq: Number(r.s || r.seq || 0), value: Number(r.v || r.value),
        rt: Number(r.rt || 0), client_ts: r.ts ? Number(r.ts) : null, offline: true
      };
      const out = await answer(ctx, mustRespondent);
      if (out.done) return { ok: true, done: true, applied, report: out.report };
      applied++;
    } catch (e) {
      if (e && (e.code === 'INTEGRITY' || e.code === 'VALIDATION')) skipped++;
      else throw e;
    }
  }
  await logEvent(await loadSession(ctx, rs.session_id), 0, 'RESYNC', 1, { applied, skipped });
  return { ok: true, applied, skipped, next: await nextItem(ctx, mustRespondent) };
}

async function event(ctx, mustRespondent) {
  const rs = await mustRespondent(ctx);
  if (!rs.session_id) return { ok: true };
  const sess = await loadSession(ctx, rs.session_id);
  const b = validate(ctx.body, {
    type: { type: 'code', label: 'نوع رویداد', required: true, max: 28 },
    seq: { type: 'int', min: 0, max: 600, default: 0 },
    meta: { type: 'json' },
    client_ts: { type: 'int', max: 99999999999999 }
  });
  const TYPE = new Set(['FULLSCREEN_EXIT', 'VIS_HIDDEN', 'TAB_BLUR', 'LONG_ABSENCE', 'PASTE', 'COPY', 'CUT',
    'CONTEXT_MENU', 'SELECTION', 'DEVTOOLS_KEY', 'DEVTOOLS_OPEN', 'AUTOMATION', 'MULTI_TAB', 'BEFORE_PRINT',
    'RESIZE_EXTREME', 'OFFLINE', 'ONLINE', 'IDLE', 'HINT_OPEN', 'CLOCK_SKEW', 'TOO_FAST', 'FOCUS_LOSS',
    'NETWORK_RETRY', 'PAGE_LOAD', 'MOBILE_KEYBOARD', 'SCREEN_SHARE_SUSPECT', 'KEY_STUCK', 'BATTERY']);
  const type = String(b.type).toUpperCase();
  if (!TYPE.has(type)) return { ok: false, reason: 'unknown_type' };
  await sec.limit(ctx, 'evt', 240, 120);
  const sev = { PASTE: 4, AUTOMATION: 5, DEVTOOLS_OPEN: 4, DEVTOOLS_KEY: 3, MULTI_TAB: 4, FULLSCREEN_EXIT: 2, VIS_HIDDEN: 2, TAB_BLUR: 1, CONTEXT_MENU: 1, SELECTION: 1, BEFORE_PRINT: 3, RESIZE_EXTREME: 2, LONG_ABSENCE: 3, CLOCK_SKEW: 2 }[type] || 1;
  await logEvent(sess, b.seq, type, sev, Object.assign({ ip: ctx.ip }, b.meta || {}));
  return { ok: true };
}

async function logEvent(sess, seq, type, severity, meta) {
  try {
    await db.run(
      'INSERT INTO session_events (session_id, center_id, seq, type, severity, meta, client_ts, created_at) VALUES (?,?,?,?,?,?,?,NOW())',
      [sess.id, sess.center_id, seq || 0, type, severity || 1, JSON.stringify(meta || {}), meta && meta.client_ts ? Number(meta.client_ts) : null]
    );
    await db.run('UPDATE assessment_sessions SET events_count = events_count + 1 WHERE id = ?', [sess.id]);
  } catch (e) { logger.warn('event log failed', { type, err: e.message }); }
}

async function heartbeat(ctx, mustRespondent) {
  const rs = await mustRespondent(ctx);
  if (!rs.session_id) return { ok: false };
  const sess = await db.one('SELECT id, status, current_seq FROM assessment_sessions WHERE id = ?', [rs.session_id]);
  if (!sess) return { ok: false };
  if (sess.status === 'completed') return { ok: true, finished: true };
  await db.run('UPDATE assessment_sessions SET last_activity_at = NOW() WHERE id = ?', [sess.id]);
  return { ok: true, finished: false };
}

/* ------------------------------- finalizing ------------------------------- */

async function finalize(ctx, sess, eng, rs, reason) {
  const res = eng.result();
  const rows = res.items.map((x) => Object.assign({}, x, { item: bank.BY_CODE[x.code] })).filter((x) => x.item);
  const mirrorPairs = require('../domain/validity').pairsFromBank(bank.ITEMS, res.items.map((x) => x.code));
  const client = await db.one('SELECT * FROM clients WHERE id = ?', [sess.client_id]);
  const startedMs = sess.started_at ? new Date(String(sess.started_at).replace(' ', 'T') + 'Z').getTime() : Date.now();
  const duration = Date.now() - startedMs;

  const scored = scoring.scoreSession(
    { items: rows, perDomain: res.perDomain, respondent: { age: client.age || 30, gender: client.gender } },
    {
      mode: sess.mode, mirrorPairs, minMsPerItem: (tenancy.settings({ settings: sess.center_settings }, 'anticheat', {}) || {}).minRenderMs || 900,
      norm_key: (await db.one('SELECT norms_key FROM tests WHERE id = ?', [sess.test_id]) || {}).norm_key
    }
  );
  const events = await db.all('SELECT type, severity, meta FROM session_events WHERE session_id = ? ORDER BY created_at', [sess.id]);
  const integ = integrityMod.evaluate(events, {
    validity: scored.validity,
    minutes: duration / 60000,
    estMinutes: sess.est_minutes || 30,
    completed: true,
    maxAbsenceSeconds: (tenancy.settings({ settings: sess.center_settings }, 'anticheat', {}) || {}).maxTabOutSeconds || 20
  });

  const reportCode = ids.code('RPT', 8);
  const reportData = reportMod.assemble({
    scored, integrity: integ,
    respondent: {
      first_name: client.first_name, last_name: client.last_name, code: client.code,
      age: client.age, gender: client.gender, education: client.education, occupation: client.occupation, dob: client.dob
    },
    center: await db.one('SELECT * FROM centers WHERE id = ?', [sess.center_id]),
    session: { id: sess.id, code: sess.code, started_at: sess.started_at, completed_at: new Date().toISOString(), duration_ms: duration, mode: sess.mode },
    test: { code: sess.test_code, name: sess.test_name, version: '1.0' },
    engine: res,
    staff: { name: (await db.one('SELECT name FROM users WHERE id = ?', [sess.center_id && 0]) || {}).name || '' },
    reportCode, includeItemLog: true
  });

  const now = ids.sqlDate(new Date());
  const releaseMode = tenancy.settings({ settings: sess.center_settings }, 'release_mode', 'review');
  const autoPublish = releaseMode === 'auto' && integ.publishable;

  await db.tx(async (t) => {
    await t.run(
      `UPDATE assessment_sessions SET status = 'completed', completed_at = ?, duration_ms = ?, engine_state = ?,
              integrity_score = ?, integrity_verdict = ?, validity_score = ?, termination_reason = ?, flags = ?
       WHERE id = ?`,
      [now, duration, JSON.stringify(eng.snapshot()), integ.integrity_score, integ.verdict,
        scored.validity.validity_score, reason, JSON.stringify(integ.hard_fail.concat(integ.soft_warn)), sess.id]
    );
    await t.run("UPDATE assignments SET status = 'completed' WHERE id = ? AND status <> 'cancelled'", [sess.assignment_id]);
    await t.run('UPDATE clients SET assessment_count = assessment_count + 1, last_session_at = NOW() WHERE id = ?', [sess.client_id]);

    // scores
    await t.run('DELETE FROM scores WHERE session_id = ?', [sess.id]);
    for (const d of scored.domains) {
      await t.insert('scores', {
        session_id: sess.id, center_id: sess.center_id, client_id: sess.client_id, test_id: sess.test_id,
        param: d.code, level: 'domain', raw: d.raw, raw_projected: d.raw_projected, raw_max: d.raw_max,
        n_items: d.n, theta: d.theta, se: d.se, T: d.T, T_classical: d.T_classical, percentile: d.percentile,
        band: d.band, confidence: d.confidence, stop_reason: d.stop_reason, boundary: d.boundary ? 1 : 0,
        usable: 1, divergence: d.divergence, reliability: d.reliability, created_at: now
      });
      for (const f of d.facets) {
        await t.insert('scores', {
          session_id: sess.id, center_id: sess.center_id, client_id: sess.client_id, test_id: sess.test_id,
          param: f.code, level: 'facet', raw: f.raw, raw_projected: f.raw_projected, raw_max: f.raw_max,
          n_items: f.n, theta: f.theta, se: f.se, T: f.T, T_classical: f.T_classical, percentile: f.percentile,
          band: f.band, confidence: f.usable ? 'normal' : 'low', stop_reason: '', boundary: 0,
          usable: f.usable ? 1 : 0, divergence: f.divergence, reliability: null, created_at: now
        });
      }
    }
    await t.run('DELETE FROM validity_indices WHERE session_id = ?', [sess.id]);
    for (const v of scored.validity.indices) {
      await t.insert('validity_indices', {
        session_id: sess.id, center_id: sess.center_id, scale: v.code, label: v.label, value: v.value,
        unit: v.unit || null, t: v.t || null, verdict: v.verdict, weight: v.weight || 1,
        detail: JSON.stringify(v.detail || {}), created_at: now
      });
    }
    await t.run('DELETE FROM client_param_history WHERE session_id = ?', [sess.id]);
    for (const d of scored.domains) {
      await t.insert('client_param_history', {
        center_id: sess.center_id, client_id: sess.client_id, param: d.code, T: d.T, se: d.se,
        band: d.band, session_id: sess.id, measured_at: now
      });
    }
    await t.run(
      `INSERT INTO session_summary (session_id, center_id, client_id, test_code, mode, items_total, items_trait, items_validity,
         mean_T, max_domain, min_domain, integrity_score, integrity_verdict, validity_score, duration_ms, events_count, completed_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NOW())
       ON DUPLICATE KEY UPDATE items_total = VALUES(items_total), integrity_verdict = VALUES(integrity_verdict), completed_at = VALUES(completed_at)`,
      [sess.id, sess.center_id, sess.client_id, sess.test_code, sess.mode, scored.meta.items_asked,
        scored.meta.trait_items, scored.meta.validity_items, scored.meta.mean_T,
        scored.meta.highest_domain ? scored.meta.highest_domain.code : null,
        scored.meta.lowest_domain ? scored.meta.lowest_domain.code : null,
        integ.integrity_score, integ.verdict, scored.validity.validity_score, duration, events.length, now]
    );
    await t.run('DELETE FROM reports WHERE session_id = ? AND status = ?', [sess.id, 'draft']);
    await t.insert('reports', {
      code: reportCode, center_id: sess.center_id, client_id: sess.client_id, session_id: sess.id,
      test_id: sess.test_id, test_code: sess.test_code, status: autoPublish ? 'published' : 'needs_review',
      version: 1, data: JSON.stringify(reportData), digest: reportData.digest,
      headline: reportData.headline.one_line, one_line: reportData.headline.one_line,
      mean_T: scored.meta.mean_T, integrity_verdict: integ.verdict, validity_score: scored.validity.validity_score,
      created_by: null, published_at: autoPublish ? now : null, created_at: now, updated_at: now
    });
    await t.insert('jobs', {
      kind: 'session_completed', payload: JSON.stringify({ session_id: sess.id, center_id: sess.center_id, report_code: reportCode }),
      run_at: now, status: 'queued', created_at: now
    });
  });

  await db.run("UPDATE respondent_tokens SET revoked_at = NOW() WHERE id = ?", [rs.id || 0]);
  logger.info('session finalized', { session: sess.code, items: scored.meta.items_asked, verdict: integ.verdict });
  return {
    code: reportCode, verdict: integ.verdict, integrity: integ.integrity_score,
    status: autoPublish ? 'published' : 'needs_review',
    queue: Math.max(0, Math.round((scored.meta.items_asked || 0) * 0.02)),
    wait_minutes: autoPublish ? 0 : 60 * 24
  };
}

async function manualFinish(ctx, mustRespondent) {
  const rs = await mustRespondent(ctx);
  if (!rs.session_id) throw E.badRequest('جلسه‌ای در کار نیست.');
  const sess = await loadSession(ctx, rs.session_id);
  if (sess.status === 'completed') return { ok: true, already: true };
  const cfg = cfgFor(sess);
  const eng = await engineFor(sess, cfg, await loadPool(sess.test_id));
  return finalize(ctx, sess, eng, rs, 'client_finish');
}

function routes(router, mustRespondent, reSeal) {
  const p = { public: true, csrf: false, respondent: true, api: true };
  router.get('/p/api/state', p, async (ctx) => state(ctx, mustRespondent));
  router.post('/p/api/next', p, async (ctx) => nextItem(ctx, mustRespondent));
  router.post('/p/api/answer', p, async (ctx) => answer(ctx, mustRespondent, reSeal));
  router.post('/p/api/sync', p, async (ctx) => syncBatch(ctx, mustRespondent));
  router.post('/p/api/event', p, async (ctx) => event(ctx, mustRespondent));
  router.post('/p/api/ping', p, async (ctx) => heartbeat(ctx, mustRespondent));
  router.post('/p/api/finish', p, async (ctx) => manualFinish(ctx, mustRespondent));
}

module.exports = { routes, loadPool, engineFor, finalize, state, nextItem, answer, logEvent, poolCache };

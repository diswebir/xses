/**
 * XSES - CAT Engine (Computerized Adaptive Testing)
 *
 * Features:
 *  - Items are drawn from a bank grouped by facet (domain/facet).
 *  - Questions from the same facet are NEVER asked consecutively (interleaved).
 *  - For each facet we track mean answer + confidence interval.
 *  - Default: ask minItemsPerFacet (8). Keep asking until CI half-width <= threshold
 *    OR maxItemsPerFacet (20) reached. If still unsure, facet is marked indeterminate.
 *  - Total test time limit enforced server-side.
 */

const { query } = require('../../config/db');

const DEFAULT_CONFIG = {
  minItemsPerFacet: parseInt(process.env.TEST_DEFAULT_MIN_ITEMS || '8', 10),
  maxItemsPerFacet: parseInt(process.env.TEST_DEFAULT_MAX_ITEMS || '20', 10),
  confidenceThreshold: parseFloat(process.env.TEST_CONFIDENCE_THRESHOLD || '0.5'),
  maxTotalItems: 240,
  timeLimitMinutes: parseInt(process.env.TEST_TIME_LIMIT_MINUTES || '45', 10)
};

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function sampleSd(values) {
  const n = values.length;
  if (n < 2) return 0;
  const m = mean(values);
  const ss = values.reduce((acc, v) => acc + (v - m) ** 2, 0);
  return Math.sqrt(ss / (n - 1));
}

function ciHalfWidth(values, threshold) {
  const n = values.length;
  if (n < 2) return Infinity;
  const sd = sampleSd(values);
  const se = sd / Math.sqrt(n);
  return 1.96 * se; // 95% CI half-width on the 1-5 scale
}

class CatEngine {
  constructor(sessionId, config = {}) {
    this.sessionId = sessionId;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.test = null;
    this.session = null;
    this.facets = {}; // facetKey -> {items: [], asked: [], answers: [], complete: false, indeterminate: false}
    this.responses = []; // {item_id, answer, order}
    this.lastFacet = null;
    this.rngSeed = sessionId;
  }

  async init() {
    this.session = await query(
      `SELECT ts.*, t.code AS test_code, t.domains, t.default_min_items_per_facet,
              t.default_max_items_per_facet, t.confidence_threshold, t.time_limit_minutes
       FROM test_sessions ts JOIN tests t ON ts.test_id = t.id
       WHERE ts.id = ? LIMIT 1`,
      [this.sessionId]
    ).then((rows) => rows[0]);
    if (!this.session) throw new Error('session_not_found');

    const testId = this.session.test_id;
    const domains = JSON.parse(this.session.domains || '["N","E","O","A","C"]');

    // Load item bank
    const items = await query(
      `SELECT id, item_code, domain, facet, facet_title, content, direction
       FROM items WHERE test_id = ? AND is_active = 1 ORDER BY domain, facet, sort_order`,
      [testId]
    );

    const minItems = this.session.default_min_items_per_facet || this.config.minItemsPerFacet;
    const maxItems = this.session.default_max_items_per_facet || this.config.maxItemsPerFacet;
    const threshold = parseFloat(this.session.confidence_threshold) || this.config.confidenceThreshold;

    for (const domain of domains) {
      const domainItems = items.filter((it) => it.domain === domain);
      const facets = {};
      for (const it of domainItems) {
        if (!facets[it.facet]) {
          facets[it.facet] = {
            domain: it.domain,
            facet: it.facet,
            facet_title: it.facet_title,
            items: [],
            asked: [],
            answers: [],
            complete: false,
            indeterminate: false,
            minItems,
            maxItems,
            threshold
          };
        }
        facets[it.facet].items.push(it);
      }
      for (const f of Object.values(facets)) {
        this.facets[f.facet] = f;
      }
    }

    // Load already given responses (resume support)
    const responses = await query(
      `SELECT r.item_id, r.answer, r.asked_order, i.facet, i.direction
       FROM responses r JOIN items i ON r.item_id = i.id
       WHERE r.session_id = ? ORDER BY r.asked_order`,
      [this.sessionId]
    );
    this.responses = responses;
    for (const r of responses) {
      const f = this.facets[r.facet];
      if (f) {
        const scored = r.direction === 'reverse' ? 6 - r.answer : r.answer;
        f.asked.push(r.item_id);
        f.answers.push(scored);
      }
    }

    // Mark already-complete facets
    for (const f of Object.values(this.facets)) {
      this.evaluateFacet(f);
    }

    this.lastFacet = this.responses.length ? this.responses[this.responses.length - 1].facet : null;
    return this;
  }

  evaluateFacet(f) {
    const n = f.answers.length;
    if (n === 0) {
      f.complete = false;
      f.indeterminate = false;
      return;
    }
    const ci = ciHalfWidth(f.answers, f.threshold);
    if (n >= f.maxItems) {
      f.complete = true;
      f.indeterminate = ci > f.threshold;
      return;
    }
    if (n >= f.minItems && ci <= f.threshold) {
      f.complete = true;
      f.indeterminate = false;
      return;
    }
    f.complete = false;
    f.indeterminate = false;
  }

  isTestDone() {
    if (this.session.status === 'completed') return true;
    const now = new Date();
    if (new Date(this.session.expires_at) <= now) return true;
    const totalAsked = this.responses.length;
    if (totalAsked >= this.config.maxTotalItems) return true;
    const allComplete = Object.values(this.facets).every((f) => f.complete);
    return allComplete;
  }

  pickNextFacet() {
    const incomplete = Object.values(this.facets).filter((f) => !f.complete);
    if (incomplete.length === 0) return null;

    // Never pick the same facet twice in a row if another option exists
    const candidates = incomplete.filter((f) => f.facet !== this.lastFacet);
    const pool = candidates.length > 0 ? candidates : incomplete;

    // Weight by uncertainty (CI half-width); not-yet-started facets get max weight
    const weights = pool.map((f) => {
      if (f.answers.length === 0) return 10;
      return ciHalfWidth(f.answers, f.threshold) + 1;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.nextRandom() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  nextRandom() {
    // Simple LCG seeded deterministic RNG
    this.rngSeed = (this.rngSeed * 1103515245 + 12345) & 0x7fffffff;
    return this.rngSeed / 0x7fffffff;
  }

  pickItemFromFacet(f) {
    const notAsked = f.items.filter((it) => !f.asked.includes(it.id));
    if (notAsked.length === 0) return null;
    // Deterministic pseudo-random pick
    const idx = Math.floor(this.nextRandom() * notAsked.length);
    return notAsked[idx];
  }

  async nextItem() {
    if (this.isTestDone()) return { done: true, session: this.session };

    const facet = this.pickNextFacet();
    if (!facet) return { done: true, session: this.session };

    const item = this.pickItemFromFacet(facet);
    if (!item) {
      // facet exhausted but not complete -> mark complete/indeterminate and try again
      facet.complete = true;
      facet.indeterminate = true;
      return this.nextItem();
    }

    const progress = this.progress();
    return {
      done: false,
      item: {
        id: item.id,
        item_code: item.item_code,
        domain: item.domain,
        facet: item.facet,
        facet_title: item.facet_title,
        content: item.content,
        direction: item.direction
      },
      facet,
      progress,
      session: this.session
    };
  }

  progress() {
    const facets = Object.values(this.facets);
    const totalAsked = facets.reduce((a, f) => a + f.asked.length, 0);
    const totalBank = facets.reduce((a, f) => a + f.items.length, 0);
    const completeCount = facets.filter((f) => f.complete).length;
    return {
      totalAsked,
      totalBank,
      completeFacets: completeCount,
      totalFacets: facets.length,
      percent: totalBank ? Math.round((totalAsked / Math.min(totalBank, this.config.maxTotalItems)) * 100) : 0
    };
  }

  async recordAnswer(itemId, answer, responseTimeMs, violationFlag = 0) {
    answer = parseInt(answer, 10);
    if (answer < 1 || answer > 5) throw new Error('invalid_answer');

    const item = await query('SELECT id, facet, direction FROM items WHERE id = ? LIMIT 1', [itemId]).then((rows) => rows[0]);
    if (!item) throw new Error('item_not_found');

    const scored = item.direction === 'reverse' ? 6 - answer : answer;
    const f = this.facets[item.facet];
    if (f) {
      f.asked.push(itemId);
      f.answers.push(scored);
      this.evaluateFacet(f);
    }

    const order = this.responses.length + 1;
    await query(
      `INSERT INTO responses (session_id, item_id, answer, response_time_ms, asked_order, violation_flag, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW())`,
      [this.sessionId, itemId, answer, responseTimeMs || null, order, violationFlag ? 1 : 0]
    );
    this.responses.push({ item_id: itemId, answer, facet: item.facet, order });

    await query(
      `UPDATE test_sessions SET items_asked = items_asked + 1, current_facet = ?, status = 'in_progress' WHERE id = ?`,
      [item.facet, this.sessionId]
    );

    this.lastFacet = item.facet;
    return { facet: item.facet, done: this.isTestDone() };
  }

  async finish() {
    if (this.session.status !== 'completed') {
      await query(`UPDATE test_sessions SET status = 'completed', completed_at = NOW() WHERE id = ?`, [this.sessionId]);
      this.session.status = 'completed';
      this.session.completed_at = new Date();
    }
    return this.session;
  }
}

module.exports = { CatEngine, DEFAULT_CONFIG };

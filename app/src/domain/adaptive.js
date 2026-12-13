'use strict';
/**
 * XSES adaptive engine (deterministic, seed-bound, DB-agnostic).
 *
 * Two modes:
 *   adaptive   — starts at `minItemsPerParam` per domain, adds blocks of 4 until
 *                the stop rule is satisfied, hard-capped by `maxItemsPerParam`.
 *   fixed_full — the whole canonical bank (240 canonical items), interleaved
 *                under the same spacing rules; no early stopping.
 *
 * Stop rule for a domain (ALL must hold, otherwise a block is added):
 *   1. n >= minItemsPerParam
 *   2. SE(theta) <= seThreshold            (EAP posterior SD + test information)
 *   3. max band posterior >= bandConfidence  (the interpretive band is stable)
 *   4. every facet of the domain observed >= facetMinObservations times
 *   5. n < maxItemsPerParam                (otherwise: forced stop, low confidence)
 *
 * Scatter rules (anti-clustering / anti-gaming):
 *   same facet  -> min gap 4 items
 *   same domain -> min gap 2 items
 *   mirror pair -> gap between 6 and 12 items, else the partner is blocked
 *   keying      -> each rolling window of 10 kept between 25% and 65% reversed
 *   attention   -> injected every `attentionEvery` trait items
 *   validity    -> ~validityShare of all slots, rotating L / F / SD
 *
 * The client receives exactly one item per request and never sees future items.
 */

const grm = require('./grm');
const META = require('./neo-meta');

const CATS = 5; // response categories 0..4

function keyToCat(value, keying) {
  const v = Math.max(0, Math.min(CATS - 1, value | 0));
  return keying === -1 ? (CATS - 1 - v) : v;
}
function catToValue(cat, keying) {
  return keying === -1 ? (CATS - 1 - cat) : cat;
}
function scored(item, value) {
  // 0..4 toward the trait pole, after reverse keying
  const v = Math.max(0, Math.min(4, value | 0));
  return item.keying === -1 ? 4 - v : v;
}

class AdaptiveEngine {
  /**
   * @param pool  { traits: [items], validity: {L,F,SD,ATT}, domains: [codes], facetsByDomain }
   * @param cfg   merged adaptive config
   * @param opts  { seed, mode, minItemsPerParam, maxItemsPerParam, seThreshold,
   *                bandConfidence, facetMin, globalMaxItems, attentionEvery, validityShare }
   */
  constructor(pool, cfg, opts) {
    this.cfg = cfg || {};
    this.o = Object.assign({
      mode: 'adaptive',
      seed: 'seed',
      minItemsPerParam: this.cfg.minItemsPerParam || 20,
      maxItemsPerParam: this.cfg.maxItemsPerParam || 34,
      absoluteMaxItemsPerParam: this.cfg.absoluteMaxItemsPerParam || 50,
      seThreshold: this.cfg.seThreshold || 0.25,
      bandConfidence: this.cfg.bandConfidence || 0.85,
      facetMin: this.cfg.facetMinObservations || 3,
      attentionEvery: this.cfg.attentionEvery || this.cfg.attention || 22,
      validityShare: this.cfg.validityShare || 0.15,
      globalMaxItems: 0,
      weights: this.cfg.weights || {}
    }, opts || {});
    this.grid = grm.makeGrid(
      (this.cfg.thetaGrid && this.cfg.thetaGrid.min) || -4,
      (this.cfg.thetaGrid && this.cfg.thetaGrid.max) || 4,
      (this.cfg.thetaGrid && this.cfg.thetaGrid.step) || 0.05
    );
    // Diffuse prior: an informative N(0,1) prior would shrink extreme trait levels
    // toward the mean and bias high/low scorers. 3.0 keeps EAP close to MLE while
    // still preventing infinite estimates after 1-2 items.
    this.priorSd = this.cfg.priorSd || 3.0;

    this.traits = pool.traits.slice();
    this.validity = pool.validity;
    this.domains = pool.domains;
    this.facetsByDomain = pool.facetsByDomain;

    // deterministic shuffle for fixed mode + validity queues
    this.rngState = hashSeed(this.o.seed);
    this.rand = makeRng(this.rngState);

    this.byCode = {};
    this.traits.forEach((it) => { this.byCode[it.code] = it; });
    Object.keys(this.validity).forEach((sc) => {
      (this.validity[sc] || []).forEach((it) => { this.byCode[it.code] = it; if (!it.domain) it.domain = 'V'; });
    });

    this.order = [];             // sequence of asked item codes
    this.answers = {};           // code -> {value, cat, rt, ts}
    this.st = {};                // per-domain state
    this.domains.forEach((d) => {
      this.st[d] = {
        n: 0, theta: 0, se: 9, band: 'A', bandConf: 0, stop: false, stopReason: '',
        blocks: 0, facets: {}, items: [], bandHistory: [], lastSe: null, lastSeAtBlock: undefined,
        est: grm.estimate(this.grid, [], this.priorSd)
      };
      this.facetsByDomain[d].forEach((f) => { this.st[d].facets[f] = 0; });
    });

    this.vQueue = this._buildValidityQueue();
    this.lastValidityScale = '';
    this.vConsumed = { L: 0, F: 0, SD: 0, ATT: 0 };

    if (this.o.mode === 'fixed_full' || this.o.mode === 'fixed') this.fixedOrder = this._buildFixedOrder();
    else this.fixedOrder = null;

    this.finished = false;
    this.finishReason = '';
  }

  /* ---------------------------- helpers ---------------------------------- */

  _buildValidityQueue() {
    const share = this.o.validityShare;
    const estTotal = this.o.mode === 'fixed_full' ? 300 : this.domains.length * this.o.minItemsPerParam;
    const want = Math.max(12, Math.round(estTotal * share));
    const q = [];
    const plan = { L: 0.45, SD: 0.25, F: 0.3 };
    Object.keys(plan).forEach((sc) => {
      const pool = (this.validity[sc] || []).slice();
      const n = Math.min(pool.length, Math.round(want * plan[sc]));
      for (let i = 0; i < n; i++) q.push(pool[i]);
    });
    return shuffleWith(q, this.rand);
  }

  /** full-bank order with spacing constraints honoured (greedy insertion) */
  _buildFixedOrder() {
    const out = [];
    const buckets = {};
    this.domains.forEach((d) => { buckets[d] = shuffleWith(this.traits.filter((i) => i.domain === d), this.rand); });
    const vq = this.validityQueueForFixed();
    const mirrorPos = {};
    let guard = 0;
    while (guard++ < 2000) {
      let placed = false;
      const orderD = shuffleWith(this.domains.slice(), this.rand);
      for (let i = 0; i < orderD.length; i++) {
        const d = orderD[i];
        const arr = buckets[d];
        if (!arr || !arr.length) continue;
        const idx = pickValid(arr, out, this.o, mirrorPos, d);
        if (idx < 0) continue;
        const it = arr.splice(idx, 1)[0];
        out.push(it);
        if (it.mirror) mirrorPos[it.mirror] = out.length - 1;
        placed = true;
        if (vq.length && out.length % 9 === 0) {
          const v = vq.shift();
          out.push(v);
          if (v.mirror) mirrorPos[v.mirror] = out.length - 1;
        }
      }
      if (!placed) break;
    }
    // leftovers (constraints unsatisfiable) appended, still spaced as far as possible
    this.domains.forEach((d) => { (buckets[d] || []).forEach((it) => out.push(it)); });
    vq.forEach((v) => out.push(v));
    return out;
  }

  validityQueueForFixed() {
    const q = [];
    ['L', 'F', 'SD', 'ATT'].forEach((sc) => { (this.validity[sc] || []).forEach((it) => q.push(it)); });
    return shuffleWith(q, this.rand);
  }

  recentCodes(k) { return this.order.slice(-k); }

  lastDomains(k) {
    const out = [];
    for (let i = this.order.length - 1; i >= 0 && out.length < k; i--) {
      const it = this.byCode[this.order[i]];
      if (it && it.domain && it.domain !== 'V') out.push(it.domain);
    }
    return out;
  }

  facetGap(facet) {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const it = this.byCode[this.order[i]];
      if (it && it.facet === facet) return this.order.length - 1 - i;
    }
    return 999;
  }
  domainGap(domain) {
    for (let i = this.order.length - 1; i >= 0; i--) {
      const it = this.byCode[this.order[i]];
      if (it && it.domain === domain) return this.order.length - 1 - i;
    }
    return 999;
  }
  mirrorGap(mirror) {
    if (!mirror) return 999;
    for (let i = this.order.length - 1; i >= 0; i--) {
      const it = this.byCode[this.order[i]];
      if (it && it.mirror === mirror) return this.order.length - 1 - i;
    }
    return 999;
  }
  /** fraction of reversed-keyed items inside the last window */
  /** share of reverse-keyed items among the last `window` trait items presented */
  reverseShareInWindow(window) {
    const arr = this.order.slice(-window).map((c) => this.byCode[c]).filter((i) => i && i.kind === 'trait');
    if (!arr.length) return 0.5;
    return arr.filter((i) => i.keying === -1).length / arr.length;
  }

  /* ------------------------------ estimation ------------------------------ */

  refreshDomain(d, keepHistory) {
    const st = this.st[d];
    const answers = st.items.map((code) => {
      const it = this.byCode[code];
      return { item: it, cat: keyToCat(this.answers[code].value, it.keying) };
    });
    const est = grm.estimate(this.grid, answers, this.priorSd, (it) => it.loading || 1);
    st.est = est;
    st.theta = est.theta;
    // posterior SD is the reported measurement error (consistent with the band posterior)
    st.se = est.se;
    // band posterior from the grid, using the theta bands of the norm model
    let best = { code: 'A', mass: 0 };
    st.bandHistory = st.bandHistory || [];
    const BAND_THETA = META.BANDS.map((b) => ({ code: b.code, lo: b.theta[0], hi: b.theta[1] }));
    BAND_THETA.forEach((b) => {
      const m = grm.massBetween(est, b.lo, b.hi);
      if (m > best.mass) best = { code: b.code, mass: m };
    });
    st.band = best.code;
    st.bandConf = best.mass;
    if (keepHistory !== false) {
      st.bandHistory.push(best.code);
      if (st.bandHistory.length > 3) st.bandHistory.shift();
    }
    return st;
  }

  /* --------------------------- termination -------------------------------- */

  bandPosteriors(st) {
    if (!st.est) return [];
    return META.BANDS
      .map((b) => ({ code: b.code, mass: grm.massBetween(st.est, b.theta[0], b.theta[1]), lo: b.theta[0], hi: b.theta[1] }))
      .sort((a, b) => b.mass - a.mass);
  }

  /**
   * Termination test for one domain.
   *
   * The SE criterion is the primary one: it is the only quantity that can be
   * driven to a target. Band confidence is used as a *sanity* gate — when a
   * respondent sits exactly on a band boundary, no number of extra items can
   * produce 85% posterior mass on one band, so after one escalation block we
   * stop and publish the result with `boundary: true` instead of asking
   * forever. This is reported to the clinician as "borderline".
   */
  shouldStopDomain(d) {
    const st = this.st[d];
    if (!st.bandHistory) st.bandHistory = [];
    if (st.stop) return true;
    if (this.o.mode === 'fixed_full') {
      const total = this.traits.filter((i) => i.domain === d).length;
      if (st.n >= total) { st.stop = true; st.stopReason = 'bank_exhausted'; return true; }
      return false;
    }
    if (st.n >= this.o.absoluteMaxItemsPerParam) { st.stop = true; st.stopReason = 'absolute_max'; return true; }
    if (st.n >= this.o.maxItemsPerParam) { st.stop = true; st.stopReason = 'max_items_reached'; return true; }
    if (st.n < this.o.minItemsPerParam) return false;

    const seOk = st.se <= this.o.seThreshold;
    const stableBand = st.bandHistory.length >= 3 && st.bandHistory.every((b) => b === st.band);
    const facetsArr = Object.keys(st.facets);
    const facetsOk = !facetsArr.length || facetsArr.every((f) => st.facets[f] >= this.o.facetMin ||
      this.traits.filter((i) => i.facet === f).length < this.o.facetMin);
    const post = this.bandPosteriors(st);
    const bandConf = post.length ? post[0].mass : 0;
    const runnerUp = post.length > 1 ? post[1] : null;
    st.band = post.length ? post[0].code : 'A';
    st.bandConf = bandConf;
    // "resolved" = one band clearly dominates, or the alternatives are negligible
    const resolved = bandConf >= this.o.bandConfidence || (runnerUp ? runnerUp.mass < 0.10 : true);
    st.runnerUp = runnerUp ? runnerUp.code : null;
    const boundaryCase = seOk && !resolved;

    if (seOk && stableBand && facetsOk) {
      if (resolved) { st.stop = true; st.stopReason = 'precision_met'; st.boundary = false; return true; }
      if (boundaryCase) {
        if (!st.escalated) { st.escalated = 1; return false; }   // one extra block to try to resolve it
        st.stop = true; st.stopReason = 'boundary_confirmed'; st.boundary = true; return true;
      }
      if (!stableBand) return false;
      if (!facetsOk) return false;
      st.stop = true; st.stopReason = 'precision_met_soft'; st.boundary = true; return true;
    }

    // stagnation guard: 8 more items must buy at least 0.012 of SE, otherwise stop
    if (st.lastSeAtBlock === undefined) { st.lastSe = st.se; st.lastSeAtBlock = st.n; }
    if (st.n - st.lastSeAtBlock >= 8) {
      const improvement = (st.lastSe === null ? st.se : st.lastSe) - st.se;
      st.lastSe = st.se;
      st.lastSeAtBlock = st.n;
      if (improvement < 0.012) {
        st.stop = true;
        st.stopReason = seOk ? 'stagnant_boundary' : 'stagnant_low_precision';
        st.boundary = seOk;
        st.confidence = 'reduced';
        return true;
      }
    }
    return false;
  }

  allStopped() {
    return this.domains.every((d) => this.shouldStopDomain(d) || this.st[d].poolEmpty);
  }

  activeDomains() {
    return this.domains.filter((d) => {
      if (this.st[d].stop) return false;
      const avail = this.traits.filter((i) => i.domain === d && !this.answers[i.code]).length;
      if (!avail) { this.st[d].poolEmpty = true; this.st[d].stopReason = this.st[d].stopReason || 'pool_empty'; return false; }
      return true;
    });
  }

  /* ------------------------------ selection ------------------------------- */

  domainPressure(d) {
    const st = this.st[d];
    const minN = this.o.mode === 'fixed_full' ? 9999 : this.o.minItemsPerParam;
    const needCount = Math.max(0, (minN - st.n)) / Math.max(1, minN);
    const needSe = Math.max(0, st.se - this.o.seThreshold) * 2;
    const facetsArr = Object.keys(st.facets);
    const facetShort = facetsArr.length
      ? facetsArr.filter((f) => st.facets[f] < this.o.facetMin).length / facetsArr.length
      : 0;
    const share = this.o.mode === 'fixed_full' ? 0 : st.n / Math.max(1, this.domains.length ? this.o.minItemsPerParam : 1);
    return { needCount, needSe, facetShort, share, total: needCount * 1.2 + needSe + facetShort * 1.1 - share * 0.25 };
  }

  chooseDomain() {
    const act = this.activeDomains();
    if (!act.length) return null;
    const gap = Math.max(1, this.o.domainSpacing || 2);
    const recent = this.lastDomains(gap);
    const scored = act.map((d) => {
      let s = this.domainPressure(d).total;
      const lastIdx = recent.indexOf(d);
      if (lastIdx >= 0) s -= 4 + (gap - lastIdx);   // hard: a domain may not repeat inside the window
      s += this.rand() * 0.08;
      return { d, s, banned: lastIdx >= 0 };
    }).sort((a, b) => b.s - a.s);
    const free = scored.filter((x) => !x.banned);
    if (free.length) return free[0].d;
    return scored[0].d;                        // only one candidate left
  }

  chooseItem(domain) {
    const st = this.st[domain];
    const w = this.o.weights;
    const theta = st.theta;
    const pos = this.order.length;
    const wantReverse = this.reverseShareInWindow(10) < 0.3;
    const minGap = this.cfg.facetSpacing || 4;
    const candidates = this.traits.filter((i) => i.domain === domain && !this.answers[i.code]);
    let best = null, bestScore = -Infinity;
    for (let c = 0; c < candidates.length; c++) {
      const it = candidates[c];
      const info = grm.itemInfo(theta, it);
      const facetSeen = st.facets[it.facet] || 0;
      const facetCapable = this.traits.filter((x) => x.facet === it.facet && !this.answers[x.code]).length;
      let s = (w.info || 1) * Math.min(2.2, info) / 1.6;
      if (facetSeen < this.o.facetMin) s += (w.facetDeficit || 0.85) * (this.o.facetMin - facetSeen) / Math.max(1, this.o.facetMin);
      else s -= 0.25 * (facetSeen - this.o.facetMin);
      if (facetCapable && facetSeen >= this.o.facetMin && facetCapable <= 1) s += 0.1;
      const fg = this.facetGap(it.facet);
      if (fg < minGap) s -= (w.repeatPenalty || 0.9) * (minGap - fg) * 1.8;
      if (wantReverse && it.keying === -1) s += 0.55;
      if (!wantReverse && it.keying === 1 && this.reverseShareInWindow(10) < 0.5) s += 0.08;
      const mg = this.mirrorGap(it.mirror);
      if (it.mirror && mg < (this.cfg.mirrorSpacingMin || 6)) s -= 40;
      if (it.mirror && mg > (this.cfg.mirrorSpacingMax || 12) && mg < 900) s -= 0.35;
      s -= (w.fatigue || 0.4) * (it.words / 12) * (pos / Math.max(60, this.estimateTotal()));
      if (it.reserve) s -= 0.3;                       // reserve items only when needed
      s += (it.a - 1.0) * 0.25;                       // prefer better-discriminating items
      if (this.rand() < (this.cfg.explorationShare || 0.05)) s += 0.6; // light exploration
      s += this.rand() * 0.05;
      if (s > bestScore) { bestScore = s; best = it; }
    }
    return best;
  }

  chooseValidity() {
    if (!this.vQueue.length) return null;
    const bannedGap = 6;
    for (let i = 0; i < this.vQueue.length; i++) {
      const it = this.vQueue[i];
      if (this.answers[it.code]) continue;
      if (it.kind === 'attention') return this.vQueue.splice(i, 1)[0];
      const sameScaleRecent = this.order.slice(-bannedGap).some((c) => this.byCode[c] && this.byCode[c].scale === it.scale);
      if (!sameScaleRecent && it.scale !== this.lastValidityScale) return this.vQueue.splice(i, 1)[0];
    }
    return null;
  }

  nextAttention() {
    const list = (this.validity.ATT || []).filter((i) => !this.answers[i.code]);
    if (!list.length) return null;
    return list[0];
  }

  /* -------------------------------- loop ---------------------------------- */

  /**
   * Resume-safe accessor: if an item was served but never answered, the SAME
   * item is returned again (a dropped response must not skip a question).
   */
  serve() {
    if (this.pending && !this.answers[this.pending.code]) {
      const it = this.byCode[this.pending.code];
      return { code: it.code, seq: this.pending.seq, item: it, kind: it.kind, scale: it.scale || null,
        domain: it.domain, facet: it.facet, isAttention: it.kind === 'attention',
        isValidity: it.kind !== 'trait', progress: this.progress(), requeue: true,
        remainingEstimate: Math.max(0, this.estimateTotal() - this.order.length) };
    }
    return this.next();
  }

  /** @returns {item, index, isAttention, isValidity} or null when finished */
  next() {
    if (this.finished) return null;
    const seq = this.order.length;

    if (this.fixedOrder) {
      while (this.fixedOrder.length) {
        const it = this.fixedOrder.shift();
        if (this.answers[it.code]) continue;
        return this._push(it, seq);
      }
      this.finished = true; this.finishReason = 'fixed_complete';
      return null;
    }

    // attention check first (mandatory, evenly spaced)
    const every = Math.max(8, this.o.attentionEvery);
    const traitAsked = this.order.filter((c) => this.byCode[c] && this.byCode[c].kind === 'trait').length;
    if (traitAsked > 0 && traitAsked % every === 0) {
      const att = this.nextAttention();
      if (att) return this._push(att, seq);
    }

    // periodic validity item
    const wantV = Math.floor((seq + 1) * this.o.validityShare);
    const gotV = this.order.filter((c) => this.byCode[c] && this.byCode[c].kind !== 'trait').length;
    if (gotV < wantV && seq > 3) {
      const v = this.chooseValidity();
      if (v) return this._push(v, seq);
    }

    const d = this.chooseDomain();
    if (!d) { this.finished = true; this.finishReason = this.stopSummary(); return null; }
    const it = this.chooseItem(d);
    if (!it) { this.st[d].poolEmpty = true; this.st[d].stop = true; this.st[d].stopReason = 'pool_empty'; return this.next(); }
    return this._push(it, seq);
  }

  _push(it, seq) {
    this.order.push(it.code);
    this.pending = { code: it.code, seq: seq, sentAt: Date.now() };
    return {
      code: it.code, seq: seq, item: it,
      kind: it.kind, scale: it.scale || null,
      domain: it.domain, facet: it.facet,
      isAttention: it.kind === 'attention',
      isValidity: it.kind !== 'trait',
      progress: this.progress(),
      remainingEstimate: this.estimateTotal() - seq - 1
    };
  }

  /** submit the response for the pending item. value = 0..4 raw scale index */
  submit(value, meta) {
    const p = this.pending;
    if (!p) throw new Error('no pending item');
    const it = this.byCode[p.code];
    if (!it) throw new Error('unknown item ' + p.code);
    const v = Math.max(0, Math.min(4, Number(value) | 0));
    this.answers[it.code] = {
      value: v, cat: keyToCat(v, it.keying),
      scored: scored(it, v),
      rt: (meta && meta.rt) || null,
      ts: (meta && meta.ts) || Date.now(),
      seq: p.seq
    };
    this.pending = null;

    if (it.kind === 'trait') {
      const st = this.st[it.domain];
      st.n++; st.items.push(it.code);
      st.facets[it.facet] = (st.facets[it.facet] || 0) + 1;
      this.refreshDomain(it.domain);
      if (st.n % 4 === 0 || st.n >= this.o.minItemsPerParam) {
        st.blocks = Math.ceil(st.n / 4);
        this.shouldStopDomain(it.domain);
      }
    } else {
      this.lastValidityScale = it.scale;
      this.vConsumed[it.scale] = (this.vConsumed[it.scale] || 0) + 1;
    }

    const done = this.finished || this.allStopped() ||
      (this.o.globalMaxItems > 0 && this.order.length >= this.o.globalMaxItems);
    if (done && !this.finished) {
      this.finished = true;
      this.finishReason = this.stopSummary();
    }
    return { done: this.finished, next: this.finished ? null : this.next() };
  }

  /** compact, transportable state — stored in assessment_sessions.engine_state */
  snapshot() {
    const bh = {}, esc = {}, lse = {}, lat = {}, stop = {}, sr = {}, bd = {};
    this.domains.forEach((d) => {
      const st = this.st[d];
      bh[d] = st.bandHistory || [];
      esc[d] = st.escalated || 0;
      lse[d] = st.lastSe === undefined ? null : st.lastSe;
      lat[d] = st.lastSeAtBlock === undefined ? null : st.lastSeAtBlock;
      stop[d] = !!st.stop;
      sr[d] = st.stopReason || '';
      bd[d] = !!st.boundary;
    });
    return {
      v: 1, mode: this.o.mode, seed: this.o.seed, order: this.order,
      bh, esc, lse, lat, stop, sr, bd,
      lastValidityScale: this.lastValidityScale || '',
      finished: !!this.finished, finishReason: this.finishReason || '',
      pending: this.pending ? this.pending.code : null
    };
  }

  /**
   * Rebuilds the engine from a snapshot + the persisted answer log.
   * No re-derivation of stop history: it is carried in the snapshot, so a
   * resumed session continues with exactly the same policy it had.
   */
  restore(snap, records) {
    if (!snap || !Array.isArray(snap.order)) return this;
    this.order = snap.order.slice();
    (records || []).forEach((r) => {
      const it = this.byCode[r.code];
      if (!it) return;
      this.answers[it.code] = {
        value: r.value, cat: keyToCat(r.value, it.keying), scored: scored(it, r.value),
        rt: r.rt || null, ts: r.ts || null, seq: this.order.indexOf(it.code)
      };
      if (it.kind === 'trait') {
        const st = this.st[it.domain];
        st.n++; if (st.items.indexOf(it.code) < 0) st.items.push(it.code);
        st.facets[it.facet] = (st.facets[it.facet] || 0) + 1;
      }
    });
    this.domains.forEach((d) => {
      const st = this.st[d];
      st.bandHistory = (snap.bh && snap.bh[d]) || [];
      st.escalated = (snap.esc && snap.esc[d]) || 0;
      st.lastSe = snap.lse ? snap.lse[d] : null;
      st.lastSeAtBlock = snap.lat && snap.lat[d] != null ? snap.lat[d] : undefined;
      st.stop = !!(snap.stop && snap.stop[d]);
      st.stopReason = (snap.sr && snap.sr[d]) || '';
      st.boundary = !!(snap.bd && snap.bd[d]);
      if (st.n) this.refreshDomain(d, false);
    });
    this.vQueue = this.vQueue.filter((v) => !this.answers[v.code]);
    if (this.fixedOrder) this.fixedOrder = this.fixedOrder.filter((v) => !this.answers[v.code]);
    this.lastValidityScale = snap.lastValidityScale || '';
    this.finished = !!snap.finished;
    this.finishReason = snap.finishReason || '';
    this.pending = snap.pending && !this.answers[snap.pending] ? { code: snap.pending, seq: this.order.indexOf(snap.pending), sentAt: Date.now() } : null;
    if (this.pending && this.order[this.order.length - 1] !== this.pending.code) {
      // the item was served but never answered: keep it at the tail of the order
      this.order.push(this.pending.code);
    }
    return this;
  }

  /** number of raw responses already recorded (for resume) */
  answeredCount() { return Object.keys(this.answers).length; }

  /** rebuild from persistence: replay codes+values in order */
  replay(records) {
    records.forEach((r) => {
      const it = this.byCode[r.code];
      if (!it) return;
      this.order.push(it.code);
      this.answers[it.code] = {
        value: r.value, cat: keyToCat(r.value, it.keying),
        scored: scored(it, r.value), rt: r.rt || null, ts: r.ts || null, seq: this.order.length - 1
      };
      if (it.kind === 'trait') {
        const st = this.st[it.domain];
        st.n++; st.items.push(it.code);
        st.facets[it.facet] = (st.facets[it.facet] || 0) + 1;
      } else {
        this.lastValidityScale = it.scale;
        this.vConsumed[it.scale] = (this.vConsumed[it.scale] || 0) + 1;
        if (it.kind === 'attention') this.vConsumed.ATT = Math.max(0, (this.vConsumed.ATT || 0));
      }
    });
    this.domains.forEach((d) => { if (this.st[d].n) this.refreshDomain(d); });
    // re-evaluate stop rules with the replayed history
    this.domains.forEach((d) => { if (this.st[d].n >= this.o.minItemsPerParam) this.shouldStopDomain(d); });
    this.vQueue = this.vQueue.filter((v) => !this.answers[v.code]);
    if (this.fixedOrder) this.fixedOrder = this.fixedOrder.filter((v) => !this.answers[v.code]);
    this.pending = null;
    return this;
  }

  estimateTotal() {
    if (this.o.mode === 'fixed_full') return this.traits.length + (this.vQueue.length || 45);
    let rem = 0;
    this.domains.forEach((d) => {
      const st = this.st[d];
      if (st.stop) return;
      const minLeft = Math.max(0, this.o.minItemsPerParam - st.n);
      const seLeft = Math.max(0, Math.ceil((st.se - this.o.seThreshold) / 0.06) * 4);
      rem += Math.max(minLeft, Math.min(seLeft, this.o.maxItemsPerParam - st.n));
    });
    return this.order.length + rem + Math.max(0, this.vQueue.length - 6);
  }

  progress() {
    const tot = Math.max(1, this.estimateTotal());
    return Math.min(0.99, this.order.length / tot);
  }

  /** which stop condition is still failing for a domain (diagnostics + admin panel) */
  blockingReason(d) {
    const st = this.st[d];
    if (!st) return 'unknown';
    if (st.n < this.o.minItemsPerParam) return 'min_items';
    if (st.se > this.o.seThreshold) return 'se';
    if (st.bandConf < this.o.bandConfidence) return 'band_confidence';
    if (!(st.bandHistory.length >= 3 && st.bandHistory.every((b) => b === st.band))) return 'band_stability';
    const facetsOk = Object.keys(st.facets).every((f) => st.facets[f] >= this.o.facetMin ||
      this.traits.filter((i) => i.facet === f).length < this.o.facetMin);
    if (!facetsOk) return 'facet_coverage';
    return 'capacity';
  }

  stopSummary() {
    const parts = this.domains.map((d) => `${d}:${this.st[d].stopReason || (this.st[d].stop ? 'stop' : 'open')}(${this.st[d].n})`);
    return parts.join(' ');
  }

  /** final measurement table for scoring */
  result() {
    const out = { mode: this.o.mode, items: [], perDomain: {}, answered: this.answeredCount(), finishReason: this.finishReason };
    this.order.forEach((c, i) => {
      const it = this.byCode[c];
      const a = this.answers[c];
      if (!it) return;
      out.items.push({
        seq: i, code: c, kind: it.kind, scale: it.scale || null,
        domain: it.domain, facet: it.facet, value: a ? a.value : null,
        scored: a ? a.scored : null, rt: a ? a.rt : null, ts: a ? a.ts : null,
        keying: it.keying, stem: it.stem
      });
    });
    this.domains.forEach((d) => {
      const st = this.st[d];
      out.perDomain[d] = {
        n: st.n, theta: round(st.theta, 3), se: round(st.se, 3), seTest: round(st.est ? st.est.seTest : st.se, 3),
        band: st.band, bandConfidence: round(st.bandConf, 3), boundary: !!st.boundary,
        confidence: st.confidence || (st.stopReason === 'precision_met' || st.stopReason === 'boundary_confirmed' ? 'high' : 'reduced'),
        band_posterior: this.bandPosteriors(st).map((x) => ({ code: x.code, mass: round(x.mass, 3) })),
        stop: st.stop,
        stopReason: st.stopReason, facets: st.facets,
        posterior: st.est ? { mean: round(st.est.mean, 3), variance: round(st.est.variance, 4) } : null
      };
    });
    return out;
  }
}

/* ------------------------------ utilities --------------------------------- */

/**
 * Greedy placement for fixed_full mode: returns the index of the best candidate
 * for `domain` at position `pos`. Hard preference order:
 *   1) satisfies domain-gap, facet-gap and mirror-gap
 *   2) least violation cost (so the sequence degrades gracefully at the tail)
 */
function pickValid(arr, out, o, mirrorPos, domain) {
  const pos = out.length;
  const gapF = o.facetSpacing || 4;
  let bestIdx = -1, bestCost = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i];
    let cost = 0;
    const lastD = out.length ? out[out.length - 1].domain : '';
    if (it.domain === lastD) cost += 6;                // avoid two items of the same domain side by side
    const facetIdx = findLast(out, (x) => x.facet === it.facet);
    if (facetIdx >= 0 && pos - facetIdx < gapF) cost += 3 * (gapF - (pos - facetIdx));
    if (it.mirror && mirrorPos[it.mirror] !== undefined) {
      const g = Math.abs(pos - mirrorPos[it.mirror]);
      if (g < 6) cost += 12;
      else if (g > (o.mirrorSpacingMax || 12)) cost += 0.2;
    }
    if (cost === 0) return i;
    if (cost < bestCost) { bestCost = cost; bestIdx = i; }
  }
  return bestCost <= 6 ? bestIdx : -1;   // refuse to place only when the domain is exhausted/blocked
}

function findLast(arr, fn) {
  for (let i = arr.length - 1; i >= 0; i--) if (fn(arr[i], i)) return i;
  return -1;
}

function hashSeed(str) {
  let h = 2166136261 >>> 0;
  const s = String(str);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffleWith(arr, rand) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
function bandIndexOf(code) {
  const i = META.BANDS.findIndex((b) => b.code === code);
  return i < 0 ? 2 : i;
}

function round(v, d) { const p = Math.pow(10, d || 0); return Math.round((Number(v) || 0) * p) / p; }

module.exports = { AdaptiveEngine, keyToCat, catToValue, scored, CATS };

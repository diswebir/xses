'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/assessment/engine');

// Deterministic PRNG so tests are reproducible.
function prng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

test('scoreValue reverse-codes negatively keyed items', () => {
  assert.strictEqual(E.scoreValue(5, 1), 5);
  assert.strictEqual(E.scoreValue(5, -1), 1);
  assert.strictEqual(E.scoreValue(1, -1), 5);
  assert.strictEqual(E.scoreValue(3, -1), 3);
});

test('bands follow the configured cut-offs', () => {
  assert.strictEqual(E.bandOf(1.5), 'low');
  assert.strictEqual(E.bandOf(3), 'mid');
  assert.strictEqual(E.bandOf(4.2), 'high');
  assert.strictEqual(E.bandOf(null), null);
});

test('facet stop rule needs enough items and a confident band', () => {
  const cfg = E.loadContent().cfg;
  assert.strictEqual(E.facetResolved({ n: 2, mean: 1, sd: 0 }, cfg), false);
  assert.strictEqual(E.facetResolved({ n: 3, mean: 1.2, sd: 0 }, cfg), true, 'tight low band');
  assert.strictEqual(E.facetResolved({ n: 3, mean: 3, sd: 1.5 }, cfg), false, 'wide CI around middle');
  assert.strictEqual(E.facetResolved({ n: 10, mean: 3, sd: 2 }, cfg), true, 'max items reached');
});

test('nextItem starts with four items per domain over different facets', () => {
  const rng = prng(7);
  const answers = [];
  for (let i = 0; i < 20; i++) {
    const it = E.nextItem(answers, { rng });
    answers.push({ item_id: it.id, response: 3, rt_ms: 3000 });
  }
  const bank = E.loadContent().bank.items;
  const byDomain = {};
  const facetsByDomain = {};
  for (const a of answers) {
    const it = bank.find((x) => x.id === a.item_id);
    byDomain[it.domain] = (byDomain[it.domain] || 0) + 1;
    (facetsByDomain[it.domain] = facetsByDomain[it.domain] || new Set()).add(it.facet);
  }
  for (const d of ['N', 'E', 'O', 'A', 'C']) {
    assert.strictEqual(byDomain[d], 4, `domain ${d}`);
    assert.strictEqual(facetsByDomain[d].size, 4, `distinct facets in ${d}`);
  }
});

test('nextItem never repeats an item and interleaves domains', () => {
  const rng = prng(11);
  const answers = [];
  let it;
  let sameDomainRun = 0;
  let maxRun = 0;
  let prevDomain = null;
  while ((it = E.nextItem(answers, { rng }))) {
    assert.ok(!answers.some((a) => a.item_id === it.id), 'repeat item');
    if (it.domain === prevDomain) sameDomainRun++; else sameDomainRun = 1;
    maxRun = Math.max(maxRun, sameDomainRun);
    prevDomain = it.domain;
    answers.push({ item_id: it.id, response: 1 + Math.floor(rng() * 5), rt_ms: 4000 });
    if (answers.length > 300) break;
  }
  assert.ok(answers.length <= 300);
  assert.ok(maxRun <= 6, `same-domain run too long: ${maxRun}`);
});

test('simulated respondents finish with every facet measured (length within cap)', () => {
  const rng = prng(2026);
  const bank = E.loadContent().bank.items;
  const facets = Object.keys(E.loadContent().bank.facets);
  let total = 0;
  const runs = 40;
  for (let r = 0; r < runs; r++) {
    const profile = {};
    for (const f of facets) profile[f] = 1 + rng() * 4;
    const answers = [];
    let it;
    while ((it = E.nextItem(answers, { rng }))) {
      const raw = Math.min(5, Math.max(1, Math.round(profile[it.facet] + (rng() - 0.5) * 2.2)));
      answers.push({ item_id: it.id, response: it.key === 1 ? raw : 6 - raw, rt_ms: 3000 });
      assert.ok(answers.length <= 300);
    }
    total += answers.length;
    const s = E.summarize(answers).facets;
    for (const f of facets) assert.ok(s[f].n >= 3, `facet ${f} measured at least 3 times`);
  }
  assert.ok(bank.length === 300);
  assert.ok(total / runs < 260, `average length too high: ${total / runs}`);
});

test('validity flags straight-lining and acquiescence', () => {
  const bank = E.loadContent().bank.items;
  const straight = bank.slice(0, 20).map((it) => ({ item_id: it.id, response: 3, rt_ms: 3000 }));
  assert.ok(E.validity(straight).flags.some((f) => f.code === 'straight_lining'));

  const yes = bank.slice(0, 40).map((it) => ({ item_id: it.id, response: 5, rt_ms: 3000 }));
  const v = E.validity(yes);
  assert.ok(v.flags.some((f) => f.code === 'acquiescence'));
  assert.strictEqual(v.level, 'unreliable');
});

test('validity flags focus loss from client events', () => {
  const answers = [{ item_id: 1, response: 2, rt_ms: 3000 }];
  const events = Array.from({ length: 6 }, () => ({ type: 'visibility_hidden' }));
  assert.ok(E.validity(answers, events).flags.some((f) => f.code === 'focus_loss'));
});

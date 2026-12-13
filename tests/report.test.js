'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../src/assessment/engine');
const { buildReport, percentileFor } = require('../src/assessment/report');

test('percentileFor returns null without norms and a sensible value with norms', () => {
  assert.strictEqual(percentileFor('N1', 3, { scales: {} }), null);
  const norms = { scales: { N: { mean: 3, sd: 0.5 } } };
  assert.strictEqual(percentileFor('N', 3, norms), 50);
  assert.ok(percentileFor('N', 4, norms) > 75);
});

test('buildReport produces domains, facets, validity and disclaimer', () => {
  const rng = (() => { let s = 5; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
  const answers = [];
  let it;
  while ((it = E.nextItem(answers, { rng }))) {
    const raw = 1 + Math.floor(rng() * 5);
    answers.push({ item_id: it.id, response: it.key === 1 ? raw : 6 - raw, rt_ms: 4000 });
  }
  const r = buildReport({ answers, events: [], patient: { name: 'تست', age: 30, gender: 'female' } });
  assert.strictEqual(r.domains.length, 5);
  assert.strictEqual(r.domains.reduce((n, d) => n + d.facets.length, 0), 30);
  assert.strictEqual(r.items_answered, answers.length);
  assert.strictEqual(r.norms_status, 'pending');
  assert.ok(r.disclaimer_fa.length > 20);
  assert.ok(['valid', 'review', 'unreliable'].includes(r.validity.level));
});

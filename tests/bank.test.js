'use strict';
const test = require('node:test');
const assert = require('node:assert');
const bank = require('../content/neo/item_bank.json');

test('item bank has 300 unique items, 10 per facet, valid keys', () => {
  assert.strictEqual(bank.items.length, 300);
  assert.strictEqual(new Set(bank.items.map((i) => i.id)).size, 300);
  const perFacet = {};
  for (const it of bank.items) {
    perFacet[it.facet] = (perFacet[it.facet] || 0) + 1;
    assert.ok([1, -1].includes(it.key), `key for item ${it.id}`);
    assert.ok(it.text_fa && it.text_fa.length > 3, `persian text for item ${it.id}`);
    assert.ok(it.text_en, `english source for item ${it.id}`);
  }
  assert.strictEqual(Object.keys(perFacet).length, 30);
  for (const [f, n] of Object.entries(perFacet)) assert.strictEqual(n, 10, f);
});

test('five domains and six facets each', () => {
  assert.deepStrictEqual(Object.keys(bank.domains).sort(), ['A', 'C', 'E', 'N', 'O']);
  for (const d of Object.keys(bank.domains)) {
    assert.strictEqual(Object.keys(bank.facets).filter((f) => f[0] === d).length, 6, d);
  }
});

test('response scale has five points', () => {
  assert.deepStrictEqual(bank.scale.map((s) => s.value), [1, 2, 3, 4, 5]);
});

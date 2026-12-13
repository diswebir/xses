'use strict';

/**
 * بارگذار بانک سوالات NEO PI-R (ساخت رکوردهای دیتابیس)
 * ---------------------------------------------------
 * منبع: سه فایل محتوا (standard, extended, validity)
 * خروجی: آرایه‌ای از رکوردهای آماده insert در جدول questions و facets/domains
 * این ماژول توسط seeder نصب/CLI و تست‌ها استفاده می‌شود.
 */

const domainsDef = require('../../content/neo-pir/domains');
const standard = require('../../content/neo-pir/standard');
const extended = require('../../content/neo-pir/extended');
const validity = require('../../content/neo-pir/validity');

function domainRows() {
  return domainsDef.map((d, di) => ({
    code: d.code,
    name_fa: d.nameFa,
    short_fa: d.shortFa,
    definition_fa: d.definitionFa,
    high_fa: d.highFa,
    low_fa: d.lowFa,
    color: d.color,
    sort_order: di,
  }));
}

function facetRows() {
  const rows = [];
  domainsDef.forEach((d, di) => {
    d.facets.forEach((f, fi) => {
      rows.push({
        code: f.code,
        domain_code: d.code,
        name_fa: f.nameFa,
        short_fa: f.shortFa,
        definition_fa: f.definitionFa,
        high_fa: f.highFa,
        low_fa: f.lowFa,
        sort_order: di * 10 + fi,
      });
    });
  });
  return rows;
}

/**
 * تبدیل ردیف‌های بانک به رکورد questions
 */
function questionRows() {
  const rows = [];
  standard.forEach((it, i) => {
    rows.push({
      external_id: it[0],
      facet_code: it[1],
      domain_code: it[1][0],
      text_fa: it[2],
      reverse: it[3] ? 1 : 0,
      weight: 1.0,
      bank_origin: 'standard',
      role: 'trait',
      validity_type: null,
      expected_value: null,
      tolerance: null,
      difficulty: 0,
      discrimination: 1,
      sort_order: i,
    });
  });
  extended.forEach((it, i) => {
    rows.push({
      external_id: it[0],
      facet_code: it[1],
      domain_code: it[1][0],
      text_fa: it[2],
      reverse: it[3] ? 1 : 0,
      weight: 1.0,
      bank_origin: 'extended',
      role: 'trait',
      validity_type: null,
      expected_value: null,
      tolerance: null,
      difficulty: 0,
      discrimination: 1,
      sort_order: 1000 + i,
    });
  });
  validity.forEach((it, i) => {
    const expected = it[6];
    rows.push({
      external_id: it[0],
      facet_code: null,
      domain_code: null,
      text_fa: it[2],
      reverse: it[3] ? 1 : 0,
      weight: 1.0,
      bank_origin: 'validity',
      role: 'validity',
      validity_type: it[5],
      expected_value: expected === undefined ? null : expected,
      tolerance: null,
      difficulty: 0,
      discrimination: 1,
      sort_order: 5000 + i,
    });
  });
  return rows;
}

module.exports = { domainsDef, standard, extended, validity, domainRows, facetRows, questionRows };

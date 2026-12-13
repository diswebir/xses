'use strict';
const { domains, facets } = require('../../data/neo_items');

/**
 * ساخت بانک آیتم‌ها.
 * هر آیتم: { id, domain, facet, key (+1|-1), text, text_en, review }
 * شناسه‌ی آیتم: "N1-03" یعنی facet N1 و ترتیب سوم در فایل منبع.
 */
function buildBank({ includeReview = false } = {}) {
  const items = [];
  for (const [facetCode, facet] of Object.entries(facets)) {
    if (facet.review && !includeReview) continue;
    facet.items.forEach(([sign, fa, en], idx) => {
      items.push({
        id: `${facetCode}-${String(idx + 1).padStart(2, '0')}`,
        domain: facet.domain,
        facet: facetCode,
        key: sign === '+' ? 1 : -1,
        text: fa,
        text_en: en,
        review: !!facet.review,
      });
    });
  }
  return items;
}

function domainFacetMeta(includeReview = false) {
  const out = {};
  for (const [code, facet] of Object.entries(facets)) {
    if (facet.review && !includeReview) continue;
    out[code] = { domain: facet.domain, fa: facet.fa, en: facet.en };
  }
  return out;
}

module.exports = { buildBank, domainFacetMeta, domains, facets };

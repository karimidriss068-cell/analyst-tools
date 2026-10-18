'use strict';
// Template definitions for memo house style.
// Each template maps named section IDs to { num, label } pairs.
// Sections with auto:true (boutique 3/5/6) are filled from the 10-K inline XBRL + text and 8-K Item 2.01 filings (lib/memo/boutique.js);
// if that data is missing they fall back to [ANALYST TO COMPLETE] prompts. Analyst commentary stays an optional prompt.

const TEMPLATES = {
  default: {
    name: 'Default',
    boutique: false,
    sections: {
      thesis:        { num: 2,  label: 'Thesis (templated from computed facts)' },
      rec_framework: { num: 3,  label: 'Recommendation Framework (Not Investment Advice)' },
      business:      { num: 4,  label: 'Business Overview' },
      financial:     { num: 5,  label: 'Financial Profile' },
      moat:          { num: 6,  label: 'Moat and Competitive Position' },
      valuation:     { num: 7,  label: 'Valuation' },
      management:    { num: 8,  label: 'Management and Governance (only where EDGAR data exists)' },
      risks:         { num: 9,  label: 'Risks (10-K Item 1A headings) and the Short Thesis' },
      catalysts:     { num: 10, label: 'Catalysts Timeline (from filings and news RSS)' },
      wntb:          { num: 11, label: 'What We Would Need to Believe (computed from the reverse DCF)' },
      gaps:          { num: 12, label: 'Open Questions and Data Gaps (auto-generated)' },
      sources:       { num: 13, label: 'Source List with Dates' },
    },
  },
  boutique: {
    name: 'Boutique (13-section)',
    boutique: true,
    sections: {
      key_takeaways:       { num: 1,  label: 'Key Takeaways' },
      company_overview:    { num: 2,  label: 'Company Overview' },
      products_tech:       { num: 3,  label: 'Products, Services & Technology', auto: true },
      market_competitive:  { num: 4,  label: 'Market & Competitive Landscape' },
      strategy_growth:     { num: 5,  label: 'Strategy & Growth Initiatives', auto: true },
      acquisition_history: { num: 6,  label: 'Key Acquisition History', auto: true },
      mgmt_governance:     { num: 7,  label: 'Management & Governance' },
      hist_financial:      { num: 8,  label: 'Historical Financial Performance' },
      operating_perf:      { num: 9,  label: 'Operating Performance & Benchmarking' },
      capital_structure:   { num: 10, label: 'Capital Structure & Liquidity' },
      investment_thesis:   { num: 11, label: 'Investment Thesis & Key Debates' },
      valuation:           { num: 12, label: 'Valuation' },
      recent_developments: { num: 13, label: 'Recent Developments' },
    },
  },
};

function resolveTemplate(key) {
  return TEMPLATES[key] || TEMPLATES.default;
}

module.exports = { TEMPLATES, resolveTemplate };

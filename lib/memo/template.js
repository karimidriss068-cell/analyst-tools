'use strict';
// Template definitions for memo house style.
// Each template maps named section IDs to { num, label } pairs.
// Sections with empty:true have no XBRL backing and render as [ANALYST TO COMPLETE] prompts.

const TEMPLATES = {
  // The director-review layout: 13 sections that answer the seven review points in order. Every section always renders;
  // a section with no data says so with a reason code (see docmodel.js notFound()).
  director: {
    name: 'Director review (13 sections)',
    boutique: false,
    director: true,
    sections: {
      opening:    { num: 1,  label: 'Opening story: what is going well, what is getting worse, the key debate' },
      business:   { num: 2,  label: 'Business overview and revenue mix' },
      drivers:    { num: 3,  label: 'Growth drivers: products, competition, pipeline, translation to profit and cash' },
      quarter:    { num: 4,  label: 'Latest quarter: reported vs adjusted, operational growth, guidance' },
      financial:  { num: 5,  label: 'Financial profile' },
      cash:       { num: 6,  label: 'Cash flow, shareholder returns and balance sheet' },
      peers:      { num: 7,  label: 'Peers and relative valuation' },
      valuation:  { num: 8,  label: 'Valuation: assumptions, outcomes and what must happen' },
      moat:       { num: 9,  label: 'Moat and competitive position' },
      management: { num: 10, label: 'Management and governance' },
      risks:      { num: 11, label: 'Risks and the short thesis' },
      catalysts:  { num: 12, label: 'Catalysts and what we would need to believe' },
      gaps:       { num: 13, label: 'Open questions, data gaps, methodology and sources' },
    },
  },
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
      products_tech:       { num: 3,  label: 'Products, Services & Technology', empty: true },
      market_competitive:  { num: 4,  label: 'Market & Competitive Landscape' },
      strategy_growth:     { num: 5,  label: 'Strategy & Growth Initiatives', empty: true },
      acquisition_history: { num: 6,  label: 'Key Acquisition History', empty: true },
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

'use strict';
// Turns a frozen memo (made with no user assumptions, so the forward DCF is empty) into the memo the page would produce after the user typed
// assumptions, using the same model functions as lib/memo/assemble.js. Tests only: the numbers typed in are test inputs, not suggestions.
const M = require('../../lib/memo/model');
const { buildDecision } = require('../../lib/memo/decision');

function withUser(memo, user) {
  const { assumptions: a, errors } = M.sanitizeAssumptions(user, M.defaultAssumptions());
  if (errors.length) throw new Error('bad test assumptions: ' + errors.join('; '));
  const t = memo.data.val.target, fin = memo.data.fin, price = t.price;
  const inputs = { financial: fin.financial, rev0: t.revenue * 1e6, fcf0: fin.ltm && fin.ltm.fcf ? fin.ltm.fcf.v : null, debt: (t.debt || 0) * 1e6, pref: (t.pref || 0) * 1e6, mi: (t.mi || 0) * 1e6, cash: (t.cash || 0) * 1e6, shares: t.shares_m * 1e6 };
  const vm = M.valuate({ inputs, assumptions: a, price });
  const y0 = fin.years[0];
  const vc = M.valuationCall(vm, price, a);
  const hist = (fin.years || []).map(y => ({ fy: y.fy, revenue: y.revenue ? y.revenue.v : null }));
  return {
    ...memo,
    model: { ...vm, assumptions: a, defaults: M.defaultAssumptions(), inputs },
    decision: buildDecision({ fin, moat: memo.data.moat, assumptions: a, capm: memo.data.val.capm }),
    projection: M.projection3({ rev0: inputs.rev0, fcf0: inputs.fcf0, assumptions: a }),
    cases: M.projectionCases({ vm, assumptions: a, cash: { dividends: y0 && y0.dividends ? y0.dividends.v : null, buybacks: y0 && y0.buybacks ? y0.buybacks.v : null } }),
    outcome_table: M.outcomeTable(vm, price, a),
    business_translation: M.businessTranslation(vm, price, a, { revenue_history: hist, rev_cagr: fin.growth && fin.growth.revenueCagr, rev_cagr_years: fin.growth && fin.growth.revenueCagrYears }),
    reverse_summary: M.reverseSummary(vm, price, a),
    reverse_grid: vm.reverseGrid || null,
    call: vc.call, call_withheld: vc.withheld, outcomes: vc.outcomes,
  };
}
const FULL = { scenarios: { bear: { growth: 0.02, wacc: 0.095, tg: 0.015, prob: 0.25 }, base: { growth: 0.05, wacc: 0.085, tg: 0.02, prob: 0.5 }, bull: { growth: 0.08, wacc: 0.075, tg: 0.025, prob: 0.25 } }, callThreshold: 0.15 };
const BASE_ONLY = { scenarios: { base: { growth: 0.05, wacc: 0.085, tg: 0.02 } } };
module.exports = { withUser, FULL, BASE_ONLY };

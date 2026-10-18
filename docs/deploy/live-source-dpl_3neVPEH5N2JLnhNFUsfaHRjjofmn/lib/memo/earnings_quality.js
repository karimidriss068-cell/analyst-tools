'use strict';
// Earnings-quality flags: accruals ratio (Sloan), cash conversion, DSO, DIO, DPO, SBC% revenue.
// All values sourced from XBRL; missing inputs return NOT_FOUND with a reason; no estimates.
const F = require('./fmt');

function mkNum(section, key, label, value, unit, display, src, status, method, detail) {
  return { section, key, label, value: F.isNum(value) ? value : null, unit, display, src: src || null, status, method: method || null, detail: detail || null };
}

function srcOf(c, ctx) {
  if (!c) return null;
  return { kind: 'sec', accn: c.accn, form: c.form, filed: c.filed, asOf: c.end || c.periodEnd, url: c.accn && ctx ? ctx.link(c.accn) : null };
}

const ALL = [['eq.accruals', 'Accruals ratio (Sloan)', 'ratio', 'accruals'], ['eq.cash_conv', 'Cash conversion (OCF / NI)', 'x', 'cash_conv'], ['eq.dso', 'Days sales outstanding (DSO)', 'days', 'dso'], ['eq.dio', 'Days inventory outstanding (DIO)', 'days', 'dio'], ['eq.dpo', 'Days payable outstanding (DPO)', 'days', 'dpo'], ['eq.sbc_rev', 'SBC as % of revenue', 'pct', 'sbc_rev']];
// two flow cells cover the same period (same end and same LTM/FY basis)
const samePeriod = (a, b) => !!(a && b && (a.periodEnd || a.end) === (b.periodEnd || b.end) && !!a.ltm === !!b.ltm);

function computeEarningsQuality(fin, ctx) {
  const nums = [];
  const out = {};
  // Audit 2026-10-06: for banks/insurers the cash-flow statement is dominated by lending/deposit/trading flows (JPM showed OCF/NI of -2.5x,
  // flagged as an earnings-quality concern) and revenue/COGS/AR are not defined, so these ratios are not meaningful.
  if (fin.financial) {
    const why = `Not meaningful for a bank/insurer/financial company (SEC industry code ${fin.sic || 'n/a'}): operating cash flow is dominated by lending, deposit and trading flows, and revenue/COGS/receivables are not comparable.`;
    for (const [key, label, unit, k] of ALL) { out[k] = null; nums.push(mkNum('EarningsQuality', key, label, null, unit, 'n/m', null, 'NOT_FOUND', null, why)); }
    return { out, nums, skipped: why };
  }
  const L = fin.ltm;
  const y0 = fin.years[0] || null;
  const y1 = fin.years[1] || null;

  // ---- 1. Accruals ratio (Sloan) = (NI - OCF) / avg(Total Assets), all on the SAME fiscal year:
  // FY net income and FY operating cash flow over the average of the FY-end and prior-FY-end total assets.
  // (Audit 2026-10-06: the earlier version mixed LTM flows with fiscal-year-end assets.)
  const niF = y0 && y0.netIncome, ocfF = y0 && y0.ocf;
  const a0 = y0 && y0.bal && y0.bal.assets;
  const a1 = y1 && y1.bal && y1.bal.assets;
  if (niF && ocfF && a0 && a1) {
    const avgAssets = (a0.v + a1.v) / 2;
    const ratio = (niF.v - ocfF.v) / avgAssets;
    const flag = Math.abs(ratio) > 0.10;
    const disp = (ratio >= 0 ? '+' : '') + (ratio * 100).toFixed(1) + '%';
    const method = `Sloan accruals = (NI FY${y0.fy} ${F.usdm(niF.v / 1e6)} - OCF FY${y0.fy} ${F.usdm(ocfF.v / 1e6)}) / avg assets ((${F.usdm(a0.v / 1e6)} + ${F.usdm(a1.v / 1e6)}) / 2 = ${F.usdm(avgAssets / 1e6)}); flag |ratio| > 10%`;
    out.accruals = { v: ratio, flag, basis: `FY${y0.fy}` };
    nums.push(mkNum('EarningsQuality', 'eq.accruals', 'Accruals ratio (Sloan)', ratio, 'ratio', disp, srcOf(niF, ctx), flag ? 'UNVERIFIED' : 'SOURCED', method, flag ? (ratio > 0 ? 'High accruals: earnings may be outpacing cash generation' : 'Large negative accruals: operating cash flow far exceeds net income (often non-cash charges such as impairments or write-downs); review the cash-flow reconciliation') : null));
  } else {
    const why = !niF ? 'Fiscal-year net income not available' : !ocfF ? 'Fiscal-year operating cash flow not available' : 'Total assets for two consecutive fiscal year-ends not available';
    out.accruals = null;
    nums.push(mkNum('EarningsQuality', 'eq.accruals', 'Accruals ratio (Sloan)', null, 'ratio', 'not found', null, 'NOT_FOUND', null, why));
  }

  // ---- 2. Cash conversion = OCF / NI on the same period (LTM when both LTM periods match, else the latest fiscal year)
  let ni = L && L.netIncome, ocf = L && L.ocf, ccBasis = 'LTM';
  if (!samePeriod(ni, ocf)) { ni = niF; ocf = ocfF; ccBasis = y0 ? `FY${y0.fy}` : 'FY'; if (!samePeriod(ni, ocf)) { ni = ocf = null; } }
  if (ni && ocf && ni.v !== 0) {
    const ccr = ocf.v / ni.v;
    const flag = ccr < 0.80 && ni.v > 0; // only meaningful when NI is positive
    const disp = F.n2(ccr) + 'x';
    const method = `Cash conversion = OCF ${ccBasis} ${F.usdm(ocf.v / 1e6)} / NI ${ccBasis} ${F.usdm(ni.v / 1e6)}; flag < 0.80x when NI > 0`;
    out.cash_conv = { v: ccr, flag, basis: ccBasis };
    nums.push(mkNum('EarningsQuality', 'eq.cash_conv', 'Cash conversion (OCF / NI)', ccr, 'x', disp, srcOf(ocf, ctx), flag ? 'UNVERIFIED' : 'SOURCED', method, flag ? 'OCF below 80% of net income: earnings quality concern' : null));
  } else {
    const why = !(L && L.netIncome) && !niF ? 'Net income not available' : !(L && L.ocf) && !ocfF ? 'Operating cash flow not available' : !ni || !ocf ? 'Net income and operating cash flow are not available for the same period' : 'Net income is zero; ratio undefined';
    out.cash_conv = null;
    nums.push(mkNum('EarningsQuality', 'eq.cash_conv', 'Cash conversion (OCF / NI)', null, 'x', 'not found', null, 'NOT_FOUND', null, why));
  }

  // ---- 3. DSO = Receivables / (Revenue / 365)
  const recv = y0 && y0.bal && y0.bal.receivables;
  const rev0 = y0 && y0.revenue;
  if (recv && rev0 && rev0.v > 0) {
    const dso = recv.v / (rev0.v / 365);
    const disp = Math.round(dso) + ' days';
    const method = `DSO = AR ${F.usdm(recv.v / 1e6)} / (Revenue ${F.usdm(rev0.v / 1e6)} / 365); most recent fiscal year (FY${y0.fy})`;
    out.dso = { v: dso };
    nums.push(mkNum('EarningsQuality', 'eq.dso', 'Days sales outstanding (DSO)', dso, 'days', disp, srcOf(recv, ctx), 'SOURCED', method, null));
  } else {
    const why = !recv ? 'Accounts receivable not tagged in XBRL' : !rev0 ? 'Revenue not available' : 'Revenue is zero; DSO undefined';
    out.dso = null;
    nums.push(mkNum('EarningsQuality', 'eq.dso', 'Days sales outstanding (DSO)', null, 'days', 'not found', null, 'NOT_FOUND', null, why));
  }

  // ---- 4. DIO = Inventory / (COGS / 365)
  const inv = y0 && y0.bal && y0.bal.inventory;
  const cogs0 = y0 && y0.cogs;
  if (inv && cogs0 && cogs0.v > 0) {
    const dio = inv.v / (cogs0.v / 365);
    const disp = Math.round(dio) + ' days';
    const method = `DIO = Inventory ${F.usdm(inv.v / 1e6)} / (COGS ${F.usdm(cogs0.v / 1e6)} / 365); most recent fiscal year (FY${y0.fy})`;
    out.dio = { v: dio };
    nums.push(mkNum('EarningsQuality', 'eq.dio', 'Days inventory outstanding (DIO)', dio, 'days', disp, srcOf(inv, ctx), 'SOURCED', method, null));
  } else {
    const why = !inv ? 'Inventory not tagged in XBRL' : !cogs0 ? 'COGS not tagged in XBRL' : 'COGS is zero; DIO undefined';
    out.dio = null;
    nums.push(mkNum('EarningsQuality', 'eq.dio', 'Days inventory outstanding (DIO)', null, 'days', 'not found', null, 'NOT_FOUND', null, why));
  }

  // ---- 5. DPO = Payables / (COGS / 365)
  const pay = y0 && y0.bal && y0.bal.payables;
  if (pay && cogs0 && cogs0.v > 0) {
    const dpo = pay.v / (cogs0.v / 365);
    const disp = Math.round(dpo) + ' days';
    const method = `DPO = AP ${F.usdm(pay.v / 1e6)} / (COGS ${F.usdm(cogs0.v / 1e6)} / 365); most recent fiscal year (FY${y0.fy})`;
    out.dpo = { v: dpo };
    nums.push(mkNum('EarningsQuality', 'eq.dpo', 'Days payable outstanding (DPO)', dpo, 'days', disp, srcOf(pay, ctx), 'SOURCED', method, null));
  } else {
    const why = !pay ? 'Accounts payable not tagged in XBRL' : !cogs0 ? 'COGS not tagged in XBRL' : 'COGS is zero; DPO undefined';
    out.dpo = null;
    nums.push(mkNum('EarningsQuality', 'eq.dpo', 'Days payable outstanding (DPO)', null, 'days', 'not found', null, 'NOT_FOUND', null, why));
  }

  // ---- 6. SBC % revenue (same period: LTM when both LTM periods match, else the latest fiscal year)
  let sbc = L && L.sbc, revL = L && L.revenue, sbBasis = 'LTM';
  if (!samePeriod(sbc, revL)) { sbc = y0 && y0.sbc; revL = y0 && y0.revenue; sbBasis = y0 ? `FY${y0.fy}` : 'FY'; if (!samePeriod(sbc, revL)) { sbc = revL = null; } }
  if (sbc && revL && revL.v > 0) {
    const ratio = sbc.v / revL.v;
    const flag = ratio > 0.05;
    const disp = F.pct(ratio);
    const method = `SBC % revenue = SBC ${sbBasis} ${F.usdm(sbc.v / 1e6)} / Revenue ${sbBasis} ${F.usdm(revL.v / 1e6)}; flag > 5%`;
    out.sbc_rev = { v: ratio, flag, basis: sbBasis };
    nums.push(mkNum('EarningsQuality', 'eq.sbc_rev', 'SBC as % of revenue', ratio, 'pct', disp, srcOf(sbc, ctx), flag ? 'UNVERIFIED' : 'SOURCED', method, flag ? 'Material SBC dilution (>5% of revenue)' : null));
  } else {
    const why = !(L && L.sbc) && !(y0 && y0.sbc) ? 'SBC not tagged in XBRL' : !(L && L.revenue) && !(y0 && y0.revenue) ? 'Revenue not available' : !sbc || !revL ? 'SBC and revenue are not available for the same period' : 'Revenue is zero';
    out.sbc_rev = null;
    nums.push(mkNum('EarningsQuality', 'eq.sbc_rev', 'SBC as % of revenue', null, 'pct', 'not found', null, 'NOT_FOUND', null, why));
  }

  return { out, nums };
}

module.exports = { computeEarningsQuality };

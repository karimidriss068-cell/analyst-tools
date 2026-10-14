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

function computeEarningsQuality(fin, ctx) {
  const nums = [];
  const out = {};
  const L = fin.ltm;
  const y0 = fin.years[0] || null;
  const y1 = fin.years[1] || null;

  // ---- 1. Accruals ratio (Sloan) = (NI − OCF) / avg(Total Assets)
  const ni = L && L.netIncome;
  const ocf = L && L.ocf;
  const a0 = y0 && y0.bal && y0.bal.assets;
  const a1 = y1 && y1.bal && y1.bal.assets;
  if (ni && ocf && a0 && a1) {
    const avgAssets = (a0.v + a1.v) / 2;
    const ratio = (ni.v - ocf.v) / avgAssets;
    const flag = Math.abs(ratio) > 0.10;
    const disp = (ratio >= 0 ? '+' : '') + (ratio * 100).toFixed(1) + '%';
    const method = `Sloan accruals = (NI LTM ${F.usdm(ni.v / 1e6)} − OCF LTM ${F.usdm(ocf.v / 1e6)}) / avg assets ((${F.usdm(a0.v / 1e6)} + ${F.usdm(a1.v / 1e6)}) / 2 = ${F.usdm(avgAssets / 1e6)}); flag |ratio| > 10%`;
    out.accruals = { v: ratio, flag };
    nums.push(mkNum('EarningsQuality', 'eq.accruals', 'Accruals ratio (Sloan)', ratio, 'ratio', disp, srcOf(ni, ctx), flag ? 'UNVERIFIED' : 'SOURCED', method, flag ? 'High accruals: earnings may be outpacing cash generation' : null));
  } else {
    const why = !ni ? 'Net income LTM not available' : !ocf ? 'Operating cash flow LTM not available' : 'Total assets for two consecutive years not available';
    out.accruals = null;
    nums.push(mkNum('EarningsQuality', 'eq.accruals', 'Accruals ratio (Sloan)', null, 'ratio', 'not found', null, 'NOT_FOUND', null, why));
  }

  // ---- 2. Cash conversion = OCF LTM / NI LTM
  if (ni && ocf && ni.v !== 0) {
    const ccr = ocf.v / ni.v;
    const flag = ccr < 0.80 && ni.v > 0; // only meaningful when NI is positive
    const disp = F.n2(ccr) + 'x';
    const method = `Cash conversion = OCF LTM ${F.usdm(ocf.v / 1e6)} / NI LTM ${F.usdm(ni.v / 1e6)}; flag < 0.80x when NI > 0`;
    out.cash_conv = { v: ccr, flag };
    nums.push(mkNum('EarningsQuality', 'eq.cash_conv', 'Cash conversion (OCF / NI)', ccr, 'x', disp, srcOf(ocf, ctx), flag ? 'UNVERIFIED' : 'SOURCED', method, flag ? 'OCF below 80% of net income: earnings quality concern' : null));
  } else {
    const why = !ni ? 'Net income LTM not available' : !ocf ? 'OCF LTM not available' : 'Net income is zero; ratio undefined';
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

  // ---- 6. SBC % revenue
  const sbc = L && L.sbc;
  const revL = L && L.revenue;
  if (sbc && revL && revL.v > 0) {
    const ratio = sbc.v / revL.v;
    const flag = ratio > 0.05;
    const disp = F.pct(ratio);
    const method = `SBC % revenue = SBC LTM ${F.usdm(sbc.v / 1e6)} / Revenue LTM ${F.usdm(revL.v / 1e6)}; flag > 5%`;
    out.sbc_rev = { v: ratio, flag };
    nums.push(mkNum('EarningsQuality', 'eq.sbc_rev', 'SBC as % of revenue', ratio, 'pct', disp, srcOf(sbc, ctx), flag ? 'UNVERIFIED' : 'SOURCED', method, flag ? 'Material SBC dilution (>5% of revenue)' : null));
  } else {
    const why = !sbc ? 'SBC not tagged in XBRL' : !revL ? 'Revenue LTM not available' : 'Revenue is zero';
    out.sbc_rev = null;
    nums.push(mkNum('EarningsQuality', 'eq.sbc_rev', 'SBC as % of revenue', null, 'pct', 'not found', null, 'NOT_FOUND', null, why));
  }

  return { out, nums };
}

module.exports = { computeEarningsQuality };

'use strict';
const isNum = x => typeof x === 'number' && isFinite(x);
const n0 = x => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 });
const n1 = x => Number(x).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const n2 = x => Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NA = 'n/a';
// USD millions -> display
const usdm = x => (!isNum(x) ? NA : Math.abs(x) >= 1e6 ? (x < 0 ? '-' : '') + '$' + n2(Math.abs(x) / 1e6) + 'T' : Math.abs(x) >= 1e4 ? (x < 0 ? '-$' : '$') + n1(Math.abs(x) / 1e3) + 'B' : (x < 0 ? '-$' : '$') + n0(Math.abs(x)) + 'M');
const m0 = x => (!isNum(x) ? NA : (x < 0 ? '(' + n0(Math.abs(x)) + ')' : n0(x)));
const px = x => (!isNum(x) ? NA : '$' + n2(x));
const pct = (x, d = 1) => (!isNum(x) ? NA : (x * 100).toFixed(d) + '%');
const pctS = (x, d = 1) => (!isNum(x) ? NA : (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%');
const mult = (x, d = 1) => (!isNum(x) ? NA : x.toFixed(d) + 'x');
const mm = usd => (isNum(usd) ? usd / 1e6 : null); // USD -> USD millions
const r2 = x => (isNum(x) ? Math.round(x * 100) / 100 : null);
const r1 = x => (isNum(x) ? Math.round(x * 10) / 10 : null);
module.exports = { isNum, n0, n1, n2, NA, usdm, m0, px, pct, pctS, mult, mm, r2, r1 };

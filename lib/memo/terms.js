'use strict';
// One set of defined terms for every table that shows where cash went (the shareholder yield table and the capital allocation scorecard) and for the
// summary lines that quote them. Same words, same sign, same formula everywhere.
const TERMS = {
  dividends: 'Dividends paid',
  net_repurchases: 'Net share repurchases',
  debt_change: 'Change in total debt (borrowing is negative)',
  acquisitions: 'Acquisitions, net of cash acquired',
  fcf: 'Free cash flow',
};
const DEFS = {
  fcf: 'Free cash flow = operating cash flow - capital expenditure.',
  net_repurchases: 'Net share repurchases = repurchases - cash received from issuing shares where the issuer tags it; otherwise gross repurchases, and the row says so.',
  debt_change: 'Change in total debt (borrowing is negative) = total debt at the prior fiscal year-end - total debt at this year-end; total debt = short-term borrowings + current and long-term debt, excluding operating leases.',
};
module.exports = { TERMS, DEFS };

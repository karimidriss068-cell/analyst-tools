'use strict';
// STUBS ONLY. Nothing here talks to FactSet, S&P Capital IQ or Bloomberg. These objects exist so a firm with a licence
// has an obvious place to add an adapter. They are NOT implemented and NOT tested. Do not rely on them.
// No credentials are stored in this repo; a real adapter would read them from environment variables (names below are suggestions).
function stub(id, name, envVars, docs) {
  const fail = method => async () => { const { NotImplementedError } = require('./index'); throw new NotImplementedError(id, method); };
  return {
    id, name, status: 'stub',
    config: { env: envVars, docs, note: 'NOT IMPLEMENTED. NOT TESTED. Requires a paid licence that this project does not have.' },
    resolveEntity: fail('resolveEntity'), getFilingIndex: fail('getFilingIndex'), getFacts: fail('getFacts'),
    getFinancialSnapshot: fail('getFinancialSnapshot'), getPrice: fail('getPrice'),
    getDocumentHtml: fail('getDocumentHtml'), fetchText: fail('fetchText'), getInsiderTransactions: fail('getInsiderTransactions'),
  };
}
module.exports = [
  stub('factset', 'FactSet (stub)', ['FACTSET_USERNAME_SERIAL', 'FACTSET_API_KEY'], 'https://developer.factset.com/'),
  stub('capiq', 'S&P Capital IQ (stub)', ['CAPIQ_USERNAME', 'CAPIQ_PASSWORD'], 'https://www.marketplace.spglobal.com/'),
  stub('bloomberg', 'Bloomberg (stub)', ['BLOOMBERG_HOST', 'BLOOMBERG_PORT'], 'https://developer.bloomberg.com/'),
];

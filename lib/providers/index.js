'use strict';
/**
 * Data-provider interface for the memo pipeline.
 *
 * A provider turns a ticker into the NORMALISED structures the memo pipeline consumes. Only the "edgar" provider
 * is implemented and tested. "factset", "capiq" and "bloomberg" are STUBS: they document where a licensed adapter
 * plugs in and the contract it must satisfy. They are NOT implemented, NOT tested, and throw NotImplementedError.
 *
 * Contract (all async). See lib/providers/README.md for the shapes:
 *   resolveEntity(ticker)                  -> { cik, ticker, name }
 *   getFilingIndex(entity)                 -> submissions-like object { name, sic, sicDescription, fiscalYearEnd, exchanges, filings:{recent:{...}} }
 *   getFinancialSnapshot(entity, sub)      -> output of lib/memo/fin.js buildFin() (annual[], ltm, balance, shares, notes)
 *   getPrice(ticker, range)                -> { price, asOf, currency, source, history:[{d,c,a}] }
 *   getDocumentHtml(url)                   -> raw filing document text/HTML (EDGAR only; licensed vendors may return null)
 *   fetchText(url)                         -> raw text/XML (optional; used to parse Form 4 XML; omit if your provider has no URL transport)
 *   getInsiderTransactions(entity, sub, n) -> { filings_total, parsed:[...] }  (optional)
 * Every returned number must keep provenance { accn | url, form, filed, asOf } or be null with a reason.
 */
class NotImplementedError extends Error {
  constructor(provider, method) {
    super(`Provider "${provider}" is a documented STUB and is not implemented or tested (${method}). Use DATA_PROVIDER=edgar.`);
    this.code = 'provider_not_implemented'; this.status = 501;
  }
}

const REGISTRY = {};
function register(p) { REGISTRY[p.id] = p; }
register(require('./edgar'));
for (const p of require('./licensed-stubs')) register(p);

function listProviders() { return Object.values(REGISTRY).map(p => ({ id: p.id, name: p.name, status: p.status, implemented: p.status === 'working', config: p.config || null })); }

function getProvider(id) {
  const want = (id || process.env.DATA_PROVIDER || 'edgar').toLowerCase();
  const p = REGISTRY[want];
  if (!p) throw new Error(`Unknown data provider "${want}". Known: ${Object.keys(REGISTRY).join(', ')}`);
  return p;
}
module.exports = { getProvider, listProviders, NotImplementedError };

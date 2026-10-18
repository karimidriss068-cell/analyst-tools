'use strict';
// Recent news from Google News RSS (free public feed, headline + link + source + date only; no article scraping)
// and recent SEC filings from EDGAR submissions. Both are fail-soft: failures return an empty list with a reason.
const { clip } = require('./text');
const cache = new Map();

const unesc = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(amp|lt|gt|quot|apos|#39);/g, (m, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" }[k]));
const tag = (x, n) => { const m = x.match(new RegExp('<' + n + '[^>]*>([\\s\\S]*?)</' + n + '>', 'i')); return m ? unesc(m[1]).trim() : ''; };

const LOW_SIGNAL = /\b(shares?|stakes?|positions?|holdings?)\b.{0,40}\b(purchased|sold|acquired|bought|boosted|lifted|trimmed|cut|raised|lowered|reduced|increased|decreased|has|by)\b|\$[A-Z]{1,5}\b.{0,30}\b(shares|stock)\b.{0,25}\b(acquired|sold|bought|purchased)\b|institutional|\b13f\b/i;

async function googleNews(query, limit = 6) {
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 20 * 60e3) return hit.v;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  let v;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AnalystTools/0.1; educational test app)' }, signal: AbortSignal.timeout(require('./timeouts').T.newsMs()) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const xml = await r.text();
    const items = xml.split(/<item>/i).slice(1).map(x => {
      const title0 = tag(x, 'title'), src = tag(x, 'source');
      let title = title0;
      if (src && title.endsWith(' - ' + src)) title = title.slice(0, -(src.length + 3));
      const d = tag(x, 'pubDate') ? new Date(tag(x, 'pubDate')) : null;
      return { title: clip(title, 160), source: src || null, published: d && !isNaN(d) ? d.toISOString().slice(0, 10) : null, url: tag(x, 'link') };
    }).filter(i => i.title && i.url);
    const good = items.filter(i => !LOW_SIGNAL.test(i.title));
    const pick = good.length >= 3 ? good : items; // drop automated 'shares purchased/sold by <fund>' blurbs when enough other headlines exist
    pick.sort((a, b) => (b.published || '').localeCompare(a.published || ''));
    v = { ok: true, items: pick.slice(0, limit), filtered_low_signal: pick === good && good.length < items.length, source: 'Google News RSS (headlines only; links go to the publishers; relevance-ranked search, not curated; automated fund-holding blurbs are filtered out when other headlines exist)' };
  } catch (e) {
    v = { ok: false, items: [], reason: 'Google News RSS unavailable: ' + e.message, source: 'Google News RSS' };
  }
  if (v.ok) cache.set(key, { t: Date.now(), v });
  return v;
}

module.exports = { googleNews };

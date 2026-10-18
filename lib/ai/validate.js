'use strict';
// Validator for AI sentences. A sentence survives only if every number in it equals a value the code already computed (the memo's number
// register, compared in the same unit class), it contains no spelled-out numbers, no rating or advice language, no URL and no source tag.
// Survivors are tagged [E] when they restate a model output or assumption, otherwise [O]; never [F].

const WORD_NUM = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|percent|doubled|tripled|halved)\b/i;
const ADVICE = /\b(buy|sell|hold|overweight|underweight|outperform|underperform|undervalued|overvalued|price target|recommend(?:s|ed|ation)?|should invest|strong buy)\b/i;
const ESTIMATE_WORDS = /\b(implies?|implied|would|could|assum(?:es|ed|ing|ption)|if |scenario|projected|projects?|forecast|expects?|expected|placeholder|model)\b/i;

// -> [{ raw, cls: 'money'|'pct'|'mult'|'pp'|'plain', value, dec, index }]; money in USD millions, pct in percent points
function extract(text) {
  const out = [], taken = [];
  const free = (i, l) => !taken.some(([a, b]) => i < b && i + l > a);
  const take = (m, cls, value, dec) => { if (!free(m.index, m[0].length)) return; taken.push([m.index, m.index + m[0].length]); out.push({ raw: m[0].trim(), cls, value, dec, index: m.index }); };
  const decOf = s => (String(s).split('.')[1] || '').length;
  let m;
  const money = /(-?)\$\s?([\d,]+(?:\.\d+)?)\s*(T|B|M|K|bn|mm)?\b/gi;
  while ((m = money.exec(text))) {
    const n = parseFloat(m[2].replace(/,/g, '')), u = (m[3] || '').toLowerCase();
    const mult = u === 't' ? 1e6 : u === 'b' || u === 'bn' ? 1e3 : u === 'k' ? 1e-3 : 1; // plain $ amounts are taken as USD millions unless they have no suffix and a decimal (per-share): kept as-is
    out.push(null); out.pop();
    take(m, u ? 'money' : 'plain$', (m[1] ? -1 : 1) * n * mult, decOf(m[2]));
  }
  const pct = /([+-]?\d+(?:\.\d+)?)\s*%/g;
  while ((m = pct.exec(text))) take(m, 'pct', parseFloat(m[1]), decOf(m[1]));
  const pp = /([+-]?\d+(?:\.\d+)?)\s*pp\b/gi;
  while ((m = pp.exec(text))) take(m, 'pp', parseFloat(m[1]), decOf(m[1]));
  const mult = /([+-]?\d+(?:\.\d+)?)\s*x\b/gi;
  while ((m = mult.exec(text))) take(m, 'mult', parseFloat(m[1]), decOf(m[1]));
  const years = /\b(19|20)\d{2}\b/g; // years and FY labels are not data
  while ((m = years.exec(text))) if (free(m.index, m[0].length)) taken.push([m.index, m.index + m[0].length]);
  const fy = /\b(?:FY|Q|H)\s?\d{1,4}\b/gi;
  while ((m = fy.exec(text))) if (free(m.index, m[0].length)) taken.push([m.index, m.index + m[0].length]);
  const plain = /(?<![\w.])(-?\d[\d,]*(?:\.\d+)?)(?![\w%])/g;
  while ((m = plain.exec(text))) take(m, 'plain', parseFloat(m[1].replace(/,/g, '')), decOf(m[1]));
  return out.filter(Boolean).sort((a, b) => a.index - b.index);
}

// Allowed values from the register: each computed number, in every unit class it can be quoted in.
function allowedFrom(numbers) {
  const al = [];
  const add = (cls, value, n) => { if (Number.isFinite(value)) al.push({ cls, value, label: n.label, status: n.status, key: n.key }); };
  for (const n of numbers || []) {
    if (n.status === 'NOT_FOUND') continue;
    const v = n.value;
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (n.unit === 'USD m') { add('money', v, n); add('plain', v, n); add('plain$', v, n); }
      else if (n.unit === 'ratio' || n.unit === '%' || n.unit === 'pct') { add('pct', v * 100, n); add('pp', v * 100, n); add('plain', v * 100, n); } // stored as fractions, shown as percent
      else if (n.unit === 'x') { add('mult', v, n); add('plain', v, n); }
      else if (n.unit === 'USD/share' || n.unit === 'USD') { add('plain$', v, n); add('plain', v, n); }
      else add('plain', v, n);
    }
    // numbers inside the display string the code itself produced ("$94.2B", "26.8%", "19.0x", "+3.4pp")
    const d = String(n.display || '');
    for (const e of extract(d)) add(e.cls === 'plain$' ? 'plain$' : e.cls, e.value, n);
  }
  return al;
}
// a value matches when it is within rounding of what was displayed, or within 0.5% relative
const close = (a, b, dec) => Math.abs(a - b) <= Math.max(Math.abs(b) * 0.005, 0.5 * Math.pow(10, -dec) + 1e-9);

function matchNumber(e, allowed) {
  const classes = e.cls === 'plain$' ? ['plain$', 'plain'] : e.cls === 'money' ? ['money'] : e.cls === 'plain' ? ['plain', 'money', 'pct', 'mult'] : [e.cls];
  const hit = allowed.find(a => classes.includes(a.cls) && (close(e.value, a.value, e.dec) || (a.cls === 'money' && Math.abs(e.value) < 1e3 && close(e.value * 1, a.value, e.dec))));
  return hit || null;
}

function splitSentences(s) { return String(s).split(/(?<=[.!?])\s+(?=[A-Z$(])/).map(x => x.trim()).filter(Boolean); }

// validateSentence(text, allowed) -> { ok, reason?, tag?, matched? }
function validateSentence(text, allowed) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return { ok: false, reason: 'empty' };
  if (s.length > 420) return { ok: false, reason: 'too long' };
  if (/https?:\/\//i.test(s)) return { ok: false, reason: 'contains a URL' };
  if (/\[(F|E|O|S\d+)[^\]]*\]/.test(s)) return { ok: false, reason: 'contains a source or basis tag; tags are assigned by the code' };
  if (ADVICE.test(s)) return { ok: false, reason: 'contains a rating or advice word' };
  if (WORD_NUM.test(s)) return { ok: false, reason: 'contains a spelled-out number or quantity word that cannot be matched to a computed value' };
  const nums = extract(s);
  const matched = [];
  for (const e of nums) {
    const hit = matchNumber(e, allowed);
    if (!hit) return { ok: false, reason: `number "${e.raw}" does not match any computed value` };
    matched.push({ raw: e.raw, label: hit.label, status: hit.status, key: hit.key });
  }
  const est = matched.some(m => m.status === 'MODEL' || m.status === 'ASSUMPTION') || ESTIMATE_WORDS.test(s);
  return { ok: true, tag: est ? 'E' : 'O', matched };
}

module.exports = { extract, allowedFrom, matchNumber, validateSentence, splitSentences };

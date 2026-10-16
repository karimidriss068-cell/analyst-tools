'use strict';
// Home-made, Loughran-McDonald-STYLE word lists (written for this project; NOT the official LM dictionary).
// Entries ending in * match any suffix (stem match). Counts are always returned so the score is auditable.
const L = {
  positive: 'able accelerat* accomplish* achiev* advantage* attractive beneficial benefit* best better boost* breakthrough confident confidence constructive delight* differentiat* efficien* encourag* enhanc* exceed* excellent exceptional exciting favorabl* gain* good great grew grow* healthy highest improv* innovat* leadership momentum opportunit* optimis* outperform* outstanding pleased positiv* profitab* progress* rebound* record resilien* robust solid strength* strong* succeed* success* superior surpass* tailwind* thrilled upside win wins winning accretive expand* expansion'.split(' '),
  negative: 'adverse* bankrupt* burden challeng* closure concern* crisis curtail* decline* declining decreas* deficien* deficit delay* deteriorat* difficult* diminish* disappoint* disrupt* dispute* downturn downside drop* eroded erosion erod* fail* fell fall falling harm* headwind* hurt impair* inflationary layoff* loss* losses miss missed negativ* penalt* pressure* problem* restructur* shortfall shrink* shrank slow* slump soft* softer softness stagnat* strain* struggl* suffer* tough trouble* unable unfavorabl* unprofitable underperform* warning* weak* worse worsen* writedown* write-down* write-off*'.split(' '),
  uncertainty: 'approximate* assum* believe* could depend* doubt* estimat* exposure fluctuat* hidden indefinite likelihood may maybe might nearly perhaps possib* potential predict* preliminary probabl* risk* roughly seems speculat* sudden suggest* tentative uncertain* unclear unpredictab* unknown unsettled vague vari* volatil* visibility'.split(' '),
  litigious: 'alleg* arbitrat* attorney* court* defendant* injunction* investigation* lawsuit* legal* litigation plaintiff* settlement* subpoena* sue sued'.split(' '),
  constraining: 'covenant* constrain* must obligat* prohibit* restrict* compel* limit* require*'.split(' '),
};
const NEGATORS = new Set(['not', 'no', 'never', 'neither', 'nor', 'without', 'hardly', "n't", "isn't", "wasn't", "don't", "doesn't", "didn't", "can't", "won't", "cannot", "aren't"]);

function compile(list) {
  const exact = new Set(), stems = [];
  for (const w of list) (w.endsWith('*') ? stems.push(w.slice(0, -1)) : exact.add(w));
  return t => exact.has(t) || stems.some(s => t.startsWith(s));
}
const M = Object.fromEntries(Object.entries(L).map(([k, v]) => [k, compile(v)]));

// Count categories over an array of tokens. Positive words preceded within 3 tokens by a negator are
// reported as negated_positive and counted toward the negative total in the net-tone score.
function scoreTokens(tokens) {
  const c = { positive: 0, negative: 0, uncertainty: 0, litigious: 0, constraining: 0, negated_positive: 0 };
  const words = { positive: {}, negative: {}, uncertainty: {}, litigious: {}, constraining: {} };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    for (const k of Object.keys(M)) {
      if (!M[k](t)) continue;
      if (k === 'positive') {
        const neg = tokens.slice(Math.max(0, i - 3), i).some(x => NEGATORS.has(x));
        if (neg) { c.negated_positive++; words.negative['not ' + t] = (words.negative['not ' + t] || 0) + 1; continue; }
      }
      c[k]++; words[k][t] = (words[k][t] || 0) + 1;
    }
  }
  const neg = c.negative + c.negated_positive;
  const n = tokens.length || 1;
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([w, k]) => ({ word: w, count: k }));
  return {
    total_words: tokens.length,
    counts: c,
    per_1000_words: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, Math.round(v / n * 10000) / 10])),
    net_tone: c.positive + neg ? Math.round((c.positive - neg) / (c.positive + neg) * 1000) / 1000 : null,
    top_words: Object.fromEntries(Object.keys(words).map(k => [k, top(words[k])])),
  };
}

function toneLabel(net) {
  if (net == null) return 'insufficient tone words';
  if (net >= 0.5) return 'strongly positive';
  if (net >= 0.2) return 'positive-leaning';
  if (net > -0.1) return 'balanced / neutral';
  if (net > -0.3) return 'cautious / negative-leaning';
  return 'negative';
}
module.exports = { scoreTokens, toneLabel, LEXICON_SIZES: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length])) };

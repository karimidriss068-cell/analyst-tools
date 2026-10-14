const h = require('../api/digest');
const fs = require('fs');
function call(method, url, body) {
  return new Promise(resolve => {
    const u = new URL(url, 'http://x'); const req = { method, url, query: Object.fromEntries(u.searchParams), headers: {}, body };
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { resolve({ status: this.statusCode, body: b }); } };
    h(req, res);
  });
}
(async () => {
  const [,, mode, arg] = process.argv;
  const r = mode === 'post' ? await call('POST', '/api/digest', { transcript: fs.readFileSync('test/sample-transcript.txt', 'utf8'), ticker: arg, as_of: process.argv[4] }) : await call('GET', arg);
  const j = JSON.parse(r.body);
  console.log(r.status, r.body.length);
  if (!j.ok) return console.log(JSON.stringify(j));
  console.log(JSON.stringify(j.source));
  console.log('guidance', j.guidance.candidate_sentences_found, JSON.stringify(j.guidance.cue_counts), j.guidance.items.slice(0, 4).map(i => i.cue + ': ' + i.quote.slice(0, 150)));
  console.log('tone', j.management_tone.overall.net_tone, j.management_tone.overall.label, JSON.stringify(j.management_tone.overall.counts));
  console.log('qa', j.analyst_questions.available, j.analyst_questions.question_count, j.analyst_questions.reason || '');
  console.log('nums', JSON.stringify(j.key_numbers_xbrl).slice(0, 400));
})();

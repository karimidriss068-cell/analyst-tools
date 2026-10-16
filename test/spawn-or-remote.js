'use strict';
// When BASE_URL is set the browser tests run against that deployment instead of starting test/server.js.
const cp = require('child_process');
function spawn(...a) {
  if (!process.env.BASE_URL) return cp.spawn(...a);
  return { stdout: { on(ev, cb) { if (ev === 'data') setImmediate(() => cb('listening (remote ' + process.env.BASE_URL + ')')); } }, stderr: { on() {} }, kill() {} };
}
module.exports = { spawn };

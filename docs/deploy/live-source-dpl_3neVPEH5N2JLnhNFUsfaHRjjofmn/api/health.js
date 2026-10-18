'use strict';
const { wrap, sendJson, DISCLAIMER } = require('../lib/http');
const { UA } = require('../lib/sec');
module.exports = wrap(async (req, res) => {
  sendJson(res, 200, {
    ok: true, service: 'analyst-tools', time: new Date().toISOString(), node: process.version,
    config: {
      sec_user_agent_custom: !!process.env.SEC_USER_AGENT, fred_api_key_set: !!process.env.FRED_API_KEY,
      tiingo_api_key_set: !!process.env.TIINGO_API_KEY, yahoo_enabled: process.env.YAHOO_DISABLED !== '1', openai_key_set: !!process.env.OPENAI_API_KEY, anthropic_key_set: !!process.env.ANTHROPIC_API_KEY,
    },
    disclaimer: DISCLAIMER,
  });
});

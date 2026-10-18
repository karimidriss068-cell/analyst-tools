'use strict';
// Firm branding/settings arrive with each request (kept in the user's browser localStorage). Nothing is stored server-side.
const BASE_DISCLAIMER = 'Not investment advice; for educational/informational use only. Data from SEC EDGAR and free public feeds may be delayed, incomplete or wrong; verify every figure against the cited filing before relying on it. Valuation outputs are model-dependent estimates under stated assumptions, not predictions or recommendations.';
const DEFAULT_ACCENT = '#b08d57';
const MAX_LOGO_BYTES = 200 * 1024;
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function sanitizeSettings(inp) {
  const s = inp && typeof inp === 'object' ? inp : {};
  const warnings = [];
  let accent = String(s.accent || DEFAULT_ACCENT); if (accent.toLowerCase() === '#1f3a5f') accent = DEFAULT_ACCENT; // #1f3a5f was the pre-redesign default
  if (!/^#[0-9a-fA-F]{6}$/.test(accent)) { warnings.push('Accent color invalid; default used.'); accent = DEFAULT_ACCENT; }
  const rate = s.ratings || {};
  const out = {
    firm: clean(s.firm || s.firmName, 80) || 'Research Memo',
    analyst: clean(s.analyst, 80),
    accent,
    ratings: { under: clean(rate.under, 40) || 'Undervalued', fair: clean(rate.fair, 40) || 'Fairly valued', over: clean(rate.over, 40) || 'Overvalued' },
    disclaimerExtra: clean(s.disclaimer, 1200),
    disclaimer: BASE_DISCLAIMER,
    template: ['full', 'default', 'boutique'].includes(s.template) ? s.template : 'full', // an old saved name (the first name of this layout) also lands on 'full'
    logo: null, warnings,
  };
  if (s.logo && typeof s.logo === 'string') {
    const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/.exec(s.logo);
    if (!m) warnings.push('Logo ignored: must be a PNG or JPEG data URL.');
    else {
      const buf = Buffer.from(m[2], 'base64');
      const isPng = buf.slice(0, 4).toString('hex') === '89504e47', isJpg = buf.slice(0, 3).toString('hex') === 'ffd8ff';
      if (buf.length > MAX_LOGO_BYTES) warnings.push(`Logo ignored: ${Math.round(buf.length / 1024)} KB exceeds the ${MAX_LOGO_BYTES / 1024} KB limit.`);
      else if (!(isPng || isJpg)) warnings.push('Logo ignored: file content is not a PNG/JPEG.');
      else out.logo = { bytes: buf, type: isPng ? 'png' : 'jpg' };
    }
  }
  return out;
}
const hexToRgb = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
module.exports = { sanitizeSettings, BASE_DISCLAIMER, hexToRgb, MAX_LOGO_BYTES };

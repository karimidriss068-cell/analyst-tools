// Static dev server for public/ with cleanUrls; proxies /api/* and /openapi/* to a deployed base (default production) for screenshots.
const http = require('http'), fs = require('fs'), path = require('path'), https = require('https');
const root = path.join(__dirname, '..', 'public'), port = +process.env.PORT || 4177, remote = process.env.REMOTE || 'https://analyst-tools.vercel.app';
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain' };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) { const p = https.request(remote + req.url, { method: req.method, headers: { 'content-type': req.headers['content-type'] || '' } }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); }); req.pipe(p); p.on('error', e => { res.writeHead(502); res.end(String(e)); }); return; }
  let f = path.join(root, decodeURIComponent(u.pathname)); if (u.pathname === '/') f = path.join(root, 'index.html');
  if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log('dev server on', port));

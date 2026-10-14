// Local harness that mimics Vercel routing (rewrites + req.query) for testing.
const http = require('http'), path = require('path'), fs = require('fs');
const vj = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json')));
const port = process.env.PORT || 3939;
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  let p = u.pathname; const sp = new URLSearchParams(u.search);
  for (const rw of vj.rewrites || []) if (rw.source === p) { const d = new URL(rw.destination, 'http://x'); p = d.pathname; d.searchParams.forEach((v, k) => sp.set(k, v)); break; }
  const f = path.join(__dirname, '..', p + '.js');
  if (p.startsWith('/api/') && fs.existsSync(f)) {
    req.query = Object.fromEntries(sp); req.url = p + '?' + sp;
    return require(f)(req, res);
  }
  const st = path.join(__dirname, '../public', p === '/' ? 'index.html' : p);
  const alt = [st, st + '.html'].find(x => fs.existsSync(x) && fs.statSync(x).isFile());
  if (alt) { const mt = { '.json': 'application/json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain' }; res.setHeader('Content-Type', mt[path.extname(alt)] || 'text/plain'); return res.end(fs.readFileSync(alt)); }
  res.statusCode = 404; res.end('not found');
}).listen(port, () => console.log('listening', port));

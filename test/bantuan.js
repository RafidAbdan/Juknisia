// Alat bantu tes: server lokal kecil + pembuat rekaman langsung ke database (tanpa merekam manual).
const http = require('http');

// pages: { '/path': 'html' | (req, body) => html | { redirect, cookie, html } }. hits mencatat semua permintaan POST /api/...
async function server(pages) {
  const hits = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const url = req.url.split('?')[0];
      if (url.startsWith('/api/')) { hits.push(url.slice(5)); res.end('ok'); return; }
      const p = pages[url];
      if (p === undefined) { res.statusCode = 404; res.end('tidak ada'); return; }
      const out = typeof p === 'function' ? p(req, body) : p;
      const o = typeof out === 'string' ? { html: out } : out;
      const h = { 'Content-Type': 'text/html; charset=utf-8' };
      if (o.cookie) h['Set-Cookie'] = o.cookie;
      if (o.csp) h['Content-Security-Policy'] = o.csp;
      if (o.redirect) { res.writeHead(302, { ...h, Location: o.redirect }); res.end(); return; }
      res.writeHead(200, h);
      res.end(`<!DOCTYPE html><meta charset="utf-8"><title>${o.title || 'Uji'}</title><script>const hit=(n)=>fetch('/api/'+n,{method:'POST'});</script>${o.html}`);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, hits, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}

const id = (v) => [{ kind: 'id', value: v }];
const langkah = {
  buka: (url) => ({ type: 'navigate', label: 'Halaman', url, page_title: 'Halaman' }),
  klik: (el, label, x = {}) => ({ type: 'click', role: 'button', label, selectors: id(el), ...x }),
  isi: (el, label, value, x = {}) => ({ type: 'fill', role: 'textbox', label, value, selectors: id(el), ...x }),
  centang: (el, label, x = {}) => ({ type: 'check', role: 'checkbox', label, value: '1', selectors: id(el), ...x })
};

module.exports = { server, langkah };

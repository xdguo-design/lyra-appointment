// 本地模拟 nginx 子路径：/appointment/ 静态 + /appointment/api/ 反代到 5291
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const DIST = 'D:/WorkSpace/appointment-platform/frontend/dist'
const API = { host: '127.0.0.1', port: 5291 }
const PREFIX = '/appointment'
const PORT = Number(process.env.PORT || 5280)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

http
  .createServer((req, res) => {
    const url = req.url.split('?')[0]

    if (url.startsWith(PREFIX + '/api/')) {
      const target = url.slice(PREFIX.length) // /api/...
      const proxy = http.request(
        { host: API.host, port: API.port, path: target + (req.url.includes('?') ? '?' + req.url.split('?')[1] : ''), method: req.method, headers: req.headers },
        (upstream) => {
          res.writeHead(upstream.statusCode || 502, upstream.headers)
          upstream.pipe(res)
        },
      )
      proxy.on('error', () => { res.writeHead(502); res.end('bad gateway') })
      req.pipe(proxy)
      return
    }

    if (!url.startsWith(PREFIX)) { res.writeHead(404); res.end('not found'); return }

    const rel = url.slice(PREFIX.length) || '/'
    let file = path.join(DIST, rel)
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(DIST, 'index.html') // SPA fallback
    }
    const ext = path.extname(file)
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  })
  .listen(PORT, '127.0.0.1', () => console.log('mock-nginx on ' + PORT))

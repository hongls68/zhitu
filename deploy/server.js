#!/usr/bin/env node
/*
 * 知途 AI 引路杖 —— 零依赖静态服务器
 *
 * 用法：
 *   node deploy/server.js              # 默认 8080 端口，站点目录 ./zhitu
 *   PORT=80 node deploy/server.js      # 指定端口
 *   SITE_ROOT=/var/www/zhitu node deploy/server.js
 *
 * 不需要 npm install，Node 14+ 直接跑。
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
/* 站点目录自动识别，兼容三种传法：
   1) 主仓库：deploy/ 和 web/ 平级
   2) 独立副本：deploy/ 和 zhitu/ 平级
   3) 打包上传：server.js 就放在站点根目录下的 deploy/ 里
   都可以用 SITE_ROOT 环境变量强制指定 */
function detectRoot() {
  if (process.env.SITE_ROOT) return path.resolve(process.env.SITE_ROOT);
  const base = path.resolve(__dirname, '..');
  for (const name of ['web', 'zhitu']) {
    const candidate = path.join(base, name);
    if (fs.existsSync(path.join(candidate, 'index.html'))) return candidate;
  }
  return base;
}
const ROOT = detectRoot();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

function send(res, code, body, headers) {
  res.writeHead(code, Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  }, headers || {}));
  res.end(body);
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
  } catch (e) {
    return send(res, 400, 'Bad Request');
  }

  if (urlPath.endsWith('/')) urlPath += 'index.html';

  // 防目录穿越：解析后必须仍在站点根目录内
  const filePath = path.resolve(ROOT, '.' + path.posix.normalize(urlPath));
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    return send(res, 403, 'Forbidden');
  }

  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      return send(res, 404, '404 Not Found', { 'Content-Type': 'text/html; charset=utf-8' });
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    // HTML 不缓存，改完立刻生效；静态资源缓存 1 小时
    const cache = ext === '.html' || ext === '.htm'
      ? 'no-cache'
      : 'public, max-age=3600';
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': st.size,
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[zhitu] 站点目录 ${ROOT}`);
  console.log(`[zhitu] 已监听 http://${HOST}:${PORT}`);
  if (HOST === '0.0.0.0') console.log('[zhitu] 外网请用 http(s)://<服务器IP或域名>:' + PORT);
});

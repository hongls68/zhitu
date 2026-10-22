#!/usr/bin/env node
/* ============================================================
   知途 — 静态站点 + WebSocket 中转（零依赖）
   ------------------------------------------------------------
   一个进程干两件事：
     1. 把 zhitu/ 目录当静态站点发出去（手机打开就是 APP 页面）
     2. /ws 端点做数据中转：
          导盲杖（ESP32）连上来 → 发帧
          手机 APP 连上来     → 收帧
        两端用同一个 token 校验，别人扫到端口也读不到数据

   启动：
     DEVICE_TOKEN=你的口令 PORT=8080 node server/relay.js

   设备端连：wss://你的域名/ws?role=device&token=你的口令
   手机端连：wss://你的域名/ws?role=viewer&token=你的口令
   ============================================================ */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 8080;
const ROOT = path.resolve(process.env.SITE_ROOT || path.join(__dirname, '..', 'zhitu'));
const TOKEN = process.env.DEVICE_TOKEN || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

/* ---------------- 静态站点 ---------------- */
const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end('Method Not Allowed');
    return;
  }
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/' || p === '') p = '/index.html';

  // 防目录穿越
  const full = path.resolve(path.join(ROOT, p));
  if (!full.startsWith(ROOT)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      // 找不到就回首页，避免刷新 404 打断体验
      const idx = path.join(ROOT, 'index.html');
      fs.readFile(idx, (e2, buf) => {
        if (e2) return res.writeHead(404).end('Not Found');
        res.writeHead(200, { 'Content-Type': MIME['.html'] }).end(buf);
      });
      return;
    }
    const ext = path.extname(full).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': type };
    // sw.js 必须不缓存，否则更新不生效
    if (p.endsWith('sw.js')) headers['Cache-Control'] = 'no-cache';
    else if (ext === '.html') headers['Cache-Control'] = 'no-cache';
    else headers['Cache-Control'] = 'public, max-age=86400';
    if (req.method === 'HEAD') return res.writeHead(200, headers).end();
    res.writeHead(200, headers);
    fs.createReadStream(full).pipe(res);
  });
});

/* ---------------- WebSocket ---------------- */
const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const deviceSockets = new Set();
const viewerSockets = new Set();

server.on('upgrade', (req, socket, head) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (e) {
    return socket.destroy();
  }
  if (url.pathname !== '/ws') return socket.destroy();

  const role = url.searchParams.get('role') || 'viewer';
  const token = url.searchParams.get('token') || '';

  if (TOKEN && token !== TOKEN) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const key = req.headers['sec-websocket-key'];
  if (!key) return socket.destroy();
  const accept = crypto.createHash('sha1').update(key + GUID).digest('base64');

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\n' +
    'Connection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);

  const isDevice = role === 'device';
  const bucket = isDevice ? deviceSockets : viewerSockets;
  bucket.add(socket);
  console.log(`[ws] ${role} 接入，共 ${bucket.size} 个 ${role}`);

  let buf = Buffer.alloc(0);

  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (true) {
      const frame = decode(buf);
      if (!frame) break;
      buf = buf.subarray(frame.total);
      if (frame.opcode === 0x8) {          // close
        cleanup();
        return;
      }
      if (frame.opcode === 0x9) {          // ping → pong
        socket.write(encode(0xA, frame.payload));
        continue;
      }
      if (frame.opcode !== 0x1) continue;  // 只处理文本

      const text = frame.payload.toString('utf8');
      if (isDevice) {
        // 设备发来的帧，广播给所有手机
        for (const v of viewerSockets) {
          try { v.write(encode(0x1, Buffer.from(text + '\n', 'utf8'))); } catch (e) { }
        }
      } else {
        // 手机下发的指令，转给设备
        for (const d of deviceSockets) {
          try { d.write(encode(0x1, Buffer.from(text + '\n', 'utf8'))); } catch (e) { }
        }
      }
    }
  });

  socket.on('error', cleanup);
  socket.on('close', cleanup);
  function cleanup() {
    bucket.delete(socket);
    try { socket.destroy(); } catch (e) { }
  }
});

function decode(b) {
  if (b.length < 2) return null;
  const fin = (b[0] & 0x80) !== 0;
  const opcode = b[0] & 0x0f;
  const masked = (b[1] & 0x80) !== 0;
  let len = b[1] & 0x7f;
  let off = 2;

  if (len === 126) {
    if (b.length < 4) return null;
    len = b.readUInt16BE(2);
    off = 4;
  } else if (len === 127) {
    if (b.length < 10) return null;
    const hi = b.readUInt32BE(2);
    const lo = b.readUInt32BE(6);
    len = hi * 4294967296 + lo;
    off = 10;
  }
  if (len > 1 << 20) return null;   // 单帧上限 1MB
  if (!fin) return null;            // 不支持分片

  let mask = null;
  if (masked) {
    if (b.length < off + 4) return null;
    mask = b.subarray(off, off + 4);
    off += 4;
  }
  if (b.length < off + len) return null;

  const payload = Buffer.from(b.subarray(off, off + len));
  if (mask) {
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
  }
  return { opcode, payload, total: off + len };
}

function encode(opcode, payload) {
  const len = payload.length;
  let head;
  if (len < 126) {
    head = Buffer.alloc(2);
    head[1] = len;
  } else if (len < 65536) {
    head = Buffer.alloc(4);
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[1] = 127;
    head.writeUInt32BE(0, 2);
    head.writeUInt32BE(len, 6);
  }
  head[0] = 0x80 | opcode;
  return Buffer.concat([head, payload]);
}

// 每 25 秒给所有连接发 ping，顺便清理死连接
setInterval(() => {
  for (const s of [...deviceSockets, ...viewerSockets]) {
    try { s.write(encode(0x9, Buffer.alloc(0))); } catch (e) { }
  }
}, 25000);

server.listen(PORT, () => {
  console.log(`知途中转已启动`);
  console.log(`  站点目录 ${ROOT}`);
  console.log(`  监听端口 ${PORT}`);
  console.log(`  设备令牌 ${TOKEN ? '已设置' : '⚠ 未设置 DEVICE_TOKEN，任何人都能连'}`);
  console.log(`  设备端   wss://你的域名/ws?role=device&token=...`);
  console.log(`  手机端   wss://你的域名/ws?role=viewer&token=...`);
});

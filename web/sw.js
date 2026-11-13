/* 离线缓存：装到桌面后断网也能打开界面（数据会是最近一次的）
   只在 https / localhost 下注册，file:// 双击打开不生效，也不影响正常使用 */
'use strict';

const VERSION = 'zhitu-v16';
const SHELL = [
  './',
  'index.html',
  'user.html',
  'guardian.html',
  'dev.html',
  'connect.html',
  'login.html',
  'register.html',
  'logout.html',
  'admin.html',
  'live.html',
  'manifest.webmanifest',
  'assets/css/base.css',
  'assets/css/landing.css',
  'assets/css/user.css',
  'assets/css/guardian.css',
  'assets/css/dev.css',
  'assets/css/connect.css',
  'assets/css/auth.css',
  'assets/css/extras.css',
  'assets/js/auth.js',
  'assets/js/sos.js',
  'assets/js/extras.js',
  'assets/js/fx.js',
  'assets/js/login.js',
  'assets/js/a11y.js',
  'assets/js/core.js',
  'assets/js/link.js',
  'assets/js/ble.js',
  'assets/js/agent.js',
  'assets/js/charts.js',
  'assets/js/user.js',
  'assets/js/guardian.js',
  'assets/js/dev.js',
  'assets/js/connect.js',
  'assets/js/pwa.js',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VERSION).then(c =>
      /* 逐个加，单个失败不拖垮整次安装 */
      Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;   // 只管本站

  const isHTML = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');

  if (isHTML) {
    /* HTML 走网络优先，保证改了内容刷新就能看到 */
    e.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || caches.match('user.html')))
    );
    return;
  }

  /* 静态资源走缓存优先，命中直接返回 */
  e.respondWith(
    caches.match(req).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});

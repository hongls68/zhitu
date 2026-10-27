/* 把网页变成「可安装到桌面」的应用（PWA）
   安卓 Chrome：会弹安装提示，装完桌面有图标，全屏打开
   iOS Safari：只能手动「分享 → 添加到主屏幕」
   注意：service worker 只在 https 或 localhost 下生效，file:// 双击打开不会注册 */
(function () {
  'use strict';

  var ZT = (window.ZT = window.ZT || {});
  var mq = window.matchMedia && window.matchMedia('(display-mode: standalone)');
  var installed = (mq && mq.matches) || navigator.standalone === true;
  var deferred = null;

  if (installed) document.documentElement.setAttribute('data-standalone', '1');

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferred = e;
    document.documentElement.setAttribute('data-can-install', '1');
    try { window.dispatchEvent(new CustomEvent('zt:caninstall')); } catch (_) {}
  });

  window.addEventListener('appinstalled', function () {
    deferred = null;
    document.documentElement.removeAttribute('data-can-install');
    try { window.dispatchEvent(new CustomEvent('zt:installed')); } catch (_) {}
  });

  function isIOS() {
    var ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  ZT.pwa = {
    installed: function () { return installed || !!(mq && mq.matches); },
    canInstall: function () { return !!deferred; },
    isIOS: isIOS,
    /* 返回 {ok:true} 表示用户确认安装 */
    install: function () {
      if (!deferred) return Promise.resolve({ ok: false, reason: installed ? 'installed' : 'unsupported' });
      var ev = deferred;
      deferred = null;
      document.documentElement.removeAttribute('data-can-install');
      ev.prompt();
      return ev.userChoice.then(function (r) {
        return { ok: r.outcome === 'accepted', outcome: r.outcome };
      }).catch(function () {
        return { ok: false, outcome: 'error' };
      });
    }
  };

  var secure = location.protocol === 'https:' ||
               location.hostname === 'localhost' ||
               location.hostname === '127.0.0.1';

  if ('serviceWorker' in navigator && secure) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* 注册失败不影响使用 */ });
    });
  }
})();

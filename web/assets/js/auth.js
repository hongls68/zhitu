/* ============================================================
   知途 · 账号体系（纯前端）
   ------------------------------------------------------------
   这是一个零依赖的静态站点，没有后端。账号数据存在本机
   localStorage 里，密码不存明文，存的是「盐 + 3000 轮 SHA-256」。
   说明：
   - 换浏览器 / 清缓存 / 换设备，账号就不在了，需要重新注册；
   - 这是演示级实现，正式上线应换成服务端鉴权（HTTPS + 会话 Cookie）。
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------------- SHA-256（纯 JS，保证 file:// 与 https 结果一致） -------- */
  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  function utf8Bytes(str) {
    var out = [], i, c;
    for (i = 0; i < str.length; i++) {
      c = str.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) { out.push(0xc0 | (c >> 6), 0x80 | (c & 63)); }
      else if (c < 0xd800 || c >= 0xe000) { out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
      else {
        i++;
        c = 0x10000 + (((c & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
        out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      }
    }
    return out;
  }

  function sha256Hex(str) {
    var bytes = utf8Bytes(str), l = bytes.length;
    var withOne = l + 1;
    var total = ((withOne + 8 + 63) >> 6) << 6;
    var buf = new Uint8Array(total);
    buf.set(bytes);
    buf[l] = 0x80;
    var bitLenHi = Math.floor((l * 8) / 0x100000000), bitLenLo = (l * 8) >>> 0;
    buf[total - 8] = (bitLenHi >>> 24) & 255; buf[total - 7] = (bitLenHi >>> 16) & 255;
    buf[total - 6] = (bitLenHi >>> 8) & 255;  buf[total - 5] = bitLenHi & 255;
    buf[total - 4] = (bitLenLo >>> 24) & 255; buf[total - 3] = (bitLenLo >>> 16) & 255;
    buf[total - 2] = (bitLenLo >>> 8) & 255;  buf[total - 1] = bitLenLo & 255;

    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var W = new Array(64), i, t, a, b, c, d, e, f, g, h, s0, s1, ch, maj, t1, t2, o;

    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

    for (o = 0; o < total; o += 64) {
      for (i = 0; i < 16; i++) {
        W[i] = (buf[o + i * 4] << 24) | (buf[o + i * 4 + 1] << 16) | (buf[o + i * 4 + 2] << 8) | buf[o + i * 4 + 3];
      }
      for (i = 16; i < 64; i++) {
        s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      a = H[0]; b = H[1]; c = H[2]; d = H[3]; e = H[4]; f = H[5]; g = H[6]; h = H[7];
      for (t = 0; t < 64; t++) {
        s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        ch = (e & f) ^ (~e & g);
        t1 = (h + s1 + ch + K[t] + W[t]) | 0;
        s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        maj = (a & b) ^ (a & c) ^ (b & c);
        t2 = (s0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
    }

    var hex = '';
    for (i = 0; i < 8; i++) hex += ('00000000' + (H[i] >>> 0).toString(16)).slice(-8);
    return hex;
  }

  var ITER = 3000;

  function derive(password, salt) {
    var h = sha256Hex(salt + '\u0001' + password);
    for (var i = 0; i < ITER; i++) h = sha256Hex(h + '\u0001' + salt);
    return h;
  }

  function randHex(nBytes) {
    var arr = null, out = '', i;
    try {
      if (global.crypto && global.crypto.getRandomValues) {
        arr = new Uint8Array(nBytes);
        global.crypto.getRandomValues(arr);
        for (i = 0; i < arr.length; i++) out += ('0' + arr[i].toString(16)).slice(-2);
        return out;
      }
    } catch (e) { /* 落到下面 */ }
    for (i = 0; i < nBytes; i++) out += ('0' + Math.floor(Math.random() * 256).toString(16)).slice(-2);
    return out;
  }

  /* ---------------- 存储 ---------------- */
  var K_USERS = 'zt.users.v1';
  var K_SESSION = 'zt.session.v1';
  var K_LOCK = 'zt.lock.v1';
  var DAY = 86400000;
  /* 勾了「保持登录」= 永不过期（exp 记为 0）。盲人用户每次重新输密码成本太高 */
  var SESSION_FOREVER = 0;

  function readJSON(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, val) {
    try { global.localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  function users() { return readJSON(K_USERS, {}); }

  function normAccount(u) { return String(u || '').trim().toLowerCase(); }

  /* 首次打开时播一个演示账号，方便直接体验 */
  function seedDemo() {
    var db = users();
    if (db.demo) return;
    var salt = randHex(16);
    db.demo = {
      u: 'demo',
      salt: salt,
      hash: derive('Zhitu2026', salt),
      iter: ITER,
      name: '演示账号',
      role: 'user',
      createdAt: Date.now()
    };
    writeJSON(K_USERS, db);
  }

  /* ---------------- 校验规则 ---------------- */
  var RE_ACCOUNT = /^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/;

  function checkAccount(u) {
    u = String(u || '').trim();
    if (!u) return '请输入账号';
    if (u.length < 3) return '账号至少 3 位';
    if (u.length > 20) return '账号最多 20 位';
    if (!RE_ACCOUNT.test(u)) return '只能用字母、数字、下划线或中文';
    return '';
  }

  function checkPassword(p) {
    p = String(p || '');
    if (!p) return '请输入密码';
    if (p.length < 8) return '密码至少 8 位';
    if (p.length > 32) return '密码最多 32 位';
    if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return '密码要同时包含字母和数字';
    if (/\s/.test(p)) return '密码不能有空格';
    return '';
  }

  function strength(p) {
    p = String(p || '');
    var s = 0;
    if (p.length >= 8) s++;
    if (p.length >= 12) s++;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
    if (/[0-9]/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
    return Math.min(3, s); /* 0~3 */
  }

  /* ---------------- 图形验证码 ---------------- */
  var CAP_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ3456789';
  var capCode = '';

  function newCaptcha(canvas) {
    capCode = '';
    for (var i = 0; i < 4; i++) capCode += CAP_CHARS.charAt(Math.floor(Math.random() * CAP_CHARS.length));
    if (!canvas) return capCode;

    var dpr = global.devicePixelRatio || 1;
    var W = 132, H = 48;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    /* 纸感底 */
    var g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#FBFAF8');
    g.addColorStop(1, '#F3EFE8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    /* 噪点 */
    for (var n = 0; n < 42; n++) {
      ctx.fillStyle = 'rgba(20,19,15,' + (0.04 + Math.random() * 0.10).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(Math.random() * W, Math.random() * H, Math.random() * 1.6 + 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    /* 干扰线 */
    for (var l = 0; l < 3; l++) {
      ctx.strokeStyle = 'rgba(180,86,46,' + (0.18 + Math.random() * 0.18).toFixed(2) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.random() * W, Math.random() * H);
      ctx.bezierCurveTo(Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H, Math.random() * W, Math.random() * H);
      ctx.stroke();
    }

    /* 字符 */
    for (var i2 = 0; i2 < capCode.length; i2++) {
      ctx.save();
      var x = 18 + i2 * 27 + Math.random() * 4;
      var y = H / 2 + 9 + (Math.random() * 4 - 2);
      ctx.translate(x, y);
      ctx.rotate((Math.random() * 0.44 - 0.22));
      ctx.font = '600 ' + (23 + Math.random() * 3).toFixed(0) + 'px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
      ctx.fillStyle = i2 % 2 ? '#14130F' : '#B4562E';
      ctx.globalAlpha = 0.88;
      ctx.fillText(capCode.charAt(i2), 0, 0);
      ctx.restore();
    }

    /* 一道压字横线，防切割识别 */
    ctx.strokeStyle = 'rgba(20,19,15,.22)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(6, H * 0.62);
    ctx.lineTo(W - 6, H * 0.44);
    ctx.stroke();

    return capCode;
  }

  function checkCaptcha(input) {
    var v = String(input || '').trim().toUpperCase();
    if (!v) return '请输入验证码';
    if (v.length !== 4) return '验证码是 4 位';
    if (v !== capCode) return '验证码不对，已换一张';
    return '';
  }

  /* ---------------- 登录 / 注册 / 会话 ---------------- */
  function lockLeft(u) {
    var db = readJSON(K_LOCK, {});
    var rec = db[normAccount(u)];
    if (!rec || !rec.until) return 0;
    var left = rec.until - Date.now();
    if (left <= 0) { delete db[normAccount(u)]; writeJSON(K_LOCK, db); return 0; }
    return Math.ceil(left / 1000);
  }

  function bumpFail(u) {
    var key = normAccount(u);
    var db = readJSON(K_LOCK, {});
    var rec = db[key] || { fail: 0, until: 0 };
    rec.fail = (rec.fail || 0) + 1;
    if (rec.fail >= 5) { rec.until = Date.now() + 60000; rec.fail = 0; }
    db[key] = rec;
    writeJSON(K_LOCK, db);
    return 5 - rec.fail;
  }

  function clearFail(u) {
    var db = readJSON(K_LOCK, {});
    delete db[normAccount(u)];
    writeJSON(K_LOCK, db);
  }

  function startSession(user, remember) {
    var sess = {
      u: user.u,
      name: user.name || user.u,
      role: user.role || 'user',
      token: randHex(16),
      exp: remember ? SESSION_FOREVER : Date.now() + DAY,
      remembered: !!remember
    };
    try {
      if (remember) {
        global.localStorage.setItem(K_SESSION, JSON.stringify(sess));
        global.sessionStorage.removeItem(K_SESSION);
      } else {
        global.sessionStorage.setItem(K_SESSION, JSON.stringify(sess));
        global.localStorage.removeItem(K_SESSION);
      }
    } catch (e) { /* 隐私模式下会失败，忽略 */ }
    return sess;
  }

  function current() {
    var raw = null, fromLocal = false;
    try {
      raw = global.sessionStorage.getItem(K_SESSION);
      if (!raw) { raw = global.localStorage.getItem(K_SESSION); fromLocal = !!raw; }
    } catch (e) { return null; }
    if (!raw) return null;
    var s;
    try { s = JSON.parse(raw); } catch (e) { return null; }
    if (!s || !s.u) { clearSession(); return null; }
    if (s.exp && s.exp < Date.now()) { clearSession(); return null; }
    /* 旧版本勾过「记住我」的会话带 7 天期限，读到就地升级为永久，免得哪天突然被登出 */
    if (fromLocal && s.remembered && s.exp) {
      s.exp = SESSION_FOREVER;
      try { global.localStorage.setItem(K_SESSION, JSON.stringify(s)); } catch (e) { /* ignore */ }
    }
    return s;
  }

  function clearSession() {
    try {
      global.localStorage.removeItem(K_SESSION);
      global.sessionStorage.removeItem(K_SESSION);
    } catch (e) { /* ignore */ }
  }

  function register(account, pwd, pwd2, cap) {
    var err = checkAccount(account);
    if (err) return { ok: false, field: 'acc', msg: err };
    err = checkPassword(pwd);
    if (err) return { ok: false, field: 'pwd', msg: err };
    if (!pwd2) return { ok: false, field: 'pwd2', msg: '请再输入一次密码' };
    if (pwd !== pwd2) return { ok: false, field: 'pwd2', msg: '两次输入的密码不一样' };
    err = checkCaptcha(cap);
    if (err) return { ok: false, field: 'cap', msg: err };

    var key = normAccount(account);
    var db = users();
    if (db[key]) return { ok: false, field: 'acc', msg: '这个账号已经被注册了' };

    var salt = randHex(16);
    db[key] = {
      u: String(account).trim(),
      salt: salt,
      hash: derive(pwd, salt),
      iter: ITER,
      name: String(account).trim(),
      role: 'user',
      createdAt: Date.now()
    };
    if (!writeJSON(K_USERS, db)) return { ok: false, field: 'acc', msg: '浏览器禁用了本地存储，注册失败' };
    return { ok: true, user: db[key] };
  }

  function login(account, pwd, cap) {
    var err = checkAccount(account);
    if (err) return { ok: false, field: 'acc', msg: err };
    if (!pwd) return { ok: false, field: 'pwd', msg: '请输入密码' };
    err = checkCaptcha(cap);
    if (err) return { ok: false, field: 'cap', msg: err };

    var left = lockLeft(account);
    if (left > 0) return { ok: false, field: 'msg', msg: '密码错太多次，请 ' + left + ' 秒后再试' };

    var key = normAccount(account);
    var db = users();
    var rec = db[key];
    if (!rec) return { ok: false, field: 'acc', msg: '账号不存在，先注册一个' };

    if (derive(pwd, rec.salt) !== rec.hash) {
      var remain = bumpFail(account);
      if (remain <= 0) return { ok: false, field: 'msg', msg: '密码错误次数过多，已锁定 60 秒' };
      return { ok: false, field: 'pwd', msg: '密码不对，还可以试 ' + remain + ' 次' };
    }

    clearFail(account);
    rec.lastLogin = Date.now();
    db[key] = rec;
    writeJSON(K_USERS, db);
    return { ok: true, user: rec };
  }

  /* ---------------- 页面守卫 / 退出 ---------------- */
  function nextTarget() {
    var page = (location.pathname.split('/').pop() || 'user.html');
    return page + (location.search || '') + (location.hash || '');
  }

  function guard() {
    var s = current();
    if (s) return s;
    var target = nextTarget();
    var to = 'login.html?next=' + encodeURIComponent(target);
    try { location.replace(to); } catch (e) { location.href = to; }
    return null;
  }

  function logout(to) {
    clearSession();
    location.replace(to || 'login.html?out=1');
  }

  /* 其它标签页退出后，本页也跟着走 */
  function watch() {
    global.addEventListener('storage', function (ev) {
      if (ev.key === K_SESSION && !ev.newValue) {
        try { location.replace('login.html?out=1'); } catch (e) { /* ignore */ }
      }
    });
  }

  /* 自动接线：页面上任何 [data-zt-logout] 元素点了就退出，
     [data-zt-account] 自动填当前账号 */
  function wire() {
    var s = current();
    var i, els;

    els = document.querySelectorAll('[data-zt-logout]');
    for (i = 0; i < els.length; i++) {
      els[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        logout();
      });
    }

    els = document.querySelectorAll('[data-zt-account]');
    for (i = 0; i < els.length; i++) {
      els[i].textContent = s ? (s.name || s.u) : '未登录';
    }
  }

  seedDemo();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();

  global.ZTAuth = {
    wire: wire,
    version: '1.0',
    sha256Hex: sha256Hex,
    derive: derive,
    checkAccount: checkAccount,
    checkPassword: checkPassword,
    strength: strength,
    newCaptcha: newCaptcha,
    checkCaptcha: checkCaptcha,
    code: function () { return capCode; },
    register: register,
    login: login,
    startSession: startSession,
    current: current,
    guard: guard,
    logout: logout,
    watch: watch,
    lockLeft: lockLeft,
    usersCount: function () { return Object.keys(users()).length; },
    accountOf: function () { var s = current(); return s ? s.u : ''; }
  };
})(window);

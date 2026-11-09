/* ============================================================
   登录 / 注册页交互
   ============================================================ */
(function () {
  'use strict';
  var A = window.ZTAuth;

  var $ = function (id) { return document.getElementById(id); };
  var form = $('auForm');
  var inpAcc = $('acc'), inpPwd = $('pwd'), inpPwd2 = $('pwd2'), inpCap = $('cap');
  var errAcc = $('errAcc'), errPwd = $('errPwd'), errCap = $('errCap'), hintPwd2 = $('hintPwd2');
  var fieldPwd2 = $('fieldPwd2'), rowRemember = $('rowRemember');
  var meter = $('meter'), meterTip = $('meterTip');
  var canvas = $('capCanvas'), capBtn = $('capBtn');
  var submitBtn = $('auSubmit'), msg = $('auMsg');
  var lead = $('auLead'), switchBox = $('auSwitch');
  var remember = $('remember'), eye = $('eye');

  var state = { mode: 'login', busy: false };

  /* ---------------- 目标页（只允许站内白名单，防开放跳转） ---------------- */
  var ALLOW = ['user.html', 'guardian.html', 'dev.html', 'connect.html', 'index.html'];

  function nextPage() {
    var q = new URLSearchParams(location.search);
    var n = (q.get('next') || '').split('#')[0].split('?')[0];
    return ALLOW.indexOf(n) >= 0 ? n : 'user.html';
  }

  /* ---------------- 提示 ---------------- */
  function setMsg(text, tone) {
    if (!text) { msg.className = 'au-msg'; msg.textContent = ''; return; }
    msg.className = 'au-msg is-on';
    msg.setAttribute('data-tone', tone || 'info');
    msg.textContent = text;
  }

  function setErr(el, input, text) {
    el.textContent = text || '';
    if (!input) return;
    if (text) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
  }

  function clearErrors() {
    setErr(errAcc, inpAcc, '');
    setErr(errPwd, inpPwd, '');
    setErr(errCap, inpCap, '');
    hintPwd2.textContent = '';
    hintPwd2.className = 'au-hint';
    setMsg('');
  }

  /* ---------------- 模式切换 ---------------- */
  function setMode(mode) {
    state.mode = mode;
    var isReg = mode === 'reg';

    $('tabLogin').setAttribute('aria-selected', String(!isReg));
    $('tabReg').setAttribute('aria-selected', String(isReg));

    fieldPwd2.hidden = !isReg;
    meter.hidden = !isReg;
    rowRemember.hidden = isReg;

    lead.textContent = isReg
      ? '注册一个账号，之后用它登录用户端和家属端。'
      : '用已有账号登录，继续查看设备和家人状态。';

    inpPwd.setAttribute('autocomplete', isReg ? 'new-password' : 'current-password');
    inpPwd.placeholder = isReg ? '8–32 位，需含字母和数字' : '输入密码';
    submitBtn.textContent = isReg ? '注册并登录' : '登 录';

    switchBox.innerHTML = isReg
      ? '已有账号？<a href="#" id="lnkLogin" role="button">去登录</a>'
      : '还没有账号？<a href="#" id="lnkReg" role="button">立即注册</a>';

    clearErrors();
    refreshCaptcha();
    drawMeter('');

    var first = isReg ? inpAcc : inpAcc;
    try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); }
  }

  /* ---------------- 验证码 ---------------- */
  function refreshCaptcha() {
    A.newCaptcha(canvas);
    inpCap.value = '';
    canvas.parentNode.setAttribute('aria-label', '图形验证码已刷新，点击图片可以换一张');
  }

  /* ---------------- 强度 ---------------- */
  function drawMeter(pwd) {
    var lv = pwd ? A.strength(pwd) : 0;
    meter.setAttribute('data-level', String(lv));
    meterTip.textContent = lv === 0 ? '弱' : (lv === 1 ? '弱' : (lv === 2 ? '中' : '强'));
  }

  /* ---------------- 字段校验 ---------------- */
  inpAcc.addEventListener('blur', function () {
    if (!inpAcc.value.trim()) return;
    setErr(errAcc, inpAcc, A.checkAccount(inpAcc.value));
  });
  inpAcc.addEventListener('input', function () {
    if (errAcc.textContent) setErr(errAcc, inpAcc, A.checkAccount(inpAcc.value));
  });

  inpPwd.addEventListener('input', function () {
    if (state.mode === 'reg') {
      drawMeter(inpPwd.value);
      if (errPwd.textContent && inpPwd.value) setErr(errPwd, inpPwd, A.checkPassword(inpPwd.value));
    } else if (errPwd.textContent) {
      setErr(errPwd, inpPwd, '');
    }
    matchHint();
  });
  inpPwd.addEventListener('blur', function () {
    if (state.mode === 'reg' && inpPwd.value) setErr(errPwd, inpPwd, A.checkPassword(inpPwd.value));
  });

  function matchHint() {
    if (state.mode !== 'reg' || !inpPwd2.value) { hintPwd2.textContent = ''; hintPwd2.className = 'au-hint'; return; }
    if (inpPwd.value === inpPwd2.value) {
      hintPwd2.textContent = '两次输入一致';
      hintPwd2.className = 'au-hint is-ok';
    } else {
      hintPwd2.textContent = '两次输入还不一样';
      hintPwd2.className = 'au-hint';
    }
  }
  inpPwd2.addEventListener('input', matchHint);

  inpCap.addEventListener('input', function () {
    inpCap.value = inpCap.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (errCap.textContent) setErr(errCap, inpCap, '');
  });

  /* ---------------- 密码可见 ---------------- */
  eye.addEventListener('click', function () {
    var show = inpPwd.type === 'password';
    inpPwd.type = show ? 'text' : 'password';
    eye.setAttribute('aria-pressed', String(show));
    eye.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });

  /* ---------------- 换验证码 ---------------- */
  capBtn.addEventListener('click', function () {
    refreshCaptcha();
    setErr(errCap, inpCap, '');
    inpCap.focus();
  });

  /* ---------------- 忘记密码 ---------------- */
  $('btnForgot').addEventListener('click', function () {
    setMsg('演示版没有短信/邮箱服务，无法自助找回。请用演示账号登录，或注册一个新账号。', 'info');
  });

  /* ---------------- 标签与切换 ---------------- */
  $('tabLogin').addEventListener('click', function () { if (state.mode !== 'login') setMode('login'); });
  $('tabReg').addEventListener('click', function () { if (state.mode !== 'reg') setMode('reg'); });

  document.addEventListener('click', function (ev) {
    var a = ev.target.closest('a[data-mode], #lnkLogin, #lnkReg, #lnkToLogin');
    if (!a) return;
    ev.preventDefault();
    setMode(a.id === 'lnkLogin' ? 'login' : 'reg');
  });

  /* 键盘：Tab 键在两个标签间切换（符合 tablist 习惯） */
  document.querySelector('.au-tabs').addEventListener('keydown', function (ev) {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    ev.preventDefault();
    var next = state.mode === 'login' ? 'reg' : 'login';
    setMode(next);
    (next === 'reg' ? $('tabReg') : $('tabLogin')).focus();
  });

  /* ---------------- 提交 ---------------- */
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (state.busy) return;
    clearErrors();

    var acc = inpAcc.value.trim();
    var pwd = inpPwd.value;
    var cap = inpCap.value;
    var res;

    if (state.mode === 'reg') {
      res = A.register(acc, pwd, inpPwd2.value, cap);
    } else {
      res = A.login(acc, pwd, cap);
    }

    if (!res.ok) {
      var map = { acc: [errAcc, inpAcc], pwd: [errPwd, inpPwd], pwd2: [hintPwd2, inpPwd2], cap: [errCap, inpCap] };
      if (res.field === 'msg') {
        setMsg(res.msg, 'error');
      } else {
        var t = map[res.field];
        if (t) {
          setErr(t[0], t[1], res.msg);
          if (t[0] === hintPwd2) hintPwd2.className = 'au-hint';
          t[1].focus();
        }
      }
      if (res.field === 'cap' || res.field === 'pwd' || res.field === 'msg') refreshCaptcha();
      return;
    }

    state.busy = true;
    submitBtn.disabled = true;
    var isReg = state.mode === 'reg';
    submitBtn.textContent = isReg ? '注册成功，正在进入…' : '正在登录…';
    setMsg(isReg ? '账号创建成功，已为你登录。' : ('欢迎回来，' + (res.user.name || res.user.u) + '。'), 'ok');

    A.startSession(res.user, isReg ? true : remember.checked);
    var to = nextPage();
    setTimeout(function () {
      location.replace(to);
      state.busy = false;
      submitBtn.disabled = false;
    }, isReg ? 700 : 450);
  });

  /* ---------------- 进入页面 ---------------- */
  (function boot() {
    A.watch();
    refreshCaptcha();

    var q = new URLSearchParams(location.search);

    if (q.get('out') === '1') {
      setMsg('已退出登录。', 'info');
    }

    /* 已登录就直接进去，不用再看一遍登录页 */
    if (A.current() && q.get('out') !== '1' && !q.get('switch')) {
      location.replace(nextPage());
      return;
    }

    var mode = q.get('mode');
    if (mode === 'reg') setMode('reg');

    /* 演示账号在地址里带了 ?acc=demo 时自动填好，方便讲解 */
    if (q.get('acc') === 'demo') {
      inpAcc.value = 'demo';
      inpPwd.value = 'Zhitu2026';
    }

    inpAcc.focus();
  })();
})();

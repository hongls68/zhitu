/* ============================================================
   知途 ZHI TU — 无障碍层 (a11y.js)
   ------------------------------------------------------------
   视障用户用这个页面，只有一条通路：耳朵。

   所以这里的核心不是"字号调大"，而是解决四件事：
     1) 状态变化必须被主动播报 —— 用户不可能去"看"状态卡
     2) 播报必须分级 —— 危险要打断，普通状态要排队，绝不能刷屏
     3) 焦点必须可预测 —— 弹层打开要进入，关闭要回位
     4) 触控目标必须够大 —— 看不见的人点偏的概率远高于常人

   播报走两条并行通道：
     aria-live  → 屏幕阅读器（TalkBack / VoiceOver）朗读
     Web Speech → 没开读屏的用户也能听到
   两者同时开会念两遍，所以提供「读屏模式」开关，开则只用 aria-live。
   ============================================================ */
window.ZT = window.ZT || {};
window.ZT.a11y = (function () {
  'use strict';

  const bus = ZT.bus;
  const store = ZT.store;

  let liveAssertive = null;
  let livePolite = null;
  let ttsOn = true;
  let readerMode = false;      // true = 用户开着读屏，关掉 Web Speech
  let politeTimer = null;
  let politePending = '';
  let lastSpeakEnd = 0;
  const lastAt = Object.create(null);
  let initDone = false;

  /* ---------------- 初始化 ---------------- */
  function init() {
    if (initDone) return;
    initDone = true;

    liveAssertive = makeLive('assertive');
    livePolite = makeLive('polite');

    ttsOn = store.get('a11y.tts', true);
    readerMode = store.get('a11y.reader', false);

    bindShortcuts();
    bindViewAnnounce();
  }

  function makeLive(level) {
    let el = document.getElementById('live-' + level);
    if (!el) {
      el = document.createElement('div');
      el.id = 'live-' + level;
      el.className = 'sr-only';
      el.setAttribute('aria-live', level);
      el.setAttribute('aria-atomic', 'true');
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    return el;
  }

  /* 清空再写入，否则相同文本不会触发朗读 */
  function write(el, text) {
    if (!el || !text) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 50);
  }

  /* ---------------- TTS ---------------- */
  function speak(text, urgent) {
    if (!ttsOn || readerMode) return;
    const synth = window.speechSynthesis;
    if (!synth) return;

    // 正在说话时，普通播报直接丢弃，避免排队积压
    if (!urgent && synth.speaking) return;
    // 刚说完 250ms 内不再开口，听起来不会连成一串
    if (!urgent && Date.now() - lastSpeakEnd < 250) return;

    try {
      if (urgent) synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN';
      u.rate = store.get('a11y.rate', 1.0);
      u.pitch = 1.02;
      u.onend = () => { lastSpeakEnd = Date.now(); };
      const vs = synth.getVoices();
      const v = vs.find(x => /zh[-_]CN/i.test(x.lang)) || null;
      if (v) u.voice = v;
      synth.speak(u);
    } catch (e) { /* 某些浏览器无 TTS，静默降级到 aria-live */ }
  }

  /* ------------------------------------------------------------
     统一播报入口
       level: 'assertive' 危险，立即打断
              'polite'    普通状态，合并排队
       key:   去重键，同一 key 在 gap 毫秒内不重复
     ------------------------------------------------------------ */
  function say(text, opt) {
    if (!text) return false;
    opt = opt || {};
    const level = opt.level || 'polite';
    const gap = opt.gap === undefined ? 5000 : opt.gap;
    const key = opt.key || (level + ':' + text);
    const now = Date.now();

    if (!opt.force && lastAt[key] && now - lastAt[key] < gap) return false;
    lastAt[key] = now;

    if (level === 'assertive') {
      // 危险播报要抢占：清掉待发的普通播报，避免"先说天气再说着火"
      clearTimeout(politeTimer);
      politePending = '';
      write(liveAssertive, text);
      speak(text, true);
      return true;
    }

    // 普通播报：700ms 内的多条合并成最后一条
    politePending = text;
    clearTimeout(politeTimer);
    politeTimer = setTimeout(() => {
      write(livePolite, politePending);
      speak(politePending, false);
      politePending = '';
    }, 700);
    return true;
  }

  /* 立即播报（不做去重），用于用户主动触发的"朗读当前状态" */
  function sayNow(text) {
    if (!text) return;
    write(liveAssertive, text);
    speak(text, true);
  }

  /* ---------------- 焦点管理 ---------------- */
  const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),' +
    'select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

  /* 把焦点锁进容器，返回释放函数 */
  function trapFocus(root) {
    if (!root) return () => {};
    const items = Array.from(root.querySelectorAll(FOCUSABLE))
      .filter(el => el.offsetWidth || el.offsetHeight);
    if (!items.length) return () => {};

    const first = items[0];
    const last = items[items.length - 1];

    function onKey(e) {
      if (e.key !== 'Tab') return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }
    root.addEventListener('keydown', onKey);
    try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); }

    return function release() {
      root.removeEventListener('keydown', onKey);
    };
  }

  /* 记住谁打开的弹层，关闭后焦点回到它。
     程序化点击不会给元素焦点，所以要兜一层"最后一次点击的目标"。 */
  let opener = null;
  let lastPointerTarget = null;

  document.addEventListener('click', e => {
    lastPointerTarget = e.target;
  }, true);

  function markOpener(el) {
    if (el) { opener = el; return; }
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae !== document.documentElement) {
      opener = ae;
      return;
    }
    // 从点击目标往上找可聚焦的祖先
    let t = lastPointerTarget;
    while (t && t !== document.body) {
      if (t.matches && t.matches(FOCUSABLE)) { opener = t; return; }
      t = t.parentElement;
    }
    opener = null;
  }

  function restoreFocus() {
    if (opener && document.contains(opener)) {
      try { opener.focus({ preventScroll: true }); } catch (e) {}
    }
    opener = null;
  }

  /* ---------------- 快捷键 / 手势 ---------------- */
  function bindShortcuts() {
    document.addEventListener('keydown', e => {
      // Alt + R：朗读当前状态
      if (e.altKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        bus.emit('a11y:read', null);
      }
      // Alt + S：紧急求助
      if (e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        bus.emit('a11y:sos', null);
      }
    });
  }

  /* 切页播报：让用户知道自己在哪 */
  function bindViewAnnounce() {
    bus.on('view:change', name => {
      say(name, { level: 'polite', key: 'view:' + name, gap: 1200 });
    });
  }

  /* ------------------------------------------------------------
     自检：找出小于 44×44 的触控目标
     看不见的人点偏概率高，小于这个尺寸就是设计缺陷。
     注意要算上 ::after 撑出来的"隐形热区"，否则会误报。
     ------------------------------------------------------------ */
  function auditTargets() {
    const bad = [];
    document.querySelectorAll('button,a[href],[role="button"],input').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (el.closest('.sr-only')) return;

      let h = r.height, w = r.width;
      try {
        const a = getComputedStyle(el, '::after');
        const ah = parseFloat(a.height);
        const aw = parseFloat(a.width);
        if (!isNaN(ah) && a.content !== 'none') h = Math.max(h, ah);
        if (!isNaN(aw) && a.content !== 'none') w = Math.max(w, aw);
      } catch (e) {}

      if (h < 44 || w < 44) {
        bad.push({
          el: el.className || el.tagName,
          text: (el.textContent || '').trim().slice(0, 12),
          w: Math.round(w), h: Math.round(h)
        });
      }
    });
    return bad;
  }

  /* 检查所有可见文字与背景的对比度（近似：只算纯色背景） */
  function auditContrast() {
    const out = [];
    document.querySelectorAll('.screen *').forEach(el => {
      if (!el.childNodes.length) return;
      const hasText = Array.from(el.childNodes).some(n =>
        n.nodeType === 3 && n.textContent.trim().length > 1);
      if (!hasText) return;
      const cs = getComputedStyle(el);
      const fg = cs.color;
      let bg = 'rgba(0, 0, 0, 0)';
      let p = el;
      while (p && p !== document.documentElement) {
        const c = getComputedStyle(p).backgroundColor;
        if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') { bg = c; break; }
        p = p.parentElement;
      }
      const ratio = contrast(fg, bg);
      if (ratio !== null && ratio < 4.5) {
        out.push({ text: el.textContent.trim().slice(0, 14), ratio: +ratio.toFixed(2) });
      }
    });
    return out;
  }

  function parseRGB(s) {
    const m = String(s).match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
    return m ? [+m[1], +m[2], +m[3]] : null;
  }
  function lum(rgb) {
    const a = rgb.map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function contrast(fg, bg) {
    const a = parseRGB(fg), b = parseRGB(bg);
    if (!a || !b) return null;
    const l1 = lum(a), l2 = lum(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  /* ---------------- 设置 ---------------- */
  function setTts(v) {
    ttsOn = !!v;
    store.set('a11y.tts', ttsOn);
    if (!ttsOn && window.speechSynthesis) window.speechSynthesis.cancel();
  }
  function setReaderMode(v) {
    readerMode = !!v;
    store.set('a11y.reader', readerMode);
    if (readerMode && window.speechSynthesis) window.speechSynthesis.cancel();
  }

  return {
    init, say, sayNow,
    trapFocus, markOpener, restoreFocus,
    auditTargets, auditContrast,
    setTts, setReaderMode,
    get tts() { return ttsOn; },
    get reader() { return readerMode; }
  };
})();

/* ============================================================
   知途 — 落地页动效编排
   原则：
   1) 只动 opacity / translate / scale / transform，不碰尺寸，不触发重排；
   2) 首屏用固定时序，滚动区用 IntersectionObserver + 组内错峰；
   3) 系统开了「减少动态效果」就整体不启动，页面回到纯静态；
   4) 脚本挂了也不会白屏：index.html 里那段内联脚本 2.2 秒后自己摘掉 html.fx。
   5) 装饰层（纸纹 / 章节轨道 / 指针光 / 刻度）全部由脚本注入，
      没 JS 就没有它们，主内容永远可读。

   2026-11 调性回归：把几处"炫技型"动作换回常规手感 ——
   · 去掉跟随指针的自绘光标环（盖住系统指针，用户会以为光标丢了）
   · 去掉滚动时的整块 skewY（滚动中正文歪着，读起来像页面坏了）
   · 数字从"老虎机式整圈滚动"改为常规 count-up（缓出，约 1.1s）
   · 硬件格从中心放射改回左到右的普通错峰
   · 卡片去掉循环扫描线，磁吸与倾斜幅度减半
   ============================================================ */
(function () {
  'use strict';

  window.__fxReady = 1;

  var root = document.documentElement;
  var raf = window.requestAnimationFrame || function (f) { return setTimeout(f, 16); };
  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  if (reduce) {
    root.classList.remove('fx');
    return;
  }

  var hoverOK = false;
  try { hoverOK = window.matchMedia('(hover:hover) and (pointer:fine)').matches; } catch (e) {}
  var hasIO = typeof window.IntersectionObserver === 'function';

  /* ---------------- 1. 首屏标题：逐字遮罩 ---------------- */
  /* 每个汉字单独一个裁剪盒，从下方 115% 推上来。比整行推入更"编辑"，
     也更贵一点：9 个字错开 16ms，总时长约 0.6s——演示现场入场超过 1 秒会像卡住。
     给读屏留 aria-label 全文，逐字结构对辅助技术隐藏，避免逐字停顿。 */
  function splitHeroGlyphs() {
    var h1 = document.querySelector('.hero h1');
    if (!h1 || h1.getAttribute('data-split') === '1') return;

    var label = (h1.textContent || '').replace(/\s+/g, ' ').trim();
    var parts = h1.innerHTML.split(/<br\b[^>]*>/i);
    var out = '', n = 0;

    for (var i = 0; i < parts.length; i++) {
      var tmp = document.createElement('div');
      tmp.innerHTML = parts[i];

      (function walk(node) {
        for (var c = node.firstChild; c; c = c.nextSibling) {
          if (c.nodeType === 3) {
            var txt = c.nodeValue;
            var frag = document.createDocumentFragment();
            for (var k = 0; k < txt.length; k++) {
              var ch = txt.charAt(k);
              if (ch === ' ' || ch === '\u00a0' || ch === '\n') {
                frag.appendChild(document.createTextNode(ch));
                continue;
              }
              var box = document.createElement('span');
              box.className = 'fx-g';
              var inner = document.createElement('span');
              inner.className = 'fx-g-in';
              inner.textContent = ch;
              inner.style.transitionDelay = (40 + n * 16) + 'ms';
              box.appendChild(inner);
              frag.appendChild(box);
              n++;
            }
            node.replaceChild(frag, c);
          } else if (c.nodeType === 1) {
            walk(c);
          }
        }
      })(tmp);

      out += '<span class="fx-line" aria-hidden="true"><span class="fx-line-in">' +
        tmp.innerHTML + '</span></span>';
    }

    h1.innerHTML = out;
    h1.className = (h1.className ? h1.className + ' ' : '') + 'fx-glyph';
    h1.setAttribute('aria-label', label);
    h1.setAttribute('data-split', '1');
  }

  /* ---------------- 2. 首屏时序 ---------------- */
  function rise(el, delay) {
    if (!el) return;
    el.classList.add('fx-rise');
    el.style.setProperty('--d', delay + 'ms');
  }

  function heroSequence() {
    rise(document.querySelector('.hero .eyebrow'), 60);
    rise(document.querySelector('.hero .lede'), 300);
    rise(document.querySelector('.hero .hero-actions'), 390);
    rise(document.querySelector('.hero .hero-stats'), 470);
  }

  function fire() {
    /* 用 setTimeout 而不是 rAF 连打两帧：后台标签页、省电模式、打印预览里
       rAF 可能根本不跑，用 rAF 会让首屏永远停在 opacity:0 的状态。 */
    setTimeout(function () { root.classList.add('fx-ready'); }, 32);
  }

  /* ---------------- 3. 滚动揭示 ---------------- */
  var groups = [
    { sel: '.sec-head > *', step: 55 },
    { sel: '.duo-card', step: 70 },
    { sel: '.duo-list li', step: 55 },
    { sel: '.trust-card', step: 55 },
    { sel: '.trust-bar > div', step: 45 },
    { sel: '.hw-item', step: 45 },
    { sel: '.foot-in > *', step: 60 }
  ];

  /* 左到右、上到下的顺序错峰。以前按"到网格中心的距离"荡开，
     视觉上像水波，但在 3 列 × 2 行的规整表里读起来是乱的。 */
  function hwDelay(el, grid) {
    var idx = 0, kids = grid.children;
    for (var i = 0; i < kids.length; i++) { if (kids[i] === el) { idx = i; break; } }
    return Math.min(idx, 7) * 45;
  }

  function armReveal() {
    var items = [];
    var seen = new Map();   /* 错峰按"同一个父容器"算，不跨区块累积 */

    for (var g = 0; g < groups.length; g++) {
      var list = document.querySelectorAll(groups[g].sel);
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (el.classList.contains('fx-rise')) continue;

        /* 章节标题：把内容包进一层，遮罩裁内层，别裁被观察的元素本身 */
        if (el.tagName === 'H2' && el.parentNode && /sec-head/.test(el.parentNode.className || '')) {
          var cur = el.firstElementChild;
          if (!cur || !cur.classList.contains('fx-mask')) {
            el.innerHTML = '<span class="fx-mask">' + el.innerHTML + '</span>';
          }
        }

        var delay;
        if (el.classList.contains('hw-item') && el.parentNode) {
          /* 硬件格不从左上逐个点，按到中心的距离荡开，像水波 */
          delay = hwDelay(el, el.parentNode);
        } else {
          var host = el.parentNode;
          var n = seen.get(host) || 0;
          seen.set(host, n + 1);
          delay = n * groups[g].step;
        }
        el.setAttribute('data-fx', '');
        el.style.setProperty('--d', delay + 'ms');
        items.push(el);
      }
    }

    if (!hasIO) {
      for (var k = 0; k < items.length; k++) items[k].classList.add('in');
      return;
    }

    var io = new IntersectionObserver(function (entries) {
      for (var n = 0; n < entries.length; n++) {
        if (!entries[n].isIntersecting) continue;
        entries[n].target.classList.add('in');
        io.unobserve(entries[n].target);
      }
    /* 门槛放到 1% 并留 2% 提前量：元素刚露头就开始上浮，
       跟着滚动"接上"，而不是露出 14% 才突然动一下。 */
    }, { threshold: 0.01, rootMargin: '0px 0px -2% 0px' });

    for (var m = 0; m < items.length; m++) io.observe(items[m]);
  }

  /* ---------------- 3b. 区块分界线 ---------------- */
  function armSections() {
    var secs = document.querySelectorAll('.duo, .trust, .hardware');
    if (!secs.length) return;
    if (!hasIO) {
      for (var i = 0; i < secs.length; i++) secs[i].classList.add('is-seen');
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      for (var n = 0; n < entries.length; n++) {
        if (!entries[n].isIntersecting) continue;
        entries[n].target.classList.add('is-seen');
        io.unobserve(entries[n].target);
      }
    }, { threshold: 0.04 });
    for (var k = 0; k < secs.length; k++) io.observe(secs[k]);
  }

  /* ---------------- 4. 首屏数字：常规 count-up ---------------- */
  /* 以前是每个数位一列 0-9 转一圈（老虎机手感），数字会先乱跳再从 9 落回 0，
     第一眼看像出错。改成最常见的 0 → 目标值，缓出 1.1s，千位以内都读得清。
     只包住数字本身，前缀（¥）和单位（ms / 类 / 路）留在原地。 */
  var counters = [];

  function buildCounter(el) {
    var node = null;
    for (var i = 0; i < el.childNodes.length; i++) {
      if (el.childNodes[i].nodeType === 3 && /\d/.test(el.childNodes[i].nodeValue)) {
        node = el.childNodes[i];
        break;
      }
    }
    if (!node) return;

    var txt = String(node.nodeValue);
    var m = txt.match(/\d+/);
    if (!m) return;

    var pre = txt.slice(0, m.index);
    var post = txt.slice(m.index + m[0].length);
    var target = parseInt(m[0], 10);

    var frag = document.createDocumentFragment();
    if (pre) frag.appendChild(document.createTextNode(pre));

    /* 用 <b> 而不是 <span>：dt 里有一条 `dt span{font-size:10.5px}` 的单位样式，
       span 会被它命中，数字会掉到 10.5px。 */
    var num = document.createElement('b');
    num.className = 'fx-num';
    num.textContent = '0';
    frag.appendChild(num);
    if (post) frag.appendChild(document.createTextNode(post));

    node.parentNode.replaceChild(frag, node);
    counters.push({ el: num, to: target, dur: 900, delay: counters.length * 80 });
  }

  /* 建结构要趁早：首屏还在入场时就换成 0，等真正可见时不会先露真值再跳回去 */
  function buildStats() {
    var dts = document.querySelectorAll('.hero-stats dt');
    for (var i = 0; i < dts.length; i++) buildCounter(dts[i]);
  }

  function runStats() {
    if (!counters.length) return;
    var t0 = 0;
    function step(ts) {
      if (!t0) t0 = ts;
      var done = true;
      for (var n = 0; n < counters.length; n++) {
        var c = counters[n];
        var p = (ts - t0 - c.delay) / c.dur;
        if (p < 0) { done = false; continue; }
        if (p > 1) p = 1;
        var e = 1 - Math.pow(1 - p, 3);          /* easeOutCubic */
        c.el.textContent = String(Math.round(c.to * e));
        if (p < 1) done = false;
      }
      if (!done) raf(step);
    }
    raf(step);
  }


  /* ---------------- 5. 装饰层：纸纹 / 刻度 / 呼吸点 ---------------- */
  var barDot = null;

  function buildTexture() {
    var grain = document.createElement('div');
    grain.className = 'fx-grain';
    grain.setAttribute('aria-hidden', 'true');
    document.body.appendChild(grain);

    /* 进度条前端的光点 */
    barDot = document.createElement('div');
    barDot.className = 'fx-bar-dot';
    barDot.setAttribute('aria-hidden', 'true');
    document.body.appendChild(barDot);

    var radar = document.querySelector('.radar');
    if (radar) {
      var ticks = document.createElement('div');
      ticks.className = 'radar-ticks';
      ticks.setAttribute('aria-hidden', 'true');
      radar.insertBefore(ticks, radar.firstChild);
    }

    var eb = document.querySelector('.hero .eyebrow');
    if (eb) eb.classList.add('fx-live');

    /* 页脚巨字：描边字，几乎只是"纸的纹理"，滚到底时缓缓托上来 */
    var foot = document.querySelector('.foot');
    if (foot) {
      var mark = document.createElement('div');
      mark.className = 'fx-mark';
      mark.setAttribute('aria-hidden', 'true');
      mark.textContent = '知途';
      foot.appendChild(mark);
    }
  }

  /* ---------------- 6. 章节轨道（scroll spy） ---------------- */
  var RAIL = [
    { id: 'duo', n: '01', label: '三个端' },
    { id: 'trust', n: '02', label: '安全与隐私' },
    { id: 'hardware', n: '03', label: '硬件规格' }
  ];
  var rail = null, railItems = [], secTop = [], lastAct = -2;

  function buildRail() {
    var host = document.createElement('nav');
    host.className = 'fx-rail';
    host.setAttribute('aria-label', '章节导航');

    for (var i = 0; i < RAIL.length; i++) {
      var sec = document.getElementById(RAIL[i].id);
      if (!sec) continue;
      var a = document.createElement('a');
      a.href = '#' + RAIL[i].id;
      var t = document.createElement('span');
      t.className = 't';
      t.textContent = RAIL[i].n + ' ' + RAIL[i].label;
      var d = document.createElement('span');
      d.className = 'd';
      a.appendChild(t);
      a.appendChild(d);
      host.appendChild(a);
      railItems.push({ a: a, sec: sec });
    }

    if (!railItems.length) return;
    document.body.appendChild(host);
    rail = host;
  }

  /* ---------------- 6b. 导航滑动下划线 ---------------- */
  /* 一条线在各章节之间滑过去。比"每个链接自己 scaleX"更连续：
     换章时看到的是线在移动，而不是旧线消失、新线凭空长出来。 */
  var navInd = null, navIndHost = null;

  function navActive() {
    return document.querySelector('.nav-links a.on');
  }

  function moveNavInd(el) {
    if (!navInd) return;
    if (!el) { navInd.style.opacity = '0'; return; }
    navInd.style.opacity = '1';
    navInd.style.width = el.offsetWidth + 'px';
    navInd.style.transform = 'translate3d(' + el.offsetLeft + 'px,0,0)';
  }

  function buildNavInd() {
    navIndHost = document.querySelector('.nav-links');
    if (!navIndHost) return;

    navInd = document.createElement('span');
    navInd.className = 'fx-nav-ind';
    navInd.setAttribute('aria-hidden', 'true');
    navIndHost.appendChild(navInd);

    var links = navIndHost.querySelectorAll('a');
    for (var i = 0; i < links.length; i++) {
      (function (a) {
        a.addEventListener('pointerenter', function () { moveNavInd(a); });
        a.addEventListener('focus', function () { moveNavInd(a); });
      })(links[i]);
    }
    navIndHost.addEventListener('pointerleave', function () { moveNavInd(navActive()); });
  }

  /* ---------------- 7. 指针：首屏视差 + 光斑 ---------------- */
  var heroVis = document.querySelector('.hero-vis');
  var heroRadar = document.querySelector('.hero .radar');
  var heroCopy = document.querySelector('.hero-copy');
  var hero = document.querySelector('.hero');
  var hx = 0, hy = 0;

  /* 首屏视觉 = 滚动缓速下移 + 指针带来的微视差，两股力合起来算一次位移。
     雷达单独再走快一点（0.035），手杖留在 0.05，滚动时就有了前后层次，
     而不是整块图板一起平移。
     文案反向往上走一点点（0.022，封顶 22px）：左边慢上、右边慢下，
     平面才有被拉开的感觉；幅度刻意小于图板，读字时察觉不到。

     滚动值不直接抄进样式：滚轮一格就是一百多像素，照抄会让图板一格一格
     地跳，越是大屏越明显。先把目标值记下来，再由 rAF 每帧追 26% 上去，
     大约 100ms 到位——看到的是连续移动，又不会拖成橡皮筋。 */
  var heroY = -1, heroYT = 0, heroRAF = 0;

  function paintHero(y) {
    if (y > 1000) return;
    if (heroVis) {
      heroVis.style.translate = hx.toFixed(1) + 'px ' + (y * 0.05 + hy).toFixed(1) + 'px';
      if (heroRadar) heroRadar.style.translate = '0 ' + (y * 0.035).toFixed(1) + 'px';
    }
    if (heroCopy) {
      var up = y * 0.022;
      if (up > 22) up = 22;
      heroCopy.style.translate = (hx * 0.35).toFixed(1) + 'px ' + (-up).toFixed(1) + 'px';
    }
  }

  function heroTick() {
    var d = heroYT - heroY;
    if (d < 0.4 && d > -0.4) {
      heroY = heroYT;
      heroRAF = 0;
    } else {
      /* 0.40：约 6 帧（100ms）走完 95%，够抹掉滚轮的一格一跳，
         又不会拖出"图板追不上页面"的滞后感。 */
      heroY += d * 0.40;
      heroRAF = raf(heroTick);
    }
    paintHero(heroY);
  }

  function applyHero() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;
    /* 锚点跳转、回顶、刷新落在锚点：差得太远就别慢慢追，直接到位 */
    if (heroY < 0 || (y - heroY > 420 || heroY - y > 420)) {
      heroY = y;
      heroYT = y;
      heroRAF = 0;
      paintHero(y);
      return;
    }
    heroYT = y;
    if (!heroRAF) heroRAF = raf(heroTick);
  }

  var spot = null, spotX = 0, spotY = 0, spotTX = 0, spotTY = 0, spotRAF = 0;

  function spotLoop() {
    spotX += (spotTX - spotX) * 0.13;
    spotY += (spotTY - spotY) * 0.13;
    spot.style.transform = 'translate3d(' + (spotX - 280).toFixed(1) + 'px,' +
      (spotY - 280).toFixed(1) + 'px,0)';
    if (Math.abs(spotTX - spotX) > 0.4 || Math.abs(spotTY - spotY) > 0.4) {
      spotRAF = raf(spotLoop);
    } else {
      spotRAF = 0;
    }
  }

  function armPointer() {
    if (!hero || !hoverOK) return;

    var bg = document.querySelector('.hero-bg');
    if (bg) {
      spot = document.createElement('div');
      spot.className = 'fx-spot';
      spot.setAttribute('aria-hidden', 'true');
      bg.appendChild(spot);
    }

    var first = true;
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var px = (e.clientX - r.left) / r.width;
      var py = (e.clientY - r.top) / r.height;

      hx = (px - 0.5) * 8;
      hy = (py - 0.5) * 6;
      applyHero();

      if (spot) {
        spotTX = e.clientX - r.left;
        spotTY = e.clientY - r.top;
        if (first) { spotX = spotTX; spotY = spotTY; first = false; }
        if (!spot.classList.contains('on')) spot.classList.add('on');
        if (!spotRAF) spotRAF = raf(spotLoop);
      }
    }, { passive: true });

    hero.addEventListener('pointerleave', function () {
      hx = 0; hy = 0; applyHero();
      if (spot) spot.classList.remove('on');
    });
  }

  /* ---------------- 8. 按钮磁吸 ---------------- */
  function armMagnetic() {
    if (!hoverOK) return;
    var list = document.querySelectorAll('.hero-actions .btn, .nav-cta .btn-amber');

    for (var i = 0; i < list.length; i++) {
      (function (el) {
        el.classList.add('is-mag');
        if (el.classList.contains('btn-amber') && el.parentNode &&
            /hero-actions/.test(el.parentNode.className || '')) {
          el.classList.add('is-shine');
        }
        el.addEventListener('pointermove', function (e) {
          var r = el.getBoundingClientRect();
          if (!r.width || !r.height) return;
          /* 幅度只留"手指能感到"的一点点：3px 以内，肉眼不会觉得按钮在躲 */
          var dx = (e.clientX - (r.left + r.width / 2)) * 0.055;
          var dy = (e.clientY - (r.top + r.height / 2)) * 0.075;
          if (dx > 3) dx = 3; else if (dx < -3) dx = -3;
          if (dy > 2.5) dy = 2.5; else if (dy < -2.5) dy = -2.5;
          el.style.translate = dx.toFixed(2) + 'px ' + dy.toFixed(2) + 'px';
          el.style.setProperty('--mx', (px(r, e.clientX) * 100).toFixed(1) + '%');
          el.style.setProperty('--my', (py(r, e.clientY) * 100).toFixed(1) + '%');
        }, { passive: true });
        el.addEventListener('pointerleave', function () {
          el.style.translate = '0px 0px';
        });
      })(list[i]);
    }
  }

  function px(r, x) { var v = (x - r.left) / r.width; return v < 0 ? 0 : v > 1 ? 1 : v; }
  function py(r, y) { var v = (y - r.top) / r.height; return v < 0 ? 0 : v > 1 ? 1 : v; }

  /* ---------------- 9. 滚动：进度条 / 导航 / 视差 / 章节 ---------------- */
  var bar = document.createElement('div');
  bar.className = 'fx-bar';
  bar.setAttribute('aria-hidden', 'true');
  document.body.insertBefore(bar, document.body.firstChild);

  var nav = document.querySelector('.nav');
  var idxList = [];
  var idxNodes = document.querySelectorAll('.sec-idx');
  var mark = null, footTop = 0;

  function measure() {
    var y0 = window.pageYOffset || document.documentElement.scrollTop || 0;
    for (var i = 0; i < idxNodes.length; i++) {
      idxList[i] = { el: idxNodes[i], top: idxNodes[i].getBoundingClientRect().top + y0 };
    }
    secTop = [];
    for (var j = 0; j < railItems.length; j++) {
      secTop[j] = railItems[j].sec.getBoundingClientRect().top + y0;
    }
    mark = document.querySelector('.fx-mark');
    var foot = document.querySelector('.foot');
    footTop = foot ? foot.getBoundingClientRect().top + y0 : 0;

    /* 滚动高度与视口宽一并缓存：这两样每次滚动都读的话，等于每帧强制一次布局 */
    docMax = document.documentElement.scrollHeight - viewH;
    vw = document.documentElement.clientWidth || window.innerWidth || 1280;
    /* 位置变了，上一次写过的值作废，重算一次 */
    idxLast = [];
    lastP = -1; lastGrid = -1; lastMark = -1;
  }

  var viewH = window.innerHeight || 800;

  var gridLines = document.querySelector('.grid-lines');

  function syncRail(y) {
    if (!rail) return;
    rail.classList.toggle('is-live', y > 180);

    var mid = y + viewH * 0.40;
    var act = -1;
    for (var i = 0; i < secTop.length; i++) {
      if (mid >= secTop[i]) act = i;
    }
    if (act === lastAct) return;
    lastAct = act;

    for (var k = 0; k < railItems.length; k++) {
      var on = k === act;
      railItems[k].a.classList.toggle('on', on);
      if (on) railItems[k].a.setAttribute('aria-current', 'true');
      else railItems[k].a.removeAttribute('aria-current');
      railItems[k].sec.classList.toggle('is-current', on);
    }

    /* 顶部导航跟着亮：href 指向当前章节的那一条 */
    var links = document.querySelectorAll('.nav-links a');
    var navHit = null;
    for (var m = 0; m < links.length; m++) {
      var hit = act >= 0 && links[m].getAttribute('href') === '#' + RAIL[act].id;
      links[m].classList.toggle('on', hit);
      if (hit) { links[m].setAttribute('aria-current', 'true'); navHit = links[m]; }
      else links[m].removeAttribute('aria-current');
    }
    moveNavInd(navHit);
  }

  /* 上一帧写过的值：滚轮是连续的，但很多量在小数点后三位才变，
     同样的值重复写进 style 只会白白触发一次样式重算（实测一屏一次滚动
     有 400 多次 recalc，其中大半是重复值）。 */
  var lastP = -1, lastGrid = -1, lastMark = -1, idxLast = [];
  var docMax = 0, vw = window.innerWidth || 1280;

  function onScroll() {
    var y = window.pageYOffset || document.documentElement.scrollTop || 0;

    /* 进度条。滚动高度缓存起来，别每帧读 scrollHeight（那是一次强制布局）；
       但接近底部时重算一次——字体换过之后页高会变几十像素，缓存值一旧，
       滚到底进度条就差一点点铺不满。 */
    var max = docMax;
    if (max <= 0 || y > max - 60) {
      max = document.documentElement.scrollHeight - viewH;
      docMax = max;
    }
    var p = max > 0 ? y / max : 0;
    if (p > 1) p = 1;
    var pr = Math.round(p * 2000);
    if (pr !== lastP) {
      lastP = pr;
      bar.style.transform = 'scaleX(' + (pr / 2000).toFixed(4) + ')';
      /* 光点用 transform 走位，不用 left：left 每帧都会触发一次布局 */
      if (barDot) barDot.style.transform = 'translate3d(' + (p * vw).toFixed(1) + 'px,0,0)';
    }

    /* 首屏网格：比视觉主体慢半拍，形成第二层深度（幅度很小，只是不"死板"） */
    if (gridLines && y < 1300) {
      var gy = Math.round(y * 0.6);
      if (gy !== lastGrid) {
        lastGrid = gy;
        gridLines.style.transform = 'translate3d(0,' + (gy / 10).toFixed(1) + 'px,0)';
      }
    }

    /* 导航收缩 */
    if (nav) nav.classList.toggle('is-stuck', y > 40);

    /* 首屏视觉缓速下移，滚出时像被留在后面 */
    applyHero();

    /* 章节编号：越往下越上提一点，制造层次 */
    for (var i = 0; i < idxList.length; i++) {
      var o = idxList[i];
      if (!o) continue;
      var d = (y - o.top + viewH) * 0.028;
      if (d > 16) d = 16;
      if (d < -16) d = -16;
      d = Math.round(-d * 10);
      if (d !== idxLast[i]) {
        idxLast[i] = d;
        o.el.style.translate = '0 ' + (d / 10).toFixed(1) + 'px';
      }
    }

    syncRail(y);

    /* 页脚巨字：进视口后从下往上托 34px，像水印被卷起来 */
    if (mark && footTop) {
      var d2 = (y + viewH - footTop) / viewH;
      if (d2 < 0) d2 = 0; else if (d2 > 1) d2 = 1;
      var mk = Math.round((1 - d2) * 340);
      if (mk !== lastMark) {
        lastMark = mk;
        mark.style.transform = 'translateY(' + (mk / 10).toFixed(1) + 'px)';
      }
    }
  }

  var ticking = false;
  function onScrollThrottled() {
    if (ticking) return;
    ticking = true;
    raf(function () { ticking = false; onScroll(); });
  }

  /* ---------------- 10. 卡片指针倾斜 ---------------- */
  function armTilt() {
    if (!hoverOK) return;
    var cards = document.querySelectorAll('.duo-card');
    for (var i = 0; i < cards.length; i++) {
      (function (card) {
        card.addEventListener('pointermove', function (e) {
          var r = card.getBoundingClientRect();
          if (!r.width || !r.height) return;
          var qx = (e.clientX - r.left) / r.width;
          var qy = (e.clientY - r.top) / r.height;
          /* 倾斜只做 2° 左右：再大透视会显得卡片在"翻"，文字也跟着变形 */
          card.style.setProperty('--ry', ((qx - 0.5) * 2.4).toFixed(2) + 'deg');
          card.style.setProperty('--rx', ((0.5 - qy) * 1.6).toFixed(2) + 'deg');
          card.style.setProperty('--mx', (qx * 100).toFixed(1) + '%');
          card.style.setProperty('--my', (qy * 100).toFixed(1) + '%');
        });
        card.addEventListener('pointerleave', function () {
          card.style.setProperty('--ry', '0deg');
          card.style.setProperty('--rx', '0deg');
        });
      })(cards[i]);
    }
  }

  /* ---------------- 11. 卡片：图标描边重绘 ---------------- */
  /* 扫描线已去掉：一整条亮线反复从卡片上过，像没渲染完/花屏。
     只保留图标在指针进入时"重画"一遍，单次，不循环。 */
  function armCardFx() {
    var cards = document.querySelectorAll('.duo-card');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];

      /* 只有线条图形才值得重画；纯填充的图标跳过，否则会整块消失 */
      var svgs = card.querySelectorAll('svg');
      for (var v = 0; v < svgs.length; v++) {
        var svg = svgs[v];
        var inherit = svg.getAttribute('stroke');
        var shapes = svg.querySelectorAll('path, circle, rect, line, polyline, ellipse');
        for (var k = 0; k < shapes.length; k++) {
          var el = shapes[k];
          var stroke = el.getAttribute('stroke') || inherit;
          var fill = el.getAttribute('fill');
          if (!stroke || stroke === 'none') continue;
          if (fill && fill !== 'none' && !el.getAttribute('stroke')) continue;
          try { el.setAttribute('pathLength', '1'); } catch (e) { continue; }
          el.setAttribute('stroke-dasharray', '1');
          el.setAttribute('stroke-dashoffset', '0');
          el.classList.add('fx-drawable');
        }
      }
    }
  }

  /* ---------------- 启动 ---------------- */
  function start() {
    try {
      buildTexture();
      buildStats();
      splitHeroGlyphs();
      heroSequence();
      armReveal();
      armSections();
      buildRail();
      buildNavInd();
      armPointer();
      armMagnetic();
      armTilt();
      armCardFx();
      measure();
      onScroll();
      fire();
      setTimeout(runStats, 750);

      window.addEventListener('scroll', onScrollThrottled, { passive: true });
      window.addEventListener('resize', function () {
        viewH = window.innerHeight || 800;
        measure();
        moveNavInd(navActive());
        onScrollThrottled();
      }, { passive: true });
      /* 字体加载完行高会变，重新量一次章节位置 */
      window.addEventListener('load', function () {
        measure();
        moveNavInd(navActive());
        onScrollThrottled();
      });
      /* 自托管的字体常常在 load 之后才换上，行高一变章节位置就偏了。
         这里再等一次 fonts.ready，把位置与进度条重新对齐。 */
      if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
        document.fonts.ready.then(function () {
          measure();
          moveNavInd(navActive());
          onScrollThrottled();
        });
      }
    } catch (e) {
      /* 任何一步炸了，就把整层动效摘掉，宁可没动画也不能让首屏空白 */
      root.classList.remove('fx');
    }
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start);
  }
})();

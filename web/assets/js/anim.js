/* 知途 — 落地页交互动效（原生，无依赖）
   包含：进场 reveal / 导航滚动态 / 数字滚动 / 3D 卡片倾斜 /
         磁吸按钮 / Hero 粒子星座 / 背景视差
   约束：无 JS 时内容照常可见；prefers-reduced-motion 与移动端自动降级。 */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('js-anim');

  var mqReduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var mqMobile = window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;
  var mqTouch  = window.matchMedia ? window.matchMedia('(hover: none)') : null;
  var reduce   = !!(mqReduce && mqReduce.matches);
  var isMobile = !!(mqMobile && mqMobile.matches);
  var isTouch  = !!(mqTouch && mqTouch.matches);

  /* ---------- 1. 进场 reveal ---------- */
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && reveals.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('is-visible'); });
  }

  /* ---------- 2. 导航滚动态（>80px 毛玻璃） ---------- */
  var nav = document.querySelector('.nav');
  if (nav) {
    var onNav = function () {
      if (window.scrollY > 80) nav.classList.add('scrolled');
      else nav.classList.remove('scrolled');
    };
    onNav();
    window.addEventListener('scroll', onNav, { passive: true });
  }

  /* ---------- 3. 数字滚动（进入视口触发，1.5s ease-out，单位延迟） ---------- */
  (function countUp() {
    var box = document.querySelector('.hero-stats');
    if (!box) return;
    var vals = box.querySelectorAll('.stat-val');
    if (!vals.length || reduce) return; // 减少动态：保留 HTML 里的最终值

    var done = false;
    function run() {
      if (done) return; done = true;
      vals.forEach(function (el) {
        var dt = el.closest('dt');
        var to = parseInt(el.getAttribute('data-to'), 10) || 0;
        if (dt) dt.classList.add('counting');
        var dur = 1500;
        var delay = Math.random() * 200;   // 0-200ms 随机错落
        var t0 = null;
        el.textContent = '0';
        function step(now) {
          if (t0 === null) t0 = now + delay;
          var p = Math.max(0, Math.min(1, (now - t0) / dur));
          var eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
          el.textContent = String(Math.round(to * eased));
          if (p < 1) {
            requestAnimationFrame(step);
          } else {
            el.textContent = String(to);
            if (dt) dt.classList.remove('counting'); // 单位淡入
          }
        }
        requestAnimationFrame(step);
      });
    }

    if ('IntersectionObserver' in window) {
      var co = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) { if (e.isIntersecting) { run(); co.disconnect(); } });
      }, { threshold: 0.4 });
      co.observe(box);
    } else { run(); }
  })();

  /* ---------- 4. 三端卡片 3D 倾斜 + 边框流光跟随 ---------- */
  if (!reduce && !isTouch && !isMobile) {
    document.querySelectorAll('.duo-card').forEach(function (card) {
      var raf = null;
      card.addEventListener('mousemove', function (e) {
        var r = card.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width;
        var py = (e.clientY - r.top) / r.height;
        var rx = (0.5 - py) * 8;   // 最大 8 度
        var ry = (px - 0.5) * 8;
        if (raf) cancelAnimationFrame(raf);
        raf = requestAnimationFrame(function () {
          card.style.transform = 'perspective(1000px) rotateX(' + rx.toFixed(2) +
            'deg) rotateY(' + ry.toFixed(2) + 'deg) translateY(-3px)';
          card.style.setProperty('--mx', (px * 100).toFixed(1) + '%');
          card.style.setProperty('--my', (py * 100).toFixed(1) + '%');
        });
      });
      card.addEventListener('mouseleave', function () {
        if (raf) cancelAnimationFrame(raf);
        card.style.transform = '';
      });
    });
  }

  /* ---------- 5. 磁吸按钮（仅桌面端导航 CTA） ---------- */
  if (!reduce && !isTouch && !isMobile) {
    document.querySelectorAll('.nav-cta .btn').forEach(function (btn) {
      btn.addEventListener('mousemove', function (e) {
        var r = btn.getBoundingClientRect();
        var dx = (e.clientX - (r.left + r.width / 2)) / r.width;
        var dy = (e.clientY - (r.top + r.height / 2)) / r.height;
        btn.style.transform = 'translate(' + (dx * 3).toFixed(1) + 'px,' +
          (dy * 3).toFixed(1) + 'px) scale(1.05)';
      });
      btn.addEventListener('mouseleave', function () { btn.style.transform = ''; });
    });
  }

  /* ---------- 6. 背景视差（glow / grid 用 translate 属性，与动画的 transform 不冲突） ---------- */
  if (!reduce) {
    var pGrid = document.querySelector('.hero-bg .grid-lines');
    var pGlows = document.querySelectorAll('.hero-bg .glow');
    var onPar = function () {
      var y = window.scrollY;
      if (pGrid) pGrid.style.translate = '0 ' + (y * 0.18).toFixed(1) + 'px';
      pGlows.forEach(function (g, i) {
        g.style.translate = '0 ' + (y * 0.1 * (i ? -1 : 1)).toFixed(1) + 'px';
      });
    };
    window.addEventListener('scroll', onPar, { passive: true });
    onPar();
  }

  /* ---------- 7. Hero 粒子星座（Canvas，移动端不启动） ---------- */
  (function particles() {
    if (reduce || isMobile) return;
    var canvas = document.querySelector('.hero-particles');
    if (!canvas || !canvas.getContext) return;
    var host = canvas.parentElement;
    var ctx = canvas.getContext('2d');
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W = 0, H = 0, pts = [], raf = null, visible = true;
    var mouse = { x: -9999, y: -9999 };

    function init() {
      var r = host.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = Math.round(Math.min(80, Math.max(46, (W * H) / 24000)));
      pts = [];
      for (var i = 0; i < n; i++) {
        pts.push({
          x: Math.random() * W,
          y: Math.random() * H,
          vx: (Math.random() - 0.5) * 0.24,
          vy: (Math.random() - 0.5) * 0.24,
          r: 1.4 + Math.random() * 1.6
        });
      }
    }

    function frame() {
      ctx.clearRect(0, 0, W, H);
      var i, j, a, b, dx, dy, d2, d, o;
      for (i = 0; i < pts.length; i++) {
        a = pts[i];
        for (j = i + 1; j < pts.length; j++) {
          b = pts[j];
          dx = a.x - b.x; dy = a.y - b.y; d2 = dx * dx + dy * dy;
          if (d2 < 14400) { // 120px 内连线
            o = (1 - Math.sqrt(d2) / 120) * 0.14;
            ctx.strokeStyle = 'rgba(20,19,15,' + o.toFixed(3) + ')';
            ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }
      for (i = 0; i < pts.length; i++) {
        a = pts[i];
        a.x += a.vx; a.y += a.vy;
        if (a.x < 0 || a.x > W) a.vx *= -1;
        if (a.y < 0 || a.y > H) a.vy *= -1;

        // 鼠标 150px 内的视差偏移（只影响绘制，不改粒子状态）
        var ox = 0, oy = 0;
        dx = a.x - mouse.x; dy = a.y - mouse.y;
        d = Math.sqrt(dx * dx + dy * dy);
        if (d < 150 && d > 0.01) {
          var f = (1 - d / 150) * 9;
          ox = dx / d * f; oy = dy / d * f;
        }
        ctx.beginPath();
        ctx.arc(a.x + ox, a.y + oy, a.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(180,86,46,0.20)';
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }

    function start() { if (!raf && visible) raf = requestAnimationFrame(frame); }
    function stop() { if (raf) { cancelAnimationFrame(raf); raf = null; } }

    init();
    start();

    window.addEventListener('mousemove', function (e) {
      var r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
    }, { passive: true });
    window.addEventListener('mouseout', function () { mouse.x = mouse.y = -9999; });

    var rt = null;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { stop(); init(); start(); }, 200);
    });

    // 离开视口暂停，省电
    if ('IntersectionObserver' in window) {
      var vo = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          visible = en.isIntersecting;
          if (visible) start(); else stop();
        });
      }, { threshold: 0 });
      vo.observe(host);
    }
  })();
})();

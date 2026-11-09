/* ============================================================
   知途 · 功能补全模块（按页面自动挂载）
   ------------------------------------------------------------
   1) 使用者端 / 家属端：YOLOv8n 四类场景识别结果展示
   2) 使用者端：台阶/坑洞显式警示条
   3) 家属端：接收 SOS 联动（告警横幅 + 语音播报 + 位置）
   4) connect.html：接入方式配置化
   数据全部来自 core.js 的 Sim 帧，不改现有业务逻辑。
   ============================================================ */
(function () {
  'use strict';
  if (!window.ZT || !window.ZT.Sim) return;
  var ZT = window.ZT, Sim = ZT.Sim, bus = ZT.bus, store = ZT.store;
  var AI = ZT.AI_CLASSES || [
    { key: 'wall', name: '墙体' }, { key: 'person', name: '行人' },
    { key: 'stair', name: '台阶' }, { key: 'door', name: '门/通道' }
  ];
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); };

  /* ---------------- 1) AI 识别结果卡片 ---------------- */
  function buildAICard() {
    var card = document.createElement('section');
    card.className = 'ai-card';
    card.setAttribute('aria-label', 'AI 场景识别结果');
    card.innerHTML =
      '<div class="ai-head"><b>YOLOv8n 场景识别</b><em>端侧视觉推理 · 4 分类</em></div>' +
      '<div class="ai-top"><span class="tag">TOP 1</span><span class="name" id="aiTopName">—</span>' +
      '<span class="conf" id="aiTopConf">—</span></div>' +
      '<div id="aiBars"></div>' +
      '<div class="ai-row"><span></span><span></span><span></span></div>' +
      '<div class="ai-row" style="grid-column:1/-1;color:var(--tx-4);font-size:11px">' +
      '识别结果用于辅助判断，不替代超声波测距</div>';
    return card;
  }

  function mountAI(anchor) {
    if (!anchor || $('#aiTopName')) return;
    var card = buildAICard();
    anchor.parentNode.insertBefore(card, anchor.nextSibling);
    var bars = $('#aiBars');
    var html = '';
    AI.forEach(function (c) {
      html += '<div class="ai-row" data-k="' + c.key + '"><span>' + esc(c.name) + '</span>' +
        '<span class="bar"><i style="width:0%"></i></span><span class="pct">0%</span></div>';
    });
    bars.innerHTML = html;
  }

  function paintAI(f) {
    var ai = f.ai;
    if (!ai || !$('#aiTopName')) return;
    var top = AI.reduce(function (a, b) { return (ai[b.key] || 0) > (ai[a.key] || 0) ? b : a; }, AI[0]);
    $('#aiTopName').textContent = top.name;
    $('#aiTopConf').textContent = Math.round((ai[top.key] || 0) * 100) + '% 置信度';
    AI.forEach(function (c) {
      var row = $('.ai-row[data-k="' + c.key + '"]');
      if (!row) return;
      var v = Math.round((ai[c.key] || 0) * 100);
      row.querySelector('.bar i').style.width = v + '%';
      row.querySelector('.pct').textContent = v + '%';
      row.classList.toggle('is-top', c.key === top.key);
    });
  }

  /* ---------------- 2) 台阶/坑洞警示条 ---------------- */
  function mountStep(anchor) {
    if (!anchor || $('#stepAlert')) return;
    var el = document.createElement('div');
    el.className = 'step-alert';
    el.id = 'stepAlert';
    el.setAttribute('role', 'alert');
    el.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
      '<path d="M12 3 2 20h20L12 3z"/><path d="M12 9v5M12 17.5v.5"/></svg>' +
      '<div><span id="stepTitle">注意脚下 · 台阶或坑洞</span><small id="stepSub">地面距离突变，请停下用杖尖探路</small></div>';
    anchor.parentNode.insertBefore(el, anchor.nextSibling);
  }

  function paintStep(f) {
    var el = $('#stepAlert');
    if (!el) return;
    var T = f.thr || {}, down = f.down;
    var hot = down !== null && down !== undefined && typeof T.down === 'number' && down > T.down;
    el.classList.toggle('on', !!hot);
    if (hot) {
      $('#stepTitle').textContent = '注意脚下 · 台阶或坑洞';
      $('#stepSub').textContent = '朝下探头读数 ' + Math.round(down) + ' cm（阈值 ' + Math.round(T.down) + ' cm），请停下用杖尖探路';
    }
  }

  /* ---------------- 3) 家属端 SOS 联动 ---------------- */
  function mountGuardianSOS() {
    var main = $('#gMain');
    if (!main || $('#sosBanner')) return;
    var el = document.createElement('div');
    el.className = 'sos-banner';
    el.id = 'sosBanner';
    el.setAttribute('role', 'alert');
    el.innerHTML = '<h3 id="sosTitle">收到紧急求助</h3>' +
      '<p id="sosDesc">—</p>' +
      '<button class="xp-btn primary" id="sosCall">呼叫使用者</button>' +
      '<button class="xp-btn" id="sosAck">知道了</button>';
    main.insertBefore(el, main.firstChild);

    $('#sosCall').addEventListener('click', function () {
      if (ZT.audio) ZT.audio.speak('正在呼叫使用者');
      var a = document.createElement('a');
      a.href = 'tel:13800000000';
      a.style.display = 'none';
      document.body.appendChild(a); a.click(); a.remove();
    });
    $('#sosAck').addEventListener('click', function () {
      el.classList.remove('on');
      if (window.ZTSOS) ZTSOS.ack();
    });
  }

  function renderSOS(evt) {
    var el = $('#sosBanner');
    if (!el) return;
    if (!evt || evt.type === 'ack' || evt.type === 'cancel') {
      el.classList.remove('on');
      if (evt && evt.type === 'cancel' && ZT.audio) ZT.audio.speak('求助已取消');
      return;
    }
    if (evt.type !== 'fire') return;
    $('#sosTitle').textContent = '收到紧急求助 · ' + esc(evt.name || '使用者');
    var t = new Date(evt.ts || Date.now());
    $('#sosDesc').textContent = (evt.note || '紧急求助') + '　·　' + esc(evt.place || '位置未知') +
      '　·　' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2) +
      '　·　坐标 ' + (evt.lat || 0).toFixed(4) + ', ' + (evt.lng || 0).toFixed(4);
    el.classList.add('on');
    if (ZT.audio) ZT.audio.speak('收到紧急求助，' + (evt.place || '请注意查看位置'));
    if (navigator.vibrate) { try { navigator.vibrate([200, 100, 200]); } catch (e) {} }
    // 同步进家属端的事件记录
    bus.emit('sim:event', { kind: 'sos', label: '收到紧急求助', level: 'danger' });
  }

  /* ---------------- 4) 接入配置化 ---------------- */
  function mountConfig() {
    var host = $('#cfgHost');
    if (!host) return;
    var KEY_WS = 'link.ws', KEY_MODE = 'link.mode';
    var input = $('#cfgWs'), btn = $('#cfgSave'), status = $('#cfgStatus');
    if (!input || !btn) return;
    input.value = store.get(KEY_WS, 'ws://192.168.4.1:81/');

    function say(txt, cls) { if (status) { status.textContent = txt; status.className = 'cfg-status ' + (cls || ''); } }
    function save() {
      var v = input.value.trim();
      if (v && !/^wss?:\/\//i.test(v)) { say('地址要以 ws:// 或 wss:// 开头', 'err'); return false; }
      store.set(KEY_WS, v || 'ws://192.168.4.1:81/');
      say('已保存：' + store.get(KEY_WS), 'ok');
      bus.emit('link:config', { ws: store.get(KEY_WS) });
      return true;
    }
    btn.addEventListener('click', save);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); save(); } });

    Array.prototype.forEach.call(document.querySelectorAll('.cfg-presets button'), function (b) {
      b.addEventListener('click', function () {
        input.value = b.dataset.url;
        save();
      });
    });

    var mode = $('#cfgMode');
    if (mode) {
      mode.value = store.get(KEY_MODE, 'sim');
      mode.addEventListener('change', function () {
        store.set(KEY_MODE, mode.value);
        if (mode.value === 'sim') { Sim.goSim(); say('已切换到模拟数据源（无需硬件）', 'ok'); }
        else { say('已选择' + (mode.value === 'ws' ? ' WiFi WebSocket' : '串口/蓝牙') + '，去下方点连接按钮', 'ok'); }
        bus.emit('link:mode', mode.value);
      });
    }
  }

  /* ---------------- 按页面挂载 ---------------- */
  function boot() {
    var path = location.pathname.split('/').pop() || 'index.html';

    if (path === 'user.html') {
      // 台阶条紧跟状态卡（危险提示要显眼），AI 卡片放在读数列表之后，
      // 不能插在「传感器读数」标题后面，否则会把读数列表挤下去。
      mountStep($('#statusHero'));
      mountAI($('.read-list'));
      Sim.warmup && Sim.warmup(1);
      Sim.onFrame(function (f) { paintAI(f); paintStep(f); });
      paintAI(Sim.snapshot());
      paintStep(Sim.snapshot());
    }

    if (path === 'guardian.html') {
      var health = $('#hHealth');
      mountAI(health && health.parentNode);
      Sim.onFrame(paintAI);
      paintAI(Sim.snapshot());
      mountGuardianSOS();
      if (window.ZTSOS) {
        ZTSOS.on(renderSOS);
        renderSOS(ZTSOS.current());
      }
    }

    if (path === 'connect.html') mountConfig();
    if (path === 'admin.html' || path === 'live.html') {
      Sim.warmup && Sim.warmup(60);
      Sim.start && Sim.start();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

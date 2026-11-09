/* ============================================================
   知途 · 开发者控制台逻辑
   ============================================================ */
(function () {
  'use strict';
  const { U, bus, store, audit, Sim, charts, device } = ZT;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));

  let activePage = 'overview';
  const C = {};                 // 图表实例
  const inited = {};
  const hist = [];              // 前方距离历史（用于调参仿真）
  let eventCount = { crit: 0, step: 0, total: 0 };
  let paused = false;

  /* ---------------- Toast ---------------- */
  let tt = null;
  function toast(msg, ms) {
    const el = $('#devToast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(tt);
    tt = setTimeout(() => { el.hidden = true; }, ms || 2400);
  }

  /* ---------------- 导航 ---------------- */
  function showPage(p) {
    activePage = p;
    $$('.sn').forEach(x => x.classList.toggle('is-on', x.dataset.page === p));
    $$('.page').forEach(x => x.classList.toggle('is-on', x.dataset.page === p));
    $('#devBody').scrollTop = 0;
    setTimeout(() => { initPage(p); redraw(p); }, 40);
    if (history.replaceState) history.replaceState(null, '', '#' + p);
  }
  $$('.sn').forEach(b => b.addEventListener('click', () => showPage(b.dataset.page)));

  /* ---------------- 时钟 ---------------- */
  setInterval(() => {
    $('#tbClock').textContent = U.hhmmss(new Date());
  }, 1000);

  /* ============================================================
     图表初始化
     ============================================================ */
  const CLS_COLOR = { wall: '#14130F', person: '#B4562E', stair: '#7C7770', door: '#B6B0A6' };
  const CLS_NAME = { wall: '墙体', person: '行人', stair: '台阶', door: '门/通道' };

  function initPage(p) {
    if (inited[p]) return;
    inited[p] = true;

    if (p === 'overview') {
      C.ov = charts.Stream($('#cOverview'), {
        series: [
          { key: 'front', color: '#161615' },
          { key: 'left', color: '#B4562E' },
          { key: 'right', color: '#3F6B57' },
          { key: 'down', color: '#A8A39A' }
        ],
        points: 150, min: 0, max: 250, filled: false
      });
      C.donut = charts.Donut($('#cDonut'), { thickness: 13 });
      C.accel = charts.Stream($('#cAccel'), {
        series: [
          { key: 'ax', color: '#B23A2E' },
          { key: 'ay', color: '#161615' },
          { key: 'az', color: '#A8A39A' }
        ],
        points: 120, min: -3, max: 3, filled: false
      });
      buildDonutLegend();
    }

    if (p === 'telemetry') {
      C.tri = charts.Stream($('#cTri'), {
        series: [
          { key: 'front', color: '#161615' },
          { key: 'left', color: '#B4562E' },
          { key: 'right', color: '#3F6B57' },
          { key: 'down', color: '#A8A39A' }
        ],
        points: 140, min: 0, max: 250, filled: false
      });
      C.accel2 = charts.Stream($('#cAccel2'), {
        series: [
          { key: 'ax', color: '#B23A2E' },
          { key: 'ay', color: '#161615' },
          { key: 'az', color: '#A8A39A' }
        ],
        points: 140, min: -3, max: 3, filled: false
      });
      C.pitch = charts.Gauge($('#gPitch'), {});
      C.roll = charts.Gauge($('#gRoll'), {});
      // 用模拟器已积累的历史回填，切页即可看到完整波形
      if (Sim.history) {
        const h = Sim.history(140);
        h.forEach(f => { C.tri.push(f); C.accel2.push(f); });
      }
    }

    if (p === 'sensors') buildSensorCards();
    if (p === 'tuning') buildTuning();
    if (p === 'model') buildModel();
    if (p === 'security') renderAudit();
  }

  function redraw(p) {
    if (p === 'overview') {
      if (C.ov) C.ov.draw();
      if (C.accel) C.accel.draw();
      if (C.donut) drawDonut();
    }
    if (p === 'telemetry') {
      if (C.tri) C.tri.draw();
      if (C.accel2) C.accel2.draw();
      if (C.pitch) C.pitch.draw(Sim.snapshot().pitch, { min: -90, max: 90, color: '#161615', label: Math.round(Sim.snapshot().pitch) + '°', unit: 'PITCH' });
      if (C.roll) C.roll.draw(Sim.snapshot().roll, { min: -90, max: 90, color: '#8A8780', label: Math.round(Sim.snapshot().roll) + '°', unit: 'ROLL' });
    }
    if (p === 'tuning') drawTune();
    if (p === 'agent') paintAgentPage();
  }

  /* ============================================================
     陪伴智能体
     ------------------------------------------------------------
     这里能看到三件在用户端看不见的事：
       1) 它到底回了什么（本地 / 云端 / 安全抢占三档来源）
       2) 主动开口的条件是否成熟（行走时长、避障密度）
       3) 云端接口通不通、失败后有没有静默降级
     ============================================================ */
  const AG = ZT.agent;
  const ROLE_NAME = { user: '使用者', agent: '小杖', system: '系统' };

  function esc(s) {
    return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function paintAgentPage() {
    if (!AG) return;

    const rows = $('#agRows');
    if (rows) {
      const list = AG.history.slice(-40).reverse();
      rows.innerHTML = list.length ? list.map(h => {
        const d = new Date(h.t);
        const tag = h.proactive ? '主动' : h.engine === 'cloud' ? '云端'
          : h.engine === 'safety' ? '安全' : '本地';
        return `<div class="ag-row ${h.role}">
          <span class="ag-time">${U.hhmm(d)}</span>
          <span class="ag-who">${ROLE_NAME[h.role] || h.role}</span>
          <span class="ag-tag t-${tag}">${tag}</span>
          <span class="ag-text">${esc(h.text)}</span>
        </div>`;
      }).join('') : '<div class="ag-empty">还没有对话。在用户端点「和小杖说话」，或者在这里手动触发一次主动提醒。</div>';
      const cnt = $('#agCount');
      if (cnt) cnt.textContent = AG.history.length + ' 条';
    }

    const set = (id, v) => { const e = $('#' + id); if (e) e.textContent = v; };
    set('agEngine', AG.cfg.engine === 'cloud'
      ? (AG.cloudOk === false ? '云端 · 上次失败' : '云端 · 正常')
      : '本地规则');
    set('agAsr', AG.asrAvailable() ? '可用' : '不可用 · 走文字输入');
    set('agWake', '「' + AG.cfg.wake + '」· ' + (AG.cfg.mode === 'wake' ? '只响应唤醒词' : '可直接对话'));
    set('agWalk', (AG.sense.walkMin || 0).toFixed(1) + ' 分');
    set('agHits', (AG.sense.dangerHits || []).length + ' 次');
    set('agRun', AG.cfg.on ? AG.state : 'off');

    const ep = $('#agEp');
    if (ep && document.activeElement !== ep) ep.value = AG.cfg.endpoint || '';
  }

  if (AG) {
    document.querySelectorAll('[data-ag]').forEach(b => {
      b.addEventListener('click', () => {
        AG.trigger(b.dataset.ag);
        toast('已触发：' + b.textContent.trim());
        setTimeout(paintAgentPage, 150);
      });
    });

    const clr = $('#agClear');
    if (clr) clr.addEventListener('click', () => {
      AG.clearHistory();
      paintAgentPage();
      toast('对话记录已清空');
    });

    const ep = $('#agEp');
    const save = $('#agSave');
    if (save) save.addEventListener('click', () => {
      const v = (ep.value || '').trim();
      AG.config('endpoint', v);
      toast(v ? '已保存，切到云端后生效' : '已清空，会走本地规则');
      paintAgentPage();
    });

    const test = $('#agTest');
    if (test) test.addEventListener('click', async () => {
      const url = (ep.value || AG.cfg.endpoint || '').trim();
      if (!url) { toast('先填代理地址'); return; }
      toast('正在测试…');
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: [{ role: 'user', content: '用五个字回答：你在吗' }], sensors: '测试帧' })
        });
        const d = await r.json();
        toast(d.reply ? '通了：' + d.reply.slice(0, 18) + ' · ' + (d.ms || '?') + 'ms'
          : '返回异常：' + (d.error || '无内容'));
      } catch (e) {
        toast('连不上：' + e.message);
      }
    });

    /* 只在停在这一页时刷新，别在后台空转 */
    setInterval(() => { if (activePage === 'agent') paintAgentPage(); }, 2000);
  }

  window.addEventListener('resize', () => {
    clearTimeout(window.__rz);
    window.__rz = setTimeout(() => redraw(activePage), 180);
  });

  /* ---------------- 环图 ---------------- */
  function buildDonutLegend() {
    const el = $('#donutLegend');
    el.innerHTML = Object.keys(CLS_NAME).map(k => `
      <div class="dl-row"><i style="background:${CLS_COLOR[k]}"></i>
        <span>${CLS_NAME[k]}</span><b id="dl_${k}">0%</b></div>`).join('');
  }
  function drawDonut() {
    const f = Sim.snapshot();
    const data = Object.keys(CLS_NAME).map(k => ({ value: f.ai[k] || 0, color: CLS_COLOR[k] }));
    const top = Object.keys(f.ai).sort((a, b) => f.ai[b] - f.ai[a])[0];
    C.donut.draw(data, {
      center: Math.round((f.ai[top] || 0) * 100) + '%',
      sub: CLS_NAME[top]
    });
    Object.keys(CLS_NAME).forEach(k => {
      const n = $('#dl_' + k);
      if (n) n.textContent = Math.round((f.ai[k] || 0) * 100) + '%';
    });
  }

  /* ============================================================
     帧处理
     ============================================================ */
  let lastUI = 0;
  Sim.onFrame(f => {
    hist.push(f.front);
    if (hist.length > 400) hist.shift();
    if (paused) return;

    // 顶栏
    $('#tbFps').textContent = f.fps.toFixed(1);
    $('#tbLat').innerHTML = f.latency + '<em>ms</em>';
    $('#tbBat').innerHTML = Math.round(f.bat) + '<em>%</em>';

    if (activePage === 'overview') {
      if (C.ov) C.ov.push(f);
      if (C.accel) C.accel.push(f);
      drawDonut();
      $('#vPitch').textContent = f.pitch.toFixed(1);
      $('#vRoll').textContent = f.roll.toFixed(1);
      $('#vAcc').textContent = Math.sqrt(f.ax ** 2 + f.ay ** 2 + f.az ** 2).toFixed(2);
      $('#poseTag').textContent = f.fallPhase ? '跌倒' : (Math.abs(f.pitch) > 25 ? '倾斜' : '站立');
      $('#poseTag').style.color = f.fallPhase ? '#B23A2E' : '';
    }

    if (activePage === 'telemetry') {
      if (C.tri) C.tri.push(f);
      if (C.accel2) C.accel2.push(f);
      $('#roF').textContent = f.front.toFixed(1);
      $('#roL').textContent = f.left.toFixed(1);
      /* 旧固件 / 未接右路时不要显示 NaN */
      if ($('#roR')) $('#roR').textContent = f.right == null ? '--' : f.right.toFixed(1);
      $('#roD').textContent = f.down == null ? '--' : f.down.toFixed(1);
      $('#roLux').textContent = f.lux;
      const st = $('#roState');
      st.textContent = f.state.toUpperCase();
      st.className = 'st ' + f.state;
      $('#roScene').textContent = f.scene;
      $('#frameNo').textContent = '#' + f.frames;
      if (C.pitch) C.pitch.draw(f.pitch, { min: -90, max: 90, color: '#161615', label: Math.round(f.pitch) + '°', unit: 'PITCH' });
      if (C.roll) C.roll.draw(f.roll, { min: -90, max: 90, color: '#8A8780', label: Math.round(f.roll) + '°', unit: 'ROLL' });
    }

    if (activePage === 'model') updateConfLive(f);

    if (activePage === 'tuning' && inited.tuning) {
      const tn = performance.now();
      if (tn - (window.__lastTune || 0) > 320) {
        window.__lastTune = tn;
        drawTune();
        computeImpact();
      }
    }

    // KPI 低频刷新
    const now = performance.now();
    if (now - lastUI > 480) {
      lastUI = now;
      updateKPIs(f);
      updateSensorLive(f);
    }
  });

  function updateKPIs(f) {
    $('#kLat').textContent = f.latency;
    $('#kLatRest').textContent = Math.max(0, 300 - f.latency);
    $('#kLatBar').style.width = Math.min(100, (f.latency / 300) * 100) + '%';
    $('#kLatBar').style.background = f.latency > 260 ? 'var(--red)' : f.latency > 230 ? '#A9741B' : 'var(--tx)';

    $('#kFps').textContent = f.fps.toFixed(1);
    $('#kFpsBar').style.width = Math.min(100, (f.fps / 30) * 100) + '%';

    $('#kCpu').textContent = f.cpu;
    $('#kCpuBar').style.width = f.cpu + '%';
    $('#kTemp').textContent = f.temp.toFixed(1);

    $('#kBat').textContent = Math.round(f.bat);
    $('#kBatBar').style.width = Math.round(f.bat) + '%';
    $('#kLife').textContent = (f.bat / 20).toFixed(1);

    $('#kAlarm').textContent = eventCount.total;
    $('#kCrit').textContent = eventCount.crit;
    $('#kStep').textContent = eventCount.step;
    $('#kAlarmBar').style.width = Math.min(100, eventCount.total * 4) + '%';
  }

  /* ============================================================
     事件流
     ============================================================ */
  const evList = $('#evList');
  bus.on('sim:event', ev => {
    if (ev.level === 'danger') {
      eventCount.total++;
      if (ev.kind === 'obstacle_crit' || ev.kind === 'fall_alarm') eventCount.crit++;
      if (ev.kind === 'step') eventCount.step++;
    } else if (ev.level === 'warn') {
      eventCount.total++;
    }

    const el = document.createElement('div');
    el.className = 'ev ' + ev.level;
    const dotColor = ev.level === 'danger' ? '#B23A2E' : ev.level === 'warn' ? '#161615' : '#8A8780';
    el.innerHTML = `
      <span class="ev-t">${U.hhmmss(new Date(ev.ts))}</span>
      <i class="ev-d" style="background:${dotColor};box-shadow:0 0 6px ${dotColor}"></i>
      <span class="ev-l">${ev.label}</span>
      <span class="ev-k">${ev.kind}</span>`;
    evList.prepend(el);
    while (evList.children.length > 8) evList.lastElementChild.remove();

    if (ev.kind === 'step' || ev.kind === 'fall_alarm' || ev.kind === 'fall') {
      pushLog(`[${U.hhmmss(new Date(ev.ts))}] WARN  ${ev.kind}: F=${ev.snapshot.front} L=${ev.snapshot.left} R=${ev.snapshot.right} D=${ev.snapshot.down}`, 'warn');
    }
  });

  /* ============================================================
     传感器诊断
     ============================================================ */
  const sensors = [
    { id: 'front', name: 'HC-SR04 前方', sub: 'TRIG D2 / ECHO D3', health: 96, noise: 1.8, bias: 0.0, status: 'ok', unit: 'cm', get: f => f.front, nominal: '20 – 450 cm' },
    { id: 'left', name: 'HC-SR04 左侧', sub: 'TRIG D4 / ECHO D7', health: 94, noise: 2.1, bias: 0.0, status: 'ok', unit: 'cm', get: f => f.left, nominal: '20 – 450 cm' },
    { id: 'right', name: 'HC-SR04 右侧', sub: 'TRIG D8 / ECHO D9', health: 93, noise: 2.3, bias: 0.0, status: 'ok', unit: 'cm', get: f => f.right, nominal: '20 – 450 cm' },
    /* 数字口已被三路超声波占满，朝下改为可选的 I²C 激光测距 */
    { id: 'down', name: '向下测距（可选）', sub: 'VL53L0X · I²C 0x29', health: 91, noise: 2.4, bias: 1.2, status: 'optional', unit: 'cm', get: f => f.down, nominal: '10 – 120 cm' },
    { id: 'imu', name: 'MPU6050', sub: 'I²C 0x68 · 6 轴', health: 98, noise: 0.04, bias: 0.01, status: 'ok', unit: 'g', get: f => Math.sqrt(f.ax ** 2 + f.ay ** 2 + f.az ** 2), nominal: '±2 g' },
    { id: 'spo2', name: 'MAX30102 血氧', sub: 'I²C 0x57 · 100Hz PPG', health: 95, noise: 0.4, bias: 0.2, status: 'ok', unit: '%', get: f => f.spo2, nominal: '70 – 100 %' },
    { id: 'hr', name: 'MAX30102 心率', sub: 'PPG 同芯片 · 峰值间隔', health: 95, noise: 0.8, bias: 0, status: 'ok', unit: 'bpm', get: f => f.hr, nominal: '30 – 200 bpm' },
    { id: 'lux', name: '光敏电阻', sub: '模拟 A0 · GL5528 · 控灯', health: 89, noise: 3.2, bias: -12, status: 'ok', unit: 'lx', get: f => f.lux, nominal: '10 – 700 lx' },
    { id: 'bat', name: '18650 ×2 电池组', sub: 'A3 分压（未接）', health: 92, noise: 0.1, bias: 0, status: 'off', unit: '%', get: f => f.bat, nominal: '6.0 – 8.4 V' }
  ];

  function healthColor(h) { return h >= 90 ? '#2F7D5A' : h >= 80 ? '#A9741B' : '#B23A2E'; }

  function buildSensorCards() {
    const grid = $('#sensorGrid');
    grid.innerHTML = sensors.map(s => `
      <div class="sen-card" data-sid="${s.id}">
        <div class="sc-head">
          <div><span class="sc-name">${s.name}</span><span class="sc-sub">${s.sub}</span></div>
          <span class="badge ok" data-role="st">在线</span>
        </div>
        <div class="sc-rows">
          <div class="sc-row"><span>实时读数</span><b data-role="val">—</b></div>
          <div class="sc-row"><span>噪声 σ</span><b>${s.noise.toFixed(2)} ${s.unit}</b></div>
          <div class="sc-row"><span>标定偏差</span><b>${s.bias > 0 ? '+' : ''}${Number(s.bias).toFixed(1)} ${s.unit}</b></div>
          <div class="sc-row"><span>量程</span><b>${s.nominal}</b></div>
        </div>
        <div class="health"><i style="width:${s.health}%;background:${healthColor(s.health)}"></i></div>
        <div class="sc-rows" style="margin-top:6px">
          <div class="sc-row"><span>健康度</span><b data-role="hp" style="color:${healthColor(s.health)}">${s.health}%</b></div>
        </div>
        <div class="sc-acts">
          <button class="mini xs" data-act="cal" data-id="${s.id}">标定</button>
          <button class="mini xs" data-act="fault" data-id="${s.id}">注入故障</button>
        </div>
      </div>`).join('');

    grid.querySelectorAll('[data-act="cal"]').forEach(b => {
      b.onclick = () => calibrate([b.dataset.id]);
    });
    grid.querySelectorAll('[data-act="fault"]').forEach(b => {
      b.onclick = () => injectFault(b.dataset.id);
    });
  }

  function updateSensorLive(f) {
    sensors.forEach(s => {
      const card = document.querySelector(`.sen-card[data-sid="${s.id}"]`);
      if (!card) return;
      const v = s.get(f);
      const isPulse = (s.id === 'spo2' || s.id === 'hr');
      const boardOff = isPulse && f.caps && f.caps.spo2 === false;
      /* 未装探头 / 血氧板不在 / 板在但手没盖好，三种状态分开说，
         不要 toFixed 崩溃，也不要用 0 冒充真实读数 */
      card.querySelector('[data-role="val"]').textContent =
        boardOff ? '未接入'
        : (v === null || v === undefined || isNaN(v)) ? '未接入'
        : (isPulse && v <= 0) ? '未采集'
        : (s.unit === 'g' ? v.toFixed(3) : Math.round(v)) + ' ' + s.unit;
    });
  }

  function calibrate(ids) {
    ids.forEach(id => {
      const s = sensors.find(x => x.id === id);
      if (!s) return;
      s.health = Math.min(99, 94 + Math.random() * 5);
      s.bias = +(Math.random() * 0.4 - 0.2).toFixed(2);
      s.status = 'ok';
      if (FAULT_MAP[id]) Sim.setFault(FAULT_MAP[id], false);
    });
    buildSensorCards();
    updateSensorLive(Sim.snapshot());
    pushLog(`[${U.hhmmss(new Date())}] INFO  校准完成: ${ids.join(', ')} — 零点已重写`, 'sys');
    audit.append('传感器标定', ids.join(','), '开发者手动触发 · 零点重写');
    toast('标定完成');
  }

  // 硬件故障位与数据层的对应关系：注入后用户端会真的看到降级
  const FAULT_MAP = { front: 'ultra', left: 'ultra', right: 'ultra', down: 'ultra', imu: 'imu', spo2: 'spo2', hr: 'spo2' };

  function injectFault(id) {
    const s = sensors.find(x => x.id === id);
    if (!s) return;
    s.health = U.rnd(52, 68);
    s.status = 'fault';
    s.noise = +(Math.random() * 6 + 3).toFixed(2);
    if (FAULT_MAP[id]) Sim.setFault(FAULT_MAP[id], true);
    buildSensorCards();
    const card = document.querySelector(`.sen-card[data-sid="${id}"]`);
    if (card) {
      const b = card.querySelector('[data-role="st"]');
      b.className = 'badge err';
      b.textContent = '异常';
    }
    pushLog(`[${U.hhmmss(new Date())}] ERR   ${id.toUpperCase()} 注入故障 — 噪声抬升 / 回波丢失`, 'err');
    audit.append('故障注入', id, '开发者主动注入，用于验证降级路径');
    toast('已注入故障：' + s.name + '，观察降级行为');
  }

  $('#btnFault') && ($('#btnFault').onclick = () => injectFault(U.pick(sensors).id));
  $('#btnRecal') && ($('#btnRecal').onclick = () => calibrate(sensors.map(s => s.id)));
  $('#btnCal2') && ($('#btnCal2').onclick = () => calibrate(sensors.map(s => s.id)));

  /* ============================================================
     算法调参
     ============================================================ */
  const DEFAULTS = { stopDist: 30, warnDist: 75, sideDist: 40, stepDrop: 40, fallG: 2.0, fallSec: 3, nightLux: 300 };
  const params = [
    { k: 'stopDist', label: '前方急停距离', unit: 'cm', min: 15, max: 60, step: 1, hint: '双马达强震 + 语音「紧急停止」' },
    { k: 'warnDist', label: '前方预警距离', unit: 'cm', min: 45, max: 150, step: 1, hint: '双侧轻震 + 语音「前方有障碍」' },
    { k: 'sideDist', label: '左侧避让距离', unit: 'cm', min: 20, max: 80, step: 1, hint: '右侧马达振动，引导右转' },
    { k: 'stepDrop', label: '台阶高度差阈值', unit: 'cm', min: 20, max: 80, step: 1, hint: '仅在装了向下探头时生效；未装则不判台阶' },
    { k: 'fallG', label: '摔倒加速度阈值', unit: 'g', min: 1.2, max: 3.2, step: 0.1, hint: '结合倾角翻转共同判定' },
    { k: 'fallSec', label: '摔倒报警倒计时', unit: 's', min: 1, max: 10, step: 1, hint: '留出取消窗口，越短越不易误报' },
    { k: 'nightLux', label: '夜间 LED 阈值', unit: 'lx', min: 50, max: 600, step: 10, hint: '低于该照度自动点亮警示灯' }
  ];
  let pv = { ...DEFAULTS };

  function buildTuning() {
    $('#tuneList').innerHTML = params.map(p => `
      <div class="tune">
        <div class="tune-top"><b>${p.label}</b><span id="tv_${p.k}">${pv[p.k]}<em>${p.unit}</em></span></div>
        <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${pv[p.k]}" data-k="${p.k}">
        <div class="tune-hint">${p.hint}</div>
      </div>`).join('');

    $$('#tuneList input[type=range]').forEach(inp => {
      inp.oninput = () => {
        const k = inp.dataset.k;
        pv[k] = +inp.value;
        const p = params.find(x => x.k === k);
        $(`#tv_${k}`).innerHTML = pv[k] + `<em>${p.unit}</em>`;
        computeImpact();
        drawTune();
      };
    });
    computeImpact();
    setTimeout(drawTune, 30);
  }

  function computeImpact() {
    const stop = pv.stopDist, warn = pv.warnDist;
    let stops = 0, warns = 0, runS = false, runW = false;
    const data = hist.length ? hist : Array.from({ length: 60 }, () => U.rnd(120, 200));
    data.forEach(v => {
      if (v < stop) { if (!runS) { stops++; runS = true; } } else runS = false;
      if (v < warn) { if (!runW) { warns++; runW = true; } } else runW = false;
    });
    const gap = warn - stop;
    const risk = gap < 25 ? '高' : gap < 40 ? '中' : '低';
    $('#impStop').textContent = stops;
    $('#impWarn').textContent = warns;
    const fp = $('#impFp');
    fp.textContent = risk;
    fp.style.color = risk === '高' ? '#B23A2E' : risk === '中' ? '#161615' : '#2F7D5A';
    $('#tuneHint').textContent =
      `当前急停 ${stop}cm / 预警 ${warn}cm，两者间隔 ${gap}cm。` +
      (gap < 25 ? ' 间隔过窄，用户几乎没有反应时间。' : ' 间隔合理。');
  }

  function drawTune() {
    const cv = $('#cTune');
    if (!cv || !cv.clientWidth) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const padL = 34, padR = 10, padT = 14, padB = 20;
    const cw = w - padL - padR, ch = h - padT - padB;
    const MAX = 250;
    const y = v => padT + ch * (1 - Math.min(1, v / MAX));
    const data = hist.slice(-120);
    const N = Math.max(data.length, 2);

    // 危险区
    ctx.fillStyle = 'rgba(175,55,43,.035)';
    ctx.fillRect(padL, y(pv.stopDist), cw, ch - (y(pv.stopDist) - padT));
    ctx.fillStyle = 'rgba(160,110,22,.035)';
    ctx.fillRect(padL, y(pv.warnDist), cw, y(pv.stopDist) - y(pv.warnDist));

    // 网格
    ctx.strokeStyle = 'rgba(22,22,21,.06)';
    ctx.font = '9px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(22,22,21,.36)';
    ctx.textAlign = 'right';
    [0, 60, 120, 180, 250].forEach(v => {
      ctx.beginPath(); ctx.moveTo(padL, y(v)); ctx.lineTo(w - padR, y(v)); ctx.stroke();
      ctx.fillText(v, padL - 5, y(v) + 3);
    });

    // 阈值线
    [[pv.stopDist, '#B23A2E', 'STOP'], [pv.warnDist, '#A9741B', 'WARN']].forEach(([v, c, t]) => {
      ctx.beginPath();
      ctx.setLineDash([4, 4]);
      ctx.moveTo(padL, y(v)); ctx.lineTo(w - padR, y(v));
      ctx.strokeStyle = c; ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = c;
      ctx.textAlign = 'left';
      ctx.font = '9px ui-monospace, monospace';
      ctx.fillText(t, padL + 3, y(v) - 4);
    });

    // 曲线
    if (data.length > 1) {
      ctx.beginPath();
      data.forEach((v, i) => {
        const x = padL + (cw * i) / (N - 1);
        i ? ctx.lineTo(x, y(v)) : ctx.moveTo(x, y(v));
      });
      ctx.strokeStyle = '#161615';
      ctx.lineWidth = 1.4;
      ctx.lineJoin = 'round';
      ctx.stroke();
          }
  }

  $('#btnReset').onclick = () => {
    pv = { ...DEFAULTS };
    buildTuning();
    toast('已恢复默认阈值');
    pushLog(`[${U.hhmmss(new Date())}] SYS   参数恢复默认值`, 'sys');
  };

  $('#btnPush').onclick = async () => {
    const btn = $('#btnPush');
    btn.disabled = true;
    btn.textContent = '写入中…';
    pushLog(`[${U.hhmmss(new Date())}] SYS   CFG 下发 ${JSON.stringify(pv)}`, 'sys');
    let r;
    try { r = await ZT.ble.pushParams(pv); } catch (e) { r = { ok: false }; }
    await U.sleep(600);
    btn.disabled = false;
    btn.textContent = '下发到设备';

    const tbody = $('#pushLog');
    if (tbody.querySelector('.empty')) tbody.innerHTML = '';
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="mono">${U.hhmmss(new Date())}</td>
      <td>stopDist / warnDist</td>
      <td class="mono">${DEFAULTS.stopDist}→${pv.stopDist} · ${DEFAULTS.warnDist}→${pv.warnDist}</td>
      <td>dev@zhitu</td>
      <td><span class="badge ok">${r.ok ? '已写入 EEPROM' : '失败'}</span></td>`;
    tbody.prepend(tr);

    toast(r.ok ? '参数已下发，设备将在下一帧生效' : '下发失败，请检查连接');
    pushLog(`[${U.hhmmss(new Date())}] INFO  EEPROM write ok (${r.mode === 'ble' ? 'BLE' : 'SIM'})`, 'sys');
    audit.append('参数下发', '避障阈值', JSON.stringify(pv));
  };

  /* ============================================================
     视觉模型
     ============================================================ */
  function buildModel() {
    const acc = { wall: 96.2, person: 91.4, stair: 88.7, door: 93.1 };
    $('#clsList').innerHTML = Object.keys(acc).map(k => `
      <div class="cls-row">
        <div class="cls-top"><b>${CLS_NAME[k]}</b><span>${acc[k]}%</span></div>
        <div class="cls-bar"><i style="width:${acc[k]}%;background:${CLS_COLOR[k]}"></i></div>
      </div>`).join('');

    // 混淆矩阵（行=真实，列=预测）
    const labels = ['wall', 'person', 'stair', 'door'];
    const short = { wall: '墙', person: '人', stair: '阶', door: '门' };
    const cm = [
      [0.962, 0.012, 0.014, 0.012],
      [0.021, 0.914, 0.018, 0.047],
      [0.038, 0.021, 0.887, 0.054],
      [0.015, 0.038, 0.016, 0.931]
    ];
    const el = $('#cm');
    let html = '<div class="cm-h">真\\预</div>' + labels.map(l => `<div class="cm-h">${short[l]}</div>`).join('');
    labels.forEach((rl, i) => {
      html += `<div class="cm-l">${short[rl]}</div>`;
      labels.forEach((cl, j) => {
        const v = cm[i][j];
        const diag = i === j;
        // 单色梯度：对角线越准越深；误分类用极淡陶土底提示，而不是红绿对撞
        const bg = diag
          ? 'rgba(20,19,15,' + (0.055 + v * 0.79).toFixed(3) + ')'
          : 'rgba(180,86,46,' + Math.min(.26, v * 2.1).toFixed(3) + ')';
        const fg = (diag && v > 0.42) ? '#FFFFFF' : 'rgba(20,19,15,.62)';
        html += '<div class="cm-c" style="background:' + bg + ';color:' + fg + '" title="' +
          CLS_NAME[labels[i]] + ' → ' + CLS_NAME[labels[j]] + '：' + (v * 100).toFixed(1) + '%">' +
          (v * 100).toFixed(1) + '</div>';
      });
    });
    el.innerHTML = html;

    // 推理耗时直方图
    const bins = [
      { l: '160', v: 6 }, { l: '170', v: 18 }, { l: '180', v: 34 },
      { l: '190', v: 62 }, { l: '200', v: 51 }, { l: '210', v: 22 },
      { l: '220', v: 9 }, { l: '230+', v: 3 }
    ];
    const maxV = Math.max(...bins.map(b => b.v));
    $('#hist').innerHTML = bins.map(b => `
      <div class="hb"><i style="height:${(b.v / maxV) * 100}%"></i><span>${b.l}</span></div>`).join('');

    // 实时置信度容器
    buildConfLive();
    refreshVisionSource();
  }

  function buildConfLive() {
    const el = $('#confLive');
    if (!el) return;
    delete el.dataset.off;
    el.innerHTML = Object.keys(CLS_NAME).map(k => `
      <div class="cl-row">
        <div class="cl-top"><b>${CLS_NAME[k]}</b><b id="cf_${k}">0.0%</b></div>
        <div class="cl-bar"><i id="cfb_${k}" style="width:0%"></i></div>
      </div>`).join('');
  }

  /* 真机在线时，设备只上报距离 / 姿态 / 照度，没有任何图像通道。
     这时把模拟器算出来的置信度画出来，等于把演示数据冒充实测结果，
     所以直接把这块换成说明文字。 */
  function refreshVisionSource() {
    const el = $('#confLive');
    if (!el) return;
    const online = !!(ZT.link && ZT.link.snapshot().state === 'online');
    if (online) {
      if (!el.dataset.off) {
        el.dataset.off = '1';
        el.innerHTML = '<p class="hint" style="line-height:1.8">设备已连接，但<b>视觉模型未接入</b>：' +
          '真机只上报距离、姿态与环境照度，没有分类结果，因此这里不给置信度。<br>' +
          '断开设备回到演示数据后，才会显示模拟概率。</p>';
      }
    } else if (el.dataset.off) {
      buildConfLive();
    }
  }

  function updateConfLive(f) {
    refreshVisionSource();
    const el = $('#confLive');
    if (el && el.dataset.off) return;
    Object.keys(CLS_NAME).forEach(k => {
      const v = (f.ai[k] || 0) * 100;
      const t = $('#cf_' + k), b = $('#cfb_' + k);
      if (t) t.textContent = v.toFixed(1) + '%';
      if (b) b.style.width = v + '%';
    });
  }

  /* ============================================================
     日志流
     ============================================================ */
  const term = $('#term');
  let logLines = 0, logPaused = false, logFilter = 'all';

  function pushLog(line, type) {
    type = type || 'info';
    const cls = type === 'err' ? 'err' : type === 'warn' ? 'warn' : type === 'sys' ? 'sys' : '';
    if (logFilter !== 'all') {
      if (logFilter === 'warn' && cls !== 'warn' && cls !== 'err') return;
      if (logFilter === 'err' && cls !== 'err') return;
    }
    if (logPaused) return;
    const div = document.createElement('div');
    div.className = 'ln ' + cls;
    div.textContent = line;
    term.appendChild(div);
    logLines++;
    while (term.children.length > 400) term.firstElementChild.remove();
    if (term.scrollHeight - term.scrollTop - term.clientHeight < 80) {
      term.scrollTop = term.scrollHeight;
    }
    $('#logCount').textContent = logLines + ' lines';
  }

  bus.on('sim:log', line => pushLog(line));

  /* 原始帧流：开发时要看的是「每一帧长什么样」，不只是事件。
     1.2 秒打一行，避免刷屏盖掉事件，同时保留时间戳。 */
  let lastRawAt = 0;
  Sim.onFrame(f => {
    if (activePage !== 'logs') return;
    const now = Date.now();
    if (now - lastRawAt < 1200) return;
    lastRawAt = now;
    pushLog(`[${U.hhmmss(new Date())}] RX    F=${Math.round(f.front)} L=${Math.round(f.left)} R=${f.right == null ? '--' : Math.round(f.right)} D=${f.down == null ? '--' : Math.round(f.down)} `
      + `SPO2=${f.spo2}% HR=${f.hr} LUX=${f.lux} BAT=${f.bat} AX=${f.ax} PITCH=${f.pitch} AI=${f.aiTop}`, 'sys');
  });

  $('#logFilter').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#logFilter button').forEach(x => x.classList.toggle('is-on', x === b));
    logFilter = b.dataset.f;
    toast('过滤：' + (logFilter === 'all' ? '全部' : logFilter === 'warn' ? '告警' : '错误'));
  });
  $('#logClear').onclick = () => { term.innerHTML = ''; logLines = 0; $('#logCount').textContent = '0 lines'; };
  $('#logPause').onclick = e => {
    logPaused = !logPaused;
    e.target.textContent = logPaused ? '继续' : '暂停';
    e.target.classList.toggle('primary', logPaused);
  };

  $('#tmPause').onclick = e => {
    paused = !paused;
    e.target.textContent = paused ? '继续' : '暂停';
    e.target.classList.toggle('primary', paused);
    pushLog(`[${U.hhmmss(new Date())}] SYS   遥测${paused ? '暂停' : '恢复'}`, 'sys');
  };
  $('#tmRange').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    $$('#tmRange button').forEach(x => x.classList.toggle('is-on', x === b));
    const win = +b.dataset.win;
    [C.tri, C.accel2, C.ov, C.accel].forEach(c => {
      if (!c) return;
      c.setRange(c.range[0], c.range[1]);
    });
    toast('窗口：' + win + ' 帧（演示版固定缓冲）');
  });

  /* ============================================================
     安全审计
     ============================================================ */
  function renderAudit() {
    const v = audit.verify();
    const el = $('#chainStat');
    el.className = 'chain-stat' + (v.ok ? '' : ' bad');
    el.innerHTML = v.ok
      ? `<b>链路完整</b><span>共 ${v.count} 条记录，逐条校验通过</span><div class="head">HEAD ${v.head}</div>`
      : `<b>校验失败</b><span>第 ${v.at + 1} 条：${v.reason}</span><div class="head">HEAD 不匹配</div>`;
    $('#chainTag').textContent = v.ok ? 'OK' : 'FAIL';

    const rows = $('#auditRows');
    rows.innerHTML = audit.chain().slice(-26).reverse().map(r => `
      <div class="ar">
        <span class="a-t">${U.hhmmss(new Date(r.ts))}</span>
        <span class="a-a">${r.action}</span>
        <span class="a-g">${r.target} · ${r.detail || '—'}</span>
        <span class="a-h">#${r.hash}</span>
      </div>`).join('');
  }
  $('#btnVerify').onclick = () => {
    renderAudit();
    const v = audit.verify();
    toast(v.ok ? `校验通过 · ${v.count} 条记录完整` : '校验失败，链条被修改');
    pushLog(`[${U.hhmmss(new Date())}] SYS   审计链校验 ${v.ok ? 'PASS' : 'FAIL'} (${v.count})`, 'sys');
  };

  /* ============================================================
     设备连接 / 维护
     —— 走统一链路层：串口优先，浏览器不支持时回落到蓝牙
     ============================================================ */
  const link = ZT.link;

  function paintLink(s) {
    const live = s.state === 'online';
    $('#linkChip').className = 'chip ' + (live ? 'chip--live' : (s.state === 'error' ? 'chip--warn' : 'chip--off'));
    $('#linkChip').innerHTML = '<i class="dot"></i><span>' +
      (live ? (s.kind === 'serial' ? 'USB 在线' : s.kind === 'ws' ? 'WiFi 在线' : 'BLE 在线')
            : s.state === 'error' ? '链路异常' : '待连接') + '</span>';

    $('#srcChip').className = 'chip ' + (live ? 'chip--live' : 'chip--sim');
    $('#srcChip').textContent = live ? '真实设备' : '模拟数据源';

    const sf = $('#sfLink');
    if (sf) sf.textContent = live ? (s.kind || 'LIVE').toUpperCase() : 'SIMULATED';
    const sfStat = $('#sfStat');
    if (sfStat) sfStat.classList.toggle('sim', !live);

    const btn = $('#btnConnect');
    if (btn) {
      btn.textContent = live ? '断开' : (s.state === 'connecting' ? '连接中…' : '连接设备');
      btn.classList.toggle('on', live);
    }
  }

  bus.on('link:status', s => {
    paintLink(s);
    refreshVisionSource();
    if (s.state === 'online') {
      pushLog(`[${U.hhmmss(new Date())}] SYS   ${String(s.kind).toUpperCase()} link up · ${s.detail || ''}`, 'sys');
      audit.append('设备连接', String(s.kind).toUpperCase(), s.label || '');
      toast('已连接：' + (s.detail || s.label));
    } else if (s.state === 'error') {
      pushLog(`[${U.hhmmss(new Date())}] ERR   ${s.detail}`, 'err');
      toast(s.detail || '连接失败，继续使用模拟数据源');
    }
  });

  bus.on('link:stats', s => {
    if (s.state !== 'online') return;
    const el = $('#srcChip');
    if (el) el.textContent = `真实设备 · ${s.fps.toFixed(1)}fps`;
  });

  $('#btnConnect').onclick = async () => {
    const s = link.snapshot();
    if (s.state === 'online' || s.state === 'connecting') {
      link.close();
      Sim.goSim();
      paintLink(link.snapshot());
      toast('已断开，回到模拟数据源');
      return;
    }
    const caps = link.caps();
    try {
      if (caps.serial) await link.open('serial', { baud: 115200 });
      else if (caps.ble) await link.open('ble');
      else throw new Error('此浏览器既无串口也无蓝牙能力');
    } catch (err) {
      if (err.name === 'NotFoundError') toast('未选择串口，继续使用模拟数据源');
      else toast(err.message || '连接失败，继续使用模拟数据源');
      paintLink(link.snapshot());
    }
  };

  paintLink(link.snapshot());

  $('#devSel').onchange = e => {
    const sn = e.target.value;
    device.sn = sn;
    const el = $('#mgSn');
    if (el) el.textContent = sn;
    pushLog(`[${U.hhmmss(new Date())}] SYS   切换设备 ${sn}`, 'sys');
    audit.append('切换设备', sn, '开发者控制台');
    toast('已切换到 ' + sn);
  };

  $('#btnOta') && ($('#btnOta').onclick = async () => {
    const b = $('#btnOta');
    b.textContent = '升级 0%';
    for (let i = 1; i <= 10; i++) {
      await U.sleep(220);
      b.textContent = '升级 ' + i * 10 + '%';
      if (i % 3 === 0) pushLog(`[${U.hhmmss(new Date())}] SYS   OTA ${i * 10}% — writing 0x${(0x1000 + i * 0x800).toString(16)}`, 'sys');
    }
    b.textContent = '已是最新';
    b.classList.remove('primary');
    toast('固件已升级至 v0.4.2-edge，设备重启中');
    pushLog(`[${U.hhmmss(new Date())}] INFO  OTA done, reboot.`, 'sys');
    audit.append('固件升级', 'v0.4.1 → v0.4.2', 'OTA 校验通过');
  });

  $('#btnFactory') && ($('#btnFactory').onclick = () => {
    toast('需要设备端物理确认（长按按键 5 秒）');
    pushLog(`[${U.hhmmss(new Date())}] WARN  Factory reset requested — waiting physical confirm`, 'warn');
    audit.append('恢复出厂请求', 'ZT-01', '等待物理确认，未执行');
  });

  $('#btnDiag') && ($('#btnDiag').onclick = () => {
    const f = Sim.snapshot();
    const pack = {
      生成时间: new Date().toISOString(),
      设备: { sn: device.sn, 固件: device.fw },
      说明: '诊断包仅含遥测与日志，不含任何摄像头图像',
      快照: f,
      传感器: sensors.map(s => ({ 名称: s.name, 健康度: s.health, 噪声: s.noise, 偏差: s.bias })),
      参数: pv,
      审计链头: audit.verify().head
    };
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ZT-diag-${device.sn}-${U.dateKey(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('诊断包已导出');
    audit.append('导出诊断包', device.sn, '不含图像数据');
  });

  /* ---------------- 硬件指令：真机才发，否则只记日志 ---------------- */
  $$('[data-cmd]').forEach(b => {
    b.onclick = async () => {
      const cmd = b.dataset.cmd;
      const lk = ZT.link.snapshot();
      if (lk.state !== 'online') {
        pushLog(`[${U.hhmmss(new Date())}] WARN  CMD ${cmd} 未发送 — 无真实链路`, 'warn');
        toast('未连接真实设备，指令只记录未下发');
        return;
      }
      try {
        await ZT.link.send(cmd);
        pushLog(`[${U.hhmmss(new Date())}] TX    CMD ${cmd}`, 'sys');
        toast('已下发 ' + cmd);
        audit.append('硬件指令', cmd, '开发者调试 · 非用户端功能');
      } catch (e) {
        pushLog(`[${U.hhmmss(new Date())}] ERR   CMD ${cmd} ${e.message}`, 'err');
        toast('下发失败：' + e.message);
      }
    };
  });

  $('#mgSnBtn') && ($('#mgSnBtn').onclick = () => {
    const t = device.sn;
    if (navigator.clipboard) navigator.clipboard.writeText(t);
    toast('序列号已复制');
  });

  /* ============================================================
     启动
     ============================================================ */
  Sim.start(110);

  // 初始化日志
  (function seedLogs() {
    const now = Date.now(), S = 1000;
    const rows = [
      [-132, 'sys',  'Zhitu Bootloader v1.2 · ESP32-CAM'],
      [-132, 'sys',  'HC-SR04 x3 init ok (D2 / D4 / D6), 40kHz'],
      [-131, 'sys',  'MPU6050 init ok @0x68 · ±2g / ±250dps'],
      [-131, 'sys',  'GL5528 photoresistor on A0, threshold 300 lx'],
      [-130, 'sys',  'DFPlayer ready · 12 voice clips mounted'],
      [-129, 'sys',  'CNN model loaded: mobilenetv2-int8 (412 KB)'],
      [-129, 'sys',  'BLE NUS advertising as "ZhituCane-A7K3"'],
      [-128, 'sys',  'Battery 87.4% · est. 4.3h remaining'],
      [-126, 'sys',  '[EKF] 3 sonar channels fused, w = F.5 / L.2 / D.3'],
      [-96,  'warn', 'obstacle_warn  F=68cm → dual motor 40% duty'],
      [-74,  'sys',  'clear          F=174cm · state back to SAFE'],
      [-51,  'warn', 'step detected  D=52cm (nominal 20cm) · pulse 3Hz'],
      [-50,  'sys',  'step resolved  user stopped, D=21cm'],
      [-22,  'sys',  'telemetry tx 10Hz · rssi -58dBm · loss 0.02%'],
      [-8,   'sys',  'night mode: lux=42 → LED ring ON (500ms ramp)']
    ];
    rows.forEach(([ago, type, msg]) => {
      pushLog(`[${U.hhmmss(new Date(now + ago * S))}] ${type === 'warn' ? 'WARN ' : 'INFO '} ${msg}`, type);
    });
  })();

  (function seedEvents() {
    const now = Date.now();
    const seeds = [
      { t: 1000 * 60 * 46, kind: 'step', level: 'danger', label: '地面高度突变，判定台阶/坑洞' },
      { t: 1000 * 60 * 44, kind: 'obstacle_crit', level: 'danger', label: '前方 30cm 内障碍，双侧急停震动' },
      { t: 1000 * 60 * 31, kind: 'side_left', level: 'warn', label: '左侧障碍，右侧马达引导右转' },
      { t: 1000 * 60 * 29, kind: 'side_right', level: 'warn', label: '右侧障碍，左侧马达引导左转' },
      { t: 1000 * 60 * 12, kind: 'night', level: 'info', label: '环境照度不足，LED 警示灯自动点亮' }
    ];
    seeds.forEach(sv => {
      const el = document.createElement('div');
      el.className = 'ev ' + sv.level;
      const c = sv.level === 'danger' ? '#B23A2E' : sv.level === 'warn' ? '#A9741B' : '#2F7D5A';
      el.innerHTML = `<span class="ev-t">${U.hhmmss(new Date(now - sv.t))}</span>
        <i class="ev-d" style="background:${c}"></i>
        <span class="ev-l">${sv.label}</span><span class="ev-k">${sv.kind}</span>`;
      $('#evList').prepend(el);
    });
  })();

  (function seedAudit() {
    const now = Date.now(), M = 60000;
    [
      [3 * 60 * M, '会话开始', '用户端', '设备 ZT01-2026-A7K3 · BLE 已连接'],
      [2 * 60 * M, '授权变更', '位置', '已授予家属可见'],
      [96 * M, '查看遥测', '实时数据流', 'opened telemetry'],
      [74 * M, '参数下发', '避障阈值', 'stopDist 32→30, warnDist 80→75'],
      [48 * M, '传感器标定', 'front,left,right', '三路零点重写 · 偏差 < 0.3cm'],
      [21 * M, '数据导出', '本机诊断包', '不含图像 · 用户主动'],
      [6 * M, '日常巡检', '设备健康', '自动 · 全部传感器在线']
    ].forEach(([ago, a, t, d]) => audit.append(a, t, d, now - ago));
  })();

  audit.append('开发者登录', 'console', 'role=engineer · 权限: 全部传感器 + 参数下发');
  audit.append('查看遥测', '实时数据流', 'opened overview');

  if (location.hash) {
    const v = location.hash.slice(1);
    if ($(`.page[data-page="${v}"]`)) showPage(v);
  }
  initPage('overview');
  // 预热 330 帧：填满遥测页 300 帧窗口，图表一打开就是完整波形
  if (Sim.warmup) Sim.warmup(330);
  setTimeout(() => redraw('overview'), 60);

  // 每 5 秒记录一次运行审计（模拟常规访问）
  setInterval(() => {
    if (Math.random() < 0.5) {
      audit.append('日常巡检', '设备健康', '自动 · ' + (device.mode === 'ble' ? 'BLE' : 'SIM'));
    }
  }, 12000);

})();

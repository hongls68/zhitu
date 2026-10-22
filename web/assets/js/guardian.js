/* ============================================================
   知途 · 家属端逻辑
   ------------------------------------------------------------
   家属要看的是「他好不好」，不是「传感器数值」。
   所以这里只呈现四件事：安全状态、位置、健康、事件。
   没有任何控制拐杖硬件的入口 —— 防止误触。
   ============================================================ */
(function () {
  'use strict';
  const { U, bus, store, Sim } = ZT;
  const $ = s => document.querySelector(s);

  /* 本地播报：家属端不依赖读屏层，直接写 aria-live */
  function announce(text, urgent) {
    const el = document.getElementById(urgent ? 'live-assertive' : 'live-polite');
    if (!el) return;
    el.textContent = '';
    setTimeout(() => { el.textContent = text; }, 40);
  }

  let toastTimer = null;
  function toast(msg, ms) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 2400);
    announce(msg);
  }

  function setText(el, t) { if (el && el.textContent !== t) el.textContent = t; }

  /* ---------------- 数据源 ---------------- */
  // 家属端不自己造一套数据，复用同一份遥测，避免两边读数打架
  Sim.warmup(120);
  Sim.start(400);

  let lastAlertPhase = 0;
  let lastEventAt = 0;
  let lastFaultKey = '';

  const HR = ZT.charts.Stream($('#cHr'), {
    series: [{ key: 'hr', color: '#B4562E' }],
    points: 60, min: 55, max: 110, unit: '', filled: true
  });
  const hist = Sim.history(60);
  hist.forEach(f => HR.push(f));

  /* ---------------- 状态 ---------------- */
  function stateCopy(f) {
    const T = f.thr || { warn: 75, crit: 30, side: 40, down: 40 };
    if (f.fallPhase) return { s: 'danger', t: '检测到跌倒' };
    if (f.down > T.down) return { s: 'danger', t: '前方有台阶' };
    if (f.front < T.crit) return { s: 'danger', t: '正前方有障碍' };
    if (f.front < T.warn) return { s: 'warn', t: '前方有障碍' };
    return { s: 'safe', t: '安全通行' };
  }

  function dist(cm) {
    return cm >= 100 ? (cm / 100).toFixed(1) + ' 米' : Math.round(cm) + ' 厘米';
  }

  function render(f) {
    const c = stateCopy(f);
    const pill = $('#gState');
    pill.dataset.s = c.s;
    setText(pill, c.t);

    setText($('#gStateDesc'), f.fallPhase
      ? '检测到跌倒，请尽快联系'
      : c.s === 'danger'
        ? '请注意，正在提示障碍'
        : '正前方 ' + dist(f.front) + ' 内没有障碍');

    setText($('#gBat'), Math.round(f.bat) + '%');
    setText($('#gUpdated'), '刚刚');

    setText($('#gSpo2'), String(Math.round(f.spo2)));
    setText($('#gHr'), String(Math.round(f.hr)));

    const spo2n = $('#gSpo2n');
    const low = f.spo2 > 0 && f.spo2 < 92;
    spo2n.textContent = low ? '偏低' : '正常';
    spo2n.classList.toggle('warn', low);

    const hrn = $('#gHrn');
    const hrVal = f.hr;
    hrn.textContent = hrVal > 100 ? '偏快' : hrVal < 55 ? '偏慢' : '静息';
    hrn.classList.toggle('warn', hrVal > 100 || hrVal < 55);

    setText($('#gAvoid'), String(17 + f.avoids));
    setText($('#gFall'), String(store.get('stat.fall', 0)));
  }

  Sim.onFrame(f => {
    render(f);
    HR.push(f);
    checkAlert(f);
  });

  /* ---------------- 紧急横幅 ---------------- */
  const alertBox = $('#gAlert');

  function showAlert(title, desc) {
    $('#gaTitle').textContent = title;
    $('#gaDesc').textContent = desc;
    alertBox.hidden = false;
    announce('紧急提醒。' + title + '。' + desc, true);
  }

  function checkAlert(f) {
    if (f.fallPhase === 1 && lastAlertPhase !== 1) {
      showAlert('检测到跌倒', '正在倒计时，3 秒后自动呼叫 · 望江路 · 刚刚');
    }
    if (f.fallPhase === 2 && lastAlertPhase !== 2) {
      showAlert('已自动发出求助', '望江路 · 人行道 · 刚刚 · 请尽快联系');
      pushEvent('已自动求救', '望江路 · 人行道', 'danger');
    }
    if (f.fallPhase === 0 && lastAlertPhase !== 0 && alertBox.hidden === false) {
      // 自行恢复时不强行收起，让家属自己按「知道了」，避免错过
    }
    lastAlertPhase = f.fallPhase;

    if (f.bat < 20 && Date.now() - lastEventAt > 60000) {
      lastEventAt = Date.now();
      if (store.get('push.bat', true)) {
        pushEvent('设备电量低', '剩余 ' + Math.round(f.bat) + '%', 'warn');
      }
    }
  }

  $('#gaDismiss').addEventListener('click', () => {
    alertBox.hidden = true;
    announce('提醒已收起');
  });

  $('#gaCall').addEventListener('click', () => {
    toast('正在呼叫张明…');
    announce('正在呼叫张明');
  });

  /* ---------------- 事件流 ---------------- */
  const evList = $('#evList');

  function pushEvent(title, sub, lv) {
    const li = document.createElement('li');
    li.className = 'ev';
    li.dataset.lv = lv || 'ok';
    li.innerHTML = '<i aria-hidden="true"></i><div><b></b><span></span></div>';
    li.querySelector('b').textContent = title;
    li.querySelector('span').textContent = U.hhmmss(new Date()) + ' · ' + sub;
    evList.prepend(li);
    while (evList.children.length > 8) evList.lastElementChild.remove();
  }

  bus.on('sim:event', ev => {
    if (ev.level === 'info' && ev.kind !== 'clear') return;
    const lv = ev.level === 'danger' ? 'danger' : ev.level === 'warn' ? 'warn' : 'ok';
    const where = ev.kind === 'step' ? '建国路地铁口' : '望江路 · 人行道';
    if (ev.kind === 'obstacle_crit' || ev.kind === 'step' || ev.kind === 'fall' || ev.kind === 'fall_alarm') {
      pushEvent(ev.label, where, lv);
    }
  });

  /* ---------------- 推送设置 ---------------- */
  const PUSH = [
    ['p2', 'push.spo2', true, '血氧异常推送已开启', '血氧异常推送已关闭'],
    ['p3', 'push.bat', true, '低电量推送已开启', '低电量推送已关闭'],
    ['p4', 'push.offline', false, '设备离线推送已开启', '设备离线推送已关闭'],
    ['p5', 'push.daily', true, '每日摘要已开启', '每日摘要已关闭']
  ];

  PUSH.forEach(([id, key, def, onTxt, offTxt]) => {
    const el = $('#' + id);
    el.checked = store.get(key, def);
    el.addEventListener('change', () => {
      store.set(key, el.checked);
      toast(el.checked ? onTxt : offTxt);
    });
  });

  /* ---------------- 账号绑定 ---------------- */
  const modal = $('#bindModal');
  let lastFocus = null;

  function openBind() {
    lastFocus = document.activeElement;
    modal.hidden = false;
    $('#bindCode').value = '';
    setTimeout(() => $('#bindCode').focus(), 60);
    announce('绑定家人账号，请输入六位绑定码');
  }
  function closeBind() {
    modal.hidden = true;
    if (lastFocus) { try { lastFocus.focus(); } catch (e) {} }
  }

  $('#bindBtn').addEventListener('click', openBind);
  $('#bmCancel').addEventListener('click', closeBind);
  modal.addEventListener('click', e => { if (e.target === modal) closeBind(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeBind(); });

  $('#bmOk').addEventListener('click', () => {
    const code = $('#bindCode').value.trim();
    if (!/^\d{6}$/.test(code)) {
      toast('请输入 6 位数字绑定码');
      $('#bindCode').focus();
      return;
    }
    closeBind();
    toast('已重新绑定，历史记录保留 7 天');
    pushEvent('家属绑定变更', '新的绑定关系已生效', 'ok');
  });

  $('#bindCode').addEventListener('keydown', e => {
    if (e.key === 'Enter') $('#bmOk').click();
  });

  /* ---------------- 启动 ---------------- */
  const f0 = Sim.snapshot();
  render(f0);
  announce('家属端已打开。张明当前安全通行，设备在线。');
})();

/* ============================================================
   知途 ZHI TU — 接入向导交互 (connect.js)
   ============================================================ */
(function () {
  'use strict';

  const { bus, U } = ZT;
  const link = ZT.link;
  const $ = s => document.querySelector(s);

  const bar = $('#linkBar');
  const barTxt = $('#linkTxt');
  const barFps = $('#linkFps');
  const rxChip = $('#rxChip');
  const term = $('#term');

  const btnSerial = $('#btnSerial');
  const btnWs = $('#btnWs');
  const btnBle = $('#btnBle');

  /* ---------------- 能力探测 ---------------- */
  const caps = link.caps();
  const noSerial = !caps.serial;
  const noBle = !caps.ble;

  if (noSerial) {
    btnSerial.disabled = true;
    btnSerial.textContent = '此浏览器不支持串口';
    btnSerial.classList.remove('primary');
  }
  btnWs.disabled = !caps.ws;
  if (noBle) btnBle.textContent = '浏览器不支持 Web Bluetooth';

  /* ---------------- 状态条 ---------------- */
  let lastKind = 'serial';
  let online = false;

  function setBar(s) {
    bar.dataset.s = s.state;
    if (s.state === 'online') {
      barTxt.textContent = s.label + ' · 在线';
      barFps.textContent = s.fps ? s.fps.toFixed(1) + ' fps' : '';
      online = true;
    } else if (s.state === 'connecting') {
      barTxt.textContent = '正在连接…';
      barFps.textContent = '';
      online = false;
    } else if (s.state === 'error') {
      barTxt.textContent = s.detail || '连接失败';
      barFps.textContent = '';
      online = false;
    } else {
      barTxt.textContent = '模拟数据源';
      barFps.textContent = '';
      online = false;
    }
    syncButtons(s);
  }

  function syncButtons(s) {
    const live = s.state === 'online';
    if (live) {
      if (s.kind === 'serial') { btnSerial.textContent = '断开连接'; btnSerial.classList.add('on'); btnSerial.classList.remove('primary'); }
      if (s.kind === 'ws') { btnWs.textContent = '断开连接'; btnWs.classList.add('on'); }
      if (s.kind === 'ble') { btnBle.textContent = '断开连接'; btnBle.classList.add('on'); }
    } else {
      if (!noSerial) { btnSerial.textContent = '连接 USB 串口'; btnSerial.classList.remove('on'); btnSerial.classList.add('primary'); }
      btnWs.textContent = '连接 WiFi 设备'; btnWs.classList.remove('on');
      if (!noBle) btnBle.textContent = '连接蓝牙设备';
      btnBle.classList.remove('on');
    }
  }

  bus.on('link:status', setBar);
  bus.on('link:stats', s => {
    if (s.state === 'online') {
      barFps.textContent = s.fps ? s.fps.toFixed(1) + ' fps' : '';
      rxChip.textContent = s.rx + ' 帧';
      rxChip.className = 'chip ' + (s.bad > s.rx * 0.2 ? 'chip--warn' : 'chip--live');
    }
  });

  /* ---------------- 帧监视器 ---------------- */
  const MAX_LINES = 140;
  let lineCount = 0;
  let rxCount = 0;
  let stick = true;

  term.addEventListener('scroll', () => {
    stick = term.scrollTop + term.clientHeight >= term.scrollHeight - 24;
  });

  function esc(s) {
    return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  }

  function pushLine(text, cls) {
    if (lineCount === 0) term.innerHTML = '';
    const d = document.createElement('div');
    d.className = 'ln ' + cls;
    const t = new Date();
    d.innerHTML = '<span class="t">' +
      U.pad(t.getHours()) + ':' + U.pad(t.getMinutes()) + ':' + U.pad(t.getSeconds()) +
      '</span><span class="x">' + esc(text) + '</span>';
    term.appendChild(d);
    lineCount++;
    while (term.children.length > MAX_LINES) term.removeChild(term.firstChild);
    if (stick) term.scrollTop = term.scrollHeight;
  }

  bus.on('link:raw', r => {
    rxCount++;
    rxChip.textContent = rxCount + ' 帧';
    rxChip.className = 'chip chip--live';
    pushLine(r.line, r.ok ? 'ok' : 'bad');
  });

  /* 连接过程中的系统提示 */
  bus.on('link:status', s => {
    if (s.state === 'online') pushLine('LINK  ' + s.label + ' 已建立 · ' + (s.detail || ''), 'sys');
    else if (s.state === 'error') pushLine('ERR   ' + (s.detail || '连接失败'), 'sys');
  });

  /* ---------------- 按钮 ---------------- */
  async function toggle(kind, btn) {
    const s = link.snapshot();
    if (s.state === 'online' && s.kind === kind) {
      link.close();
      ZT.Sim.goSim();
      pushLine('LINK  手动断开，回落模拟数据', 'sys');
      return;
    }
    try {
      btn.disabled = true;
      await link.open(kind, { baud: 115200 });
    } catch (e) {
      pushLine('ERR   ' + (e.message || e.name || '连接失败'), 'sys');
    } finally {
      btn.disabled = false;
    }
  }

  btnSerial.onclick = () => toggle('serial', btnSerial);
  btnWs.onclick = () => {
    if (!btnWs.dataset.armed) {
      // 地址优先取「接入配置」面板保存的值（store 的 link.ws），
      // 面板不存在时才退回弹窗，避免用户填两遍。
      const cfg = $('#cfgWs');
      const url = (cfg && cfg.value.trim()) || link.lastWsUrl();
      if (!url) return;
      btnWs.dataset.armed = '1';
      link.open('ws', { url }).catch(e => pushLine('ERR   ' + e.message, 'sys'));
      return;
    }
    toggle('ws', btnWs);
  };

  // 配置面板改了地址 → 允许下一次点击重新用新地址连接
  ZT.bus.on('link:config', () => { delete btnWs.dataset.armed; });
  btnBle.onclick = () => toggle('ble', btnBle);

  /* ---------------- 复制固件 ---------------- */
  const btnCopy = $('#btnCopy');
  btnCopy && (btnCopy.onclick = async () => {
    const txt = $('#codeBlock').innerText;
    try {
      await navigator.clipboard.writeText(txt);
      btnCopy.textContent = '已复制';
      setTimeout(() => { btnCopy.textContent = '复制'; }, 1600);
    } catch (e) {
      // file:// 下 clipboard 可能被拒，退回手动选中
      const r = document.createRange();
      r.selectNodeContents($('#codeBlock'));
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
      btnCopy.textContent = '已选中';
    }
  });

  /* 初始化状态 */
  setBar(link.snapshot());

  /* 把能力探测结果塞进 title，便于无头验证 */
  const probe = ['serial=' + caps.serial, 'ble=' + caps.ble, 'ws=' + caps.ws].join(' ');
  document.title = document.title + ' · ' + probe;
})();

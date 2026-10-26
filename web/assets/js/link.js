/* ============================================================
   知途 ZHI TU — 统一链路层 (link.js)
   ------------------------------------------------------------
   三条真实通路 + 一条模拟兜底，对上层暴露同一个接口：

     serial : Web Serial   — Arduino/ESP32 经 USB 直连（最稳，答辩首选）
     ws     : WebSocket    — ESP32-CAM 走 WiFi 推流（可移动，需同网段）
     ble    : Web Bluetooth— 需额外 BLE 主控（真·手机随身）
     sim    : 内置模拟器   — 无硬件 / 断线时自动回落

   收到任意格式的帧 → 归一化 → ZT.Sim.feed() → 页面自动更新。
   页面本身不需要知道数据从哪来。
   ============================================================ */
window.ZT = window.ZT || {};
window.ZT.link = (function () {
  'use strict';

  const Sim = ZT.Sim;
  const bus = ZT.bus;
  const store = ZT.store;

  const BAUD = 115200;
  // Uno 打开串口会被 DTR 复位，bootloader 阶段会吐出乱码，这段时间的帧必须丢弃
  const SETTLE_MS = 2200;

  const st = {
    kind: 'sim',         // 'serial' | 'ws' | 'ble' | 'sim'
    state: 'idle',       // 'idle' | 'connecting' | 'online' | 'error' | 'closed'
    label: '内置模拟器',
    detail: '',
    rx: 0, bad: 0, drops: 0,
    t0: 0, lastRx: 0,
    fps: 0, rssi: null,
    port: null, ws: null, reader: null, decoder: null,
    settleUntil: 0,
    retry: 0, retryTimer: null,
    manualClose: false
  };

  /* ------------------------------------------------------------
     帧解析
     支持三种线上格式，固件侧任选其一：
       1) key=value   F=165,L=120,RT=130,D=20,AX=0.02,AY=0.01,AZ=0.98,P=3,R=-2,LUX=420,BAT=87,AI=wall,CONF=0.72
                      注意：R 是横滚角（roll），右侧距离用 RT，避免与姿态角撞名
       2) JSON        {"front":165,"left":120,...,"ai":{"wall":.72,"person":.11}}
       3) 紧凑行      ZT,F165,L120,RT130,D20,AX0.02,AY0.01,AZ0.98,P3,R-2,LUX420,BAT87,AIwall,CONF0.72
     ------------------------------------------------------------ */
  const AI_KEYS = ['wall', 'person', 'stair', 'door'];

  function toNum(v) {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  // 别名表：固件里换个字段名也不用改前端
  const ALIAS = {
    front: ['f', 'front', 'd1', 'dist_f', 'distFront', 'us_front'],
    left: ['l', 'left', 'd2', 'dist_l', 'distLeft', 'us_left'],
    /* 右侧距离：绝不能用 'r' —— 那是 roll（横滚角）的别名，两者会互相覆盖 */
    right: ['rt', 'right', 'rgt', 'd4', 'dist_r', 'distRight', 'us_right'],
    down: ['d', 'down', 'd3', 'dist_d', 'distDown', 'us_down'],
    /* DOWN=0：固件明确表示没装向下探头，此时不能用 0 当真实距离 */
    hasDown: ['dn', 'downavail', 'hasdown', 'has_down'],
    /* RN=0：没装右侧探头。绝不能拿 'hr' 当别名 —— 那是心率 */
    hasRight: ['rn', 'hasright', 'has_right', 'rightavail'],
    ax: ['ax', 'accx'], ay: ['ay', 'accy'], az: ['az', 'accz'],
    pitch: ['p', 'pitch'], roll: ['r', 'roll'],
    lux: ['lux', 'light', 'ldr'], bat: ['bat', 'batt', 'battery', 'vbat'],
    temp: ['t', 'temp'], fps: ['fps'], latency: ['lat', 'latency', 'ms'],
    cpu: ['cpu'], rssi: ['rssi', 'dbm'],
    spo2: ['spo2', 'o2', 'oxy', 'bloodoxy'], hr: ['hr', 'heart', 'bpm', 'pulse'],
    aiTop: ['ai', 'class', 'label'], conf: ['conf', 'score', 'prob'],
    fallPhase: ['fall', 'fallphase'], state: ['st', 'state'], scene: ['sc', 'scene']
  };

  function kvToObj(str) {
    const o = {};
    str.split(/[,;]/).forEach(part => {
      if (!part) return;
      let k, v;
      const eq = part.indexOf('=');
      if (eq > 0) { k = part.slice(0, eq); v = part.slice(eq + 1); }
      else {
        // 紧凑格式：字母前缀 + 数字，如 F165 / LUX420 / AIwall
        const m = part.match(/^([A-Za-z_]+)(-?[\d.]+|[A-Za-z]+)$/);
        if (!m) return;
        k = m[1]; v = m[2];
      }
      o[k.trim()] = v.trim();
    });
    return o;
  }

  function norm(o) {
    if (!o || typeof o !== 'object') return null;
    // 小写化 + 别名展开
    const low = {};
    Object.keys(o).forEach(k => {
      const kk = String(k).toLowerCase().replace(/[_\s-]/g, '');
      low[kk] = o[k];
    });
    const pick = key => {
      const names = ALIAS[key] || [key];
      for (const n of names) {
        const v = low[n.toLowerCase().replace(/[_\s-]/g, '')];
        if (v !== undefined) return v;
      }
      return undefined;
    };

    const out = {};
    ['front', 'left', 'right', 'down', 'hasDown', 'hasRight', 'ax', 'ay', 'az', 'pitch', 'roll',
     'lux', 'bat', 'temp', 'fps', 'latency', 'cpu', 'rssi', 'fallPhase',
     'spo2', 'hr'].forEach(k => {
      const v = toNum(pick(k));
      if (v !== null) out[k] = v;
    });

    // 传感器故障位：固件报 FALT=0x03 这类位掩码，或 fault=ultra
    const flt = low['falt'] !== undefined ? low['falt'] : low['fault'];
    if (flt !== undefined) {
      out.faultBits = String(flt);
    }

    // AI：可能是分布对象，也可能是单一类别 + 置信度
    const aiRaw = low['ai'];
    if (aiRaw && typeof aiRaw === 'object') {
      out.ai = {};
      AI_KEYS.forEach(k => {
        const v = toNum(aiRaw[k]);
        if (v !== null) out.ai[k] = v > 1 ? v / 100 : v;
      });
    } else if (aiRaw !== undefined) {
      out.aiTop = String(aiRaw).toLowerCase();
      const c = toNum(pick('conf'));
      out.conf = c === null ? 0.9 : (c > 1 ? c / 100 : c);
    }

    if (pick('state') !== undefined) out.state = String(pick('state'));
    if (pick('scene') !== undefined) out.scene = String(pick('scene'));

    // 至少要有一个有效观测量，否则视为垃圾行
    const keys = Object.keys(out).filter(k => typeof out[k] === 'number');
    if (!keys.length && !out.ai && !out.aiTop) return null;
    return out;
  }

  function parseLine(line) {
    line = String(line).replace(/\0/g, '').trim();
    if (!line || line.length < 4) return null;
    // 去掉常见前缀 / 注释
    line = line.replace(/^[#>*\s]+/, '');
    if (/^(ok|ready|boot|ets|rst|entry|configsip|load:|mode:)/i.test(line)) return null;

    if (line[0] === '{' || line[0] === '[') {
      try {
        const j = JSON.parse(line);
        return norm(Array.isArray(j) ? j[0] : j);
      } catch (e) { return null; }
    }
    if (line.indexOf('=') < 0) {
      // 紧凑格式必须带数字，否则当作日志行忽略
      if (!/\d/.test(line)) return null;
    }
    return norm(kvToObj(line));
  }

  /* ------------------------------------------------------------
     帧入口
     ------------------------------------------------------------ */
  let remoteLatency = null;

  function handleLine(line) {
    if (Date.now() < st.settleUntil) return;   // 开机乱码期
    const f = parseLine(line);
    if (!f) {
      if (line.length > 6) { st.bad++; bus.emit('link:raw', { line: line.slice(0, 160), ok: false }); }
      return;
    }
    st.rx++;
    st.lastRx = Date.now();
    bus.emit('link:raw', { line: line.slice(0, 160), ok: true, frame: f });

    // 固件若带时间戳，用它算真实端到端延迟；否则用到达间隔估
    if (f.latency !== undefined) remoteLatency = f.latency;

    f._src = st.kind;
    f._line = line.length;
    if (st.rssi !== null && f.rssi === undefined) f.rssi = st.rssi;
    Sim.feed(f);
  }

  /* 把字节流按行切开，容忍 \r\n / \n / 半包 */
  function feedChunk(text) {
    st._buf = (st._buf || '') + text;
    // 防御：单行超过 8K 说明流已经错位，丢弃重来
    if (st._buf.length > 8192) { st._buf = ''; st.drops++; return; }
    const parts = st._buf.split(/\r?\n/);
    st._buf = parts.pop() || '';
    parts.forEach(handleLine);
  }

  function setStatus(state, detail) {
    st.state = state;
    st.detail = detail || '';
    if (state === 'online') { st.t0 = Date.now(); st.retry = 0; }
    bus.emit('link:status', snapshot());
  }

  function snapshot() {
    const dur = st.t0 ? (Date.now() - st.t0) / 1000 : 0;
    return {
      kind: st.kind, state: st.state, label: st.label, detail: st.detail,
      rx: st.rx, bad: st.bad, drops: st.drops,
      fps: dur > 1 ? +(st.rx / dur).toFixed(1) : 0,
      age: st.lastRx ? Date.now() - st.lastRx : null,
      rssi: st.rssi,
      online: st.state === 'online'
    };
  }

  /* 每秒广播一次链路健康度，给 UI 的「帧率 / 丢帧」用 */
  setInterval(() => {
    if (st.state === 'online') bus.emit('link:stats', snapshot());
  }, 1000);

  /* ------------------------------------------------------------
     1) Web Serial —— Arduino Uno / ESP32 经 USB
     ------------------------------------------------------------ */
  const serialSupported = () => !!(navigator.serial && navigator.serial.requestPort);

  /* 浏览器只允许「顶层页面 + 用户手势」访问串口。
     被嵌在预览窗格 / iframe 里时 requestPort() 既不会弹框、也不会 reject，
     promise 一直挂着 —— 表现就是「点了按钮什么都没发生」。
     这种环境靠代码救不回来，只能提前拦下并说清该怎么办。 */
  function serialBlockReason() {
    if (window.top !== window.self) {
      return '这个页面现在是嵌在预览窗格里打开的，浏览器不允许它访问 USB 串口。请用 Edge 或 Chrome 单独打开本页面，再点连接。';
    }
    if (!window.isSecureContext) {
      return '当前地址不被浏览器视为安全来源，禁止访问串口。请直接双击本地 html 文件打开，或用 https 访问。';
    }
    return '';
  }

  /* requestPort 在部分环境（桌面端内嵌 webview）不弹框也不报错，
     必须自己兜一个超时，否则用户会一直等下去。 */
  function requestPortWithTimeout(ms) {
    let timer = null;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        const e = new Error('浏览器没有弹出串口列表。当前窗口可能不允许访问串口，请用 Edge 或 Chrome 单独打开页面。');
        e.code = 'no-picker';
        reject(e);
      }, ms);
    });
    return Promise.race([navigator.serial.requestPort(), timeout])
      .finally(() => clearTimeout(timer));
  }

  async function openSerial(opts) {
    const blocked = serialBlockReason();
    if (blocked) {
      const e = new Error(blocked);
      e.code = 'env';
      throw e;
    }
    if (!serialSupported()) {
      const e = new Error('此浏览器不支持 Web Serial，请用 Chrome / Edge');
      e.code = 'unsupported';
      throw e;
    }
    close(true);
    st.kind = 'serial';
    st.label = 'USB 串口';
    st.manualClose = false;
    setStatus('connecting');

    let port = null;
    try {
      // 之前授权过的端口，免二次选择
      if (opts && opts.reuse) {
        const ports = await navigator.serial.getPorts();
        port = ports[0] || null;
      }
      if (!port) port = await requestPortWithTimeout(15000);
    } catch (e) {
      st.kind = 'sim'; st.label = '内置模拟器';
      const cancelled = e.name === 'NotFoundError';
      setStatus(cancelled ? 'idle' : 'error',
        cancelled ? '未选择串口'
          : e.code === 'no-picker' ? '串口列表未弹出'
            : '串口授权被拒绝');
      throw e;
    }

    st.port = port;
    const baud = (opts && opts.baud) || store.get('link.baud', BAUD);

    try {
      await port.open({ baudRate: baud, bufferSize: 8192, flowControl: 'none' });
    } catch (e) {
      st.kind = 'sim'; st.label = '内置模拟器';
      setStatus('error', '串口被占用？关闭 Arduino IDE 串口监视器后重试');
      throw e;
    }

    // 记号：打开端口会复位 Uno，先静默 2.2 秒
    st.settleUntil = Date.now() + SETTLE_MS;
    st.rx = 0; st.bad = 0; st.drops = 0; st._buf = '';
    setStatus('online', `${baud} baud · 复位中`);
    setTimeout(() => {
      if (st.state === 'online') setStatus('online', `${baud} baud`);
    }, SETTLE_MS);

    Sim.goLive();
    readLoop();
    return { kind: 'serial', baud };
  }

  async function readLoop() {
    const port = st.port;
    if (!port || !port.readable) return;
    st.decoder = new TextDecoder('utf-8');
    while (port.readable && !st.manualClose) {
      const reader = port.readable.getReader();
      st.reader = reader;
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            feedChunk(st.decoder.decode(value, { stream: true }));
          }
        }
      } catch (e) {
        if (!st.manualClose) setStatus('error', '读取中断：' + (e.message || e.name));
      } finally {
        try { reader.releaseLock(); } catch (e) {}
      }
      break;
    }
  }

  /* ------------------------------------------------------------
     2) WebSocket —— ESP32-CAM 走 WiFi
     ------------------------------------------------------------ */
  const lastWsUrl = () => store.get('link.ws', 'ws://192.168.4.1:81/');

  function openWs(url) {
    close(true);
    st.kind = 'ws';
    st.label = 'WiFi 直连';
    st.manualClose = false;
    setStatus('connecting', url || lastWsUrl());

    const target = url || lastWsUrl();
    let ws;
    try {
      ws = new WebSocket(target);
    } catch (e) {
      setStatus('error', '地址格式不对：' + target);
      throw e;
    }
    st.ws = ws;

    ws.onopen = () => {
      store.set('link.ws', target);
      st.rx = 0; st.bad = 0; st._buf = '';
      st.settleUntil = 0;
      setStatus('online', target);
      Sim.goLive();
      send('HELLO');
    };
    ws.onmessage = ev => {
      if (typeof ev.data === 'string') {
        // 一帧可能含多行
        if (ev.data.indexOf('\n') >= 0) feedChunk(ev.data);
        else handleLine(ev.data);
      }
    };
    ws.onerror = () => {
      setStatus('error', '连不上 ' + target + '（检查是否同网段 / 防火墙）');
    };
    ws.onclose = () => {
      if (st.manualClose) return;
      setStatus('closed', '链路已断开，5 秒后重试');
      scheduleRetry(() => openWs(target));
    };
    return { kind: 'ws', url: target };
  }

  function scheduleRetry(fn) {
    clearTimeout(st.retryTimer);
    if (st.retry >= 5) {
      st.retry = 0;
      setStatus('closed', '重试 5 次未成功，已回落到模拟数据');
      fallbackToSim();
      return;
    }
    st.retry++;
    const wait = Math.min(8000, 1200 * st.retry);
    st.retryTimer = setTimeout(() => { if (!st.manualClose) fn(); }, wait);
  }

  /* ------------------------------------------------------------
     3) Web Bluetooth —— 复用 ble.js
     ------------------------------------------------------------ */
  let bleBound = false;

  async function openBle() {
    if (!ZT.ble || !ZT.ble.supported()) {
      const e = new Error('此浏览器不支持 Web Bluetooth');
      e.code = 'unsupported';
      throw e;
    }
    close(true);
    st.kind = 'ble';
    st.label = '蓝牙直连';
    st.manualClose = false;
    setStatus('connecting', '等待选择设备…');

    if (!bleBound) {
      bleBound = true;
      bus.on('ble:frame', f => {
        if (st.kind !== 'ble' || st.state !== 'online') return;
        if (Date.now() < st.settleUntil) return;
        st.rx++;
        st.lastRx = Date.now();
        const g = Object.assign({}, f, { _src: 'ble' });
        Sim.feed(g);
      });
      bus.on('ble:status', s => {
        if (st.kind !== 'ble') return;
        if (s.connected) {
          st.settleUntil = 0;
          setStatus('online', s.name || 'BLE');
          Sim.goLive();
        } else if (!st.manualClose) {
          setStatus('closed', s.reason === 'link-lost' ? '蓝牙断开' : '已断开');
          bus.emit('link:down', snapshot());
        }
      });
    }

    const d = await ZT.ble.connect();
    return { kind: 'ble', name: d && d.name };
  }

  /* ------------------------------------------------------------
     4) 模拟兜底
     ------------------------------------------------------------ */
  function fallbackToSim() {
    st.kind = 'sim';
    st.label = '内置模拟器';
    setStatus('idle', '');
    Sim.goSim();
  }

  function openSim() {
    close(true);
    fallbackToSim();
    return { kind: 'sim' };
  }

  /* HTTP 轮询：从 VPS 服务器读实时数据（演示用，不经过浏览器串口） */
  let httpTimer = null;
  function openHttp(baseUrl) {
    close(true);
    st.kind = 'http';
    st.label = '服务器 ' + baseUrl;
    setStatus('idle', '连接中');

    const tick = async () => {
      try {
        const r = await fetch(baseUrl + '/data', { cache: 'no-store' });
        const d = await r.json();
        // 拼成和固件一样的帧，复用 handleLine
        const frame = 'F=' + d.F + ',L=' + d.L + ',RT=' + d.RT + ',RN=' + d.RN +
                      ',AX=' + d.AX + ',AY=' + d.AY + ',AZ=' + d.AZ +
                      ',P=' + d.P + ',R=' + d.R + ',LUX=' + d.LUX;
        handleLine(frame);
        if (d.online) setStatus('ok', '在线 ' + d.age + 's');
        else setStatus('warn', d.ts ? '离线 ' + Math.round(d.age) + 's' : '等待数据');
      } catch (e) {
        setStatus('err', '连不上服务器');
      }
    };
    tick();
    httpTimer = setInterval(tick, 500);
    return { kind: 'http' };
  }

  /* ------------------------------------------------------------
     统一入口
     ------------------------------------------------------------ */
  async function open(kind, opts) {
    st.manualClose = false;
    clearTimeout(st.retryTimer);
    switch (kind) {
      case 'serial': return openSerial(opts);
      case 'ws': return openWs(opts && opts.url);
      case 'ble': return openBle();
      case 'sim': return openSim();
      case 'http': return openHttp(opts && opts.url || 'http://10.1.88.112:8001');
      default: throw new Error('未知链路类型: ' + kind);
    }
  }

  function close(silent) {
    st.manualClose = true;
    clearTimeout(st.retryTimer);
    if (httpTimer) { clearInterval(httpTimer); httpTimer = null; }
    try { if (st.reader) st.reader.cancel(); } catch (e) {}
    try { if (st.port) st.port.close(); } catch (e) {}
    try { if (st.ws && st.ws.readyState <= 1) st.ws.close(); } catch (e) {}
    if (st.kind === 'ble' && ZT.ble) { try { ZT.ble.disconnect(); } catch (e) {} }
    st.port = null; st.ws = null; st.reader = null; st._buf = '';
    st.retry = 0;
    if (!silent) {
      st.kind = 'sim'; st.label = '内置模拟器';
      setStatus('idle', '已断开');
    }
  }

  /* 下行指令：调参、校准、OTA 都走这里 */
  async function send(cmd) {
    const s = String(cmd).trim() + '\n';
    if (st.kind === 'serial' && st.port && st.port.writable) {
      const w = st.port.writable.getWriter();
      await w.write(new TextEncoder().encode(s));
      w.releaseLock();
      return true;
    }
    if (st.kind === 'ws' && st.ws && st.ws.readyState === 1) {
      st.ws.send(s.trim());
      return true;
    }
    if (st.kind === 'ble' && ZT.ble) return ZT.ble.send(cmd);
    return false;
  }

  const caps = () => ({
    serial: serialSupported(),
    ws: !!window.WebSocket,
    ble: !!(ZT.ble && ZT.ble.supported()),
    http: !!window.fetch
  });

  return {
    open, close, send, snapshot, parseLine, caps,
    get state() { return st; },
    get supported() { return caps(); },
    lastWsUrl
  };
})();

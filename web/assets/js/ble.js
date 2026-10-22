/* ============================================================
   知途 ZHI TU — BLE 连接层
   真机：Web Bluetooth 连接 ESP32 的 Nordic-UART 风格串口特征，
       按行解析 "F=,L=,D=,AX=,AY=,AZ=,P=,R=,LUX=,BAT=,AI=,CONF=" 遥测帧。
   降级：浏览器不支持 / 无设备时，自动回落到内置遥测模拟器，
       界面标注「模拟」以免误判为真实数据。
   ============================================================ */
window.ZT = window.ZT || {};
window.ZT.ble = (function () {
  const U = ZT.U;
  const bus = ZT.bus;

  // Nordic UART Service —— ESP32 常见透传实现，可在固件侧自定义
  const SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const TX_CHAR = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'; // 设备 → 手机 notify
  const RX_CHAR = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'; // 手机 → 设备 write

  let device = null, server = null, txChar = null, rxChar = null;
  let buffer = '';
  let keepAlive = null;

  const supported = () => !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

  /* 蓝牙适配器是否打开。关着的时候直接告诉用户开蓝牙，
     而不是弹一个空列表让他等三十秒 —— 这是最常见的一类失败。 */
  async function availability() {
    try {
      if (!supported()) return false;
      if (!navigator.bluetooth.getAvailability) return true;
      return await navigator.bluetooth.getAvailability();
    } catch (e) {
      return true;   // 查询失败时不阻塞连接，交给 requestDevice 报真实错误
    }
  }

  function parseLine(line) {
    line = line.trim();
    if (!line) return null;

    // 支持 JSON 帧
    if (line[0] === '{') {
      try { return normalize(JSON.parse(line)); } catch (e) { return null; }
    }

    // 支持 key=value 帧
    const o = {};
    line.split(/[,;]/).forEach(part => {
      const m = part.split('=');
      if (m.length === 2) o[m[0].trim().toUpperCase()] = m[1].trim();
    });
    if (!Object.keys(o).length) return null;
    return normalize({
      front: o.F, left: o.L, down: o.D,
      ax: o.AX, ay: o.AY, az: o.AZ,
      pitch: o.P, roll: o.R,
      lux: o.LUX, bat: o.BAT, temp: o.T,
      aiTop: o.AI, conf: o.CONF, latency: o.LAT
    });
  }

  function normalize(raw) {
    const n = v => (v === undefined || v === null || isNaN(+v)) ? null : +v;
    const f = {
      ts: Date.now(),
      front: n(raw.front) ?? n(raw.F) ?? 0,
      left: n(raw.left) ?? n(raw.L) ?? 0,
      down: n(raw.down) ?? n(raw.D) ?? 0,
      ax: n(raw.ax) ?? 0, ay: n(raw.ay) ?? 0, az: n(raw.az) ?? 0,
      pitch: n(raw.pitch) ?? 0, roll: n(raw.roll) ?? 0,
      lux: n(raw.lux) ?? 0,
      bat: n(raw.bat) ?? 0,
      temp: n(raw.temp) ?? 0,
      latency: n(raw.latency) ?? 0,
      fps: n(raw.fps) ?? 0,
      aiTop: raw.aiTop || 'wall',
      ai: raw.ai || { wall: 0, person: 0, stair: 0, door: 0 },
      state: raw.state || 'safe',
      scene: raw.scene || 'live',
      _src: 'ble'
    };
    return f;
  }

  async function connect(opts) {
    if (!supported()) {
      const err = new Error('此浏览器不支持 Web Bluetooth');
      err.code = 'unsupported';
      throw err;
    }
    // 必须由用户手势触发
    device = await navigator.bluetooth.requestDevice({
      filters: [
        { namePrefix: 'ZhituCane' },
        { namePrefix: 'ZT-' },
        { namePrefix: 'Zhitu' }
      ],
      optionalServices: [SERVICE]
    });

    device.addEventListener('gattserverdisconnected', onDisconnect);

    server = await device.gatt.connect();
    const svc = await server.getPrimaryService(SERVICE);

    try { txChar = await svc.getCharacteristic(TX_CHAR); } catch (e) {
      const err = new Error('未找到遥测特征值，请检查固件服务 UUID');
      err.code = 'no-char';
      throw err;
    }
    try { rxChar = await svc.getCharacteristic(RX_CHAR); } catch (e) { rxChar = null; }

    await txChar.startNotifications();
    txChar.addEventListener('characteristicvaluechanged', onData);

    device._connectedAt = Date.now();
    bus.emit('ble:status', { connected: true, name: device.name || 'ZhituCane' });

    // 定期心跳，读取电量（若固件支持）
    keepAlive = setInterval(() => {
      if (!device || !device.gatt.connected) return;
      send('PING').catch(() => {});
    }, 15000);

    return { name: device.name, id: device.id };
  }

  function onData(e) {
    const v = e.target.value;
    let text = '';
    try {
      text = new TextDecoder('utf-8').decode(v);
    } catch (err) {
      for (let i = 0; i < v.byteLength; i++) text += String.fromCharCode(v.getUint8(i));
    }
    buffer += text;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';
    if (buffer.length > 4096) buffer = '';
    lines.forEach(l => {
      const f = parseLine(l);
      if (f) bus.emit('ble:frame', f);
    });
  }

  function onDisconnect() {
    clearInterval(keepAlive);
    txChar = null; rxChar = null; server = null;
    bus.emit('ble:status', { connected: false, reason: 'link-lost' });
  }

  async function disconnect() {
    clearInterval(keepAlive);
    try { if (device && device.gatt.connected) device.gatt.disconnect(); } catch (e) {}
    device = null;
    bus.emit('ble:status', { connected: false, reason: 'user' });
  }

  async function send(cmd) {
    if (!rxChar) throw new Error('无可写特征值');
    const data = new TextEncoder().encode(cmd + '\n');
    await rxChar.writeValue(data);
    return true;
  }

  /* 参数下发：把调参结果写回固件（阈值等） */
  async function pushParams(p) {
    const cmd = `CFG:${JSON.stringify(p)}`;
    if (!rxChar) {
      // 模拟模式：本地确认
      await U.sleep(240);
      return { ok: true, mode: 'sim', cmd };
    }
    await send(cmd);
    return { ok: true, mode: 'ble', cmd };
  }

  return {
    connect, disconnect, send, pushParams,
    supported, availability,
    parseLine,
    get info() { return device ? { name: device.name, id: device.id } : null; }
  };
})();

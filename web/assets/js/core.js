/* ============================================================
   知途 ZHI TU — 核心层
   1) 事件总线  2) 本地存储  3) 加密保险箱(Web Crypto AES-GCM)
   4) 防篡改审计链  5) 设备遥测模拟器  6) 语音播报
   ============================================================ */
window.ZT = (function () {
  'use strict';

  /* ---------------- 工具 ---------------- */
  const U = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    rnd: (a, b) => a + Math.random() * (b - a),
    pick: arr => arr[(Math.random() * arr.length) | 0],
    pad: n => String(n).padStart(2, '0'),
    hhmmss: d => `${U.pad(d.getHours())}:${U.pad(d.getMinutes())}:${U.pad(d.getSeconds())}`,
    hhmm: d => `${U.pad(d.getHours())}:${U.pad(d.getMinutes())}`,
    dateKey: d => `${d.getFullYear()}-${U.pad(d.getMonth() + 1)}-${U.pad(d.getDate())}`,
    uid: () => Math.random().toString(36).slice(2, 10),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    // 简单稳定散列，用于审计链
    fnv: str => {
      let h = 0x811c9dc5;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = (h * 0x01000193) >>> 0;
      }
      return h.toString(16).padStart(8, '0');
    },
    fmtDur: sec => {
      sec = Math.round(sec);
      const h = (sec / 3600) | 0, m = ((sec % 3600) / 60) | 0;
      return h > 0 ? `${h} 小时 ${m} 分` : `${m} 分 ${sec % 60} 秒`;
    }
  };

  /* ---------------- 事件总线 ---------------- */
  const bus = (() => {
    const map = new Map();
    return {
      on(evt, fn) {
        if (!map.has(evt)) map.set(evt, new Set());
        map.get(evt).add(fn);
        return () => map.get(evt).delete(fn);
      },
      emit(evt, data) {
        const s = map.get(evt);
        if (s) s.forEach(fn => { try { fn(data); } catch (e) { console.warn('[bus]', e); } });
      }
    };
  })();

  /* ---------------- 普通本地存储（非敏感） ---------------- */
  const store = {
    get(k, dft) {
      try {
        const v = localStorage.getItem('zt.' + k);
        return v === null ? dft : JSON.parse(v);
      } catch (e) { return dft; }
    },
    set(k, v) {
      try { localStorage.setItem('zt.' + k, JSON.stringify(v)); } catch (e) {}
    },
    del(k) { try { localStorage.removeItem('zt.' + k); } catch (e) {} },
    clearAll() {
      try {
        Object.keys(localStorage).filter(k => k.startsWith('zt.')).forEach(k => localStorage.removeItem(k));
      } catch (e) {}
    }
  };

  /* ---------------- 加密保险箱 ----------------
     真实实现：PBKDF2-SHA256(120k 迭代) 派生长度 256 位密钥，
     AES-GCM 加密敏感数据后写入 localStorage。
     密钥仅存于内存，页面关闭即失效 —— 服务端不可解、本地也无明文。
  --------------------------------------------------- */
  const vault = (() => {
    const enc = new TextEncoder();
    const dec = new TextDecoder();
    let key = null;         // CryptoKey | null
    let unlockedAt = 0;

    const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
    const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

    async function derive(passphrase, saltB64) {
      const salt = unb64(saltB64);
      const base = await crypto.subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
      return crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt, iterations: 120000, hash: 'SHA-256' },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    }

    async function create(passphrase) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = b64(salt);
      key = await derive(passphrase, saltB64);
      unlockedAt = Date.now();
      store.set('vault.meta', { salt: saltB64, algo: 'PBKDF2-SHA256 / AES-256-GCM', iter: 120000, created: Date.now() });
      return true;
    }

    async function unlock(passphrase) {
      const meta = store.get('vault.meta');
      if (!meta) return false;
      key = await derive(passphrase, meta.salt);
      const probe = store.get('vault.probe');
      if (probe) {
        try { await decryptRaw(probe); } catch (e) { key = null; return false; }
      } else {
        await put('__probe', { ok: 1 });
      }
      unlockedAt = Date.now();
      return true;
    }

    function lock() { key = null; unlockedAt = 0; }
    function isUnlocked() { return !!key; }
    function info() { return store.get('vault.meta', null); }

    async function encryptRaw(obj) {
      if (!key) throw new Error('vault-locked');
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(obj)));
      return { iv: b64(iv), ct: b64(ct), v: 1 };
    }
    async function decryptRaw(pack) {
      if (!key) throw new Error('vault-locked');
      const pt = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(pack.iv) }, key, unb64(pack.ct)
      );
      return JSON.parse(dec.decode(pt));
    }

    async function put(k, obj) {
      const pack = await encryptRaw(obj);
      store.set('vault.' + k, pack);
      if (k === '__probe') store.set('vault.probe', pack);
      return true;
    }
    async function get(k, dft) {
      const pack = store.get('vault.' + k);
      if (!pack) return dft;
      try { return await decryptRaw(pack); } catch (e) { return dft; }
    }

    function wipe() {
      Object.keys(localStorage)
        .filter(k => k.startsWith('zt.vault.'))
        .forEach(k => localStorage.removeItem(k));
      key = null; unlockedAt = 0;
    }

    return { create, unlock, lock, isUnlocked, info, put, get, wipe, get unlockedAt() { return unlockedAt; } };
  })();

  /* ---------------- 防篡改审计链 ----------------
     每条记录 = hash(前一条hash + 本条的 时间/动作/主体)
     任何历史记录被改动，链条即断裂，校验可发现。
  ---------------------------------------------- */
  const audit = (() => {
    const KEY = 'audit.chain';
    function chain() { return store.get(KEY, []); }

    function append(action, target, detail, when) {
      const c = chain();
      const prev = c.length ? c[c.length - 1].hash : '00000000';
      const ts = when || Date.now();
      const rec = {
        id: U.uid(), ts, action, target: target || '—', detail: detail || '',
        prev, hash: ''
      };
      rec.hash = U.fnv(prev + ts + action + rec.target + rec.detail);
      c.push(rec);
      if (c.length > 400) c.shift();
      store.set(KEY, c);
      bus.emit('audit:new', rec);
      return rec;
    }

    function verify() {
      const c = chain();
      let prev = '00000000';
      for (let i = 0; i < c.length; i++) {
        const r = c[i];
        if (r.prev !== prev) return { ok: false, at: i, reason: '链路指针断裂' };
        const expect = U.fnv(prev + r.ts + r.action + r.target + r.detail);
        if (expect !== r.hash) return { ok: false, at: i, reason: '记录内容被修改' };
        prev = r.hash;
      }
      return { ok: true, count: c.length, head: prev };
    }

    return { append, verify, chain };
  })();

  /* ---------------- 设备遥测模拟器 ----------------
     忠实复刻文档里的硬件行为：
     3×HC-SR04 前方/左侧/朝下、MPU6050 六轴、光敏电阻、
     ESP32-CAM YOLOv8n 4 分类、DFPlayer 语音、18650 供电。
  ---------------------------------------------- */
  const AI_CLASSES = [
    { key: 'wall',   name: '墙体',   code: 'WALL' },
    { key: 'person', name: '行人',   code: 'PSN' },
    { key: 'stair',  name: '台阶',   code: 'STR' },
    { key: 'door',   name: '门/通道', code: 'DOR' }
  ];

  /* 播报文案统一在这里定义。
     原则：一句话说清「哪里 + 什么 + 怎么办」，不超过 12 个字。
     长句子会拖慢行走节奏，用户等不到重点就已经撞上去了。 */
  const VOICE = {
    obstacle_warn: '前方有障碍',
    obstacle_crit: '正前方，请停下',
    left: '左前方有障碍',
    right: '右前方有障碍',
    both: '左右两侧都有障碍',
    step: '注意脚下，有台阶',
    fall: '检测到跌倒',
    fall_cancel: '报警已取消',
    fall_alarm: '已呼叫紧急联系人',
    night: '环境较暗，灯已开',
    battery: '电量低，请充电',
    connected: '引路杖已连接',
    ok: '道路畅通'
  };

  const Sim = (() => {
    const listeners = new Set();
    let timer = null;
    const S = {
      running: false, mode: 'sim', scene: 'corridor',
      hist: [],
      front: 165, left: 120, right: 130, down: 20,
      ax: 0.02, ay: 0.01, az: 0.98,
      pitch: 3, roll: -2,
      lux: 420, bat: 87.4, temp: 31.2,
      spo2: 97.4, hr: 74,          // MAX30102 血氧 / 心率
      faults: { ultra: false, imu: false, spo2: false },
      /* 能力位：没装向下探头时，down 是 null 而不是 0。
         0 会被当成「贴地」，反过来误报台阶；null 只会显示「未装」。
         spo2 同理：false = 没接血氧板，UI 说「未接入」；
         true 但读数为 0 = 板在、手没盖好，UI 说「未采集」。 */
      caps: { down: true, right: true, spo2: true },
      /* 预警阈值：设置页改的是这里，不是 UI 上的假开关 */
      thr: { warn: 75, crit: 30, side: 40, down: 40 },
      ai: { wall: .72, person: .11, stair: .08, door: .09 },
      fps: 28.4, latency: 196, cpu: 41,
      state: 'safe', fallPhase: 0,
      t0: Date.now(), frames: 0, steps: 0, avoids: 0,
      lastEvent: null
    };
    const votes = { wall: 0, person: 0, stair: 0, door: 0 };
    let target = { front: 165, left: 120, right: 130, down: 20 };
    let sceneLeft = 0;
    let lastTrig = {};

    function fire(kind, label, level, voiceKey, minGap) {
      if (S.silent) return;
      const now = Date.now();
      const gap = minGap || 2600;
      if (lastTrig[kind] && now - lastTrig[kind] < gap) return;
      lastTrig[kind] = now;
      const ev = {
        id: U.uid(), ts: now, kind, label, level,
        voice: voiceKey ? VOICE[voiceKey] : null,
        snapshot: { front: Math.round(S.front), left: Math.round(S.left), right: S.right === null ? null : Math.round(S.right), down: S.down === null ? null : Math.round(S.down) }
      };
      S.lastEvent = ev;
      bus.emit('sim:event', ev);
      pushLog(ev);
    }

    function pushLog(ev) {
      const line = `[${U.hhmmss(new Date(ev.ts))}] ${ev.kind.toUpperCase().padEnd(12)} ` +
        `F=${ev.snapshot.front}cm L=${ev.snapshot.left}cm R=${ev.snapshot.right == null ? '--' : ev.snapshot.right}cm D=${ev.snapshot.down == null ? '--' : ev.snapshot.down}cm :: ${ev.label}`;
      bus.emit('sim:log', line);
    }

    /* 场景切换：走廊 / 障碍 / 行人 / 台阶 / 夜间 / 路口 */
    function nextScene() {
      const pool = [
        { name: 'corridor', dur: 9000,  front: [150, 210], left: [78, 122],  right: [85, 130],  down: [18, 24], lux: [380, 520], ai: 'wall' },
        { name: 'obstacle', dur: 7000,  front: [22, 48],   left: [70, 110],  right: [96, 140],  down: [18, 22], lux: [380, 520], ai: 'wall' },
        { name: 'person',   dur: 7000,  front: [55, 90],   left: [48, 78],   right: [34, 62],   down: [18, 22], lux: [380, 520], ai: 'person' },
        { name: 'stair',    dur: 6000,  front: [140, 190], left: [96, 132],  right: [102, 138], down: [42, 62], lux: [340, 480], ai: 'stair' },
        { name: 'night',    dur: 9000,  front: [130, 180], left: [88, 118],  right: [92, 124],  down: [18, 24], lux: [12, 60],  ai: 'door' },
        { name: 'crossing', dur: 8000,  front: [110, 160], left: [108, 148], right: [104, 144], down: [18, 22], lux: [200, 340], ai: 'door' }
      ];
      // 按一条真实路线顺序推进，而不是随机跳：这样波形会呈现
      // 「通畅 → 行人 → 障碍 → 通畅 → 台阶 → 夜间路口」的自然起伏。
      S.sceneIdx = ((S.sceneIdx || 0) + 1) % pool.length;
      const s = pool[S.sceneIdx];
      S.scene = s.name;
      sceneLeft = s.dur;
      target.front = U.rnd(s.front[0], s.front[1]);
      target.left = U.rnd(s.left[0], s.left[1]);
      target.right = U.rnd(s.right[0], s.right[1]);
      target.down = U.rnd(s.down[0], s.down[1]);
      // AI 概率分布随之偏移
      const base = { wall: .12, person: .12, stair: .12, door: .12 };
      const ai = { ...base };
      ai[s.ai] = U.rnd(.50, .72);
      const rest = 1 - ai[s.ai];
      const others = Object.keys(ai).filter(k => k !== s.ai);
      others.forEach((k, i) => { ai[k] = i === 0 ? rest * .6 : rest * .4 / (others.length - 1); });
      S.aiTarget = ai;
      bus.emit('sim:scene', s.name);
    }

    /* ------------------------------------------------------------
       事件判定：真机与模拟共用同一套规则，
       保证「同一组距离读数」在两种数据源下产生同样的告警。
       ------------------------------------------------------------ */
    function judge() {
      if (S.fallPhase === 0) {
        const T = S.thr;
        let st = 'safe';
        const hasDown = S.caps.down && S.down !== null;
        if (S.front < T.crit) { st = 'danger'; fire('obstacle_crit', '正前方 ' + Math.round(S.front) + 'cm，急停', 'danger', 'obstacle_crit', 4200); S.avoids++; }
        else if (S.front < T.warn) { st = 'warn'; fire('obstacle_warn', '前方障碍接近，轻震提示', 'warn', 'obstacle_warn', 3800); }
        /* 侧向：两侧同时变窄时必须合并成一句。
           否则会先播「向右避让」再播「向左避让」，两句互相打架，
           盲人会在窄门口原地犹豫 —— 这比不提醒更危险。 */
        const nL = S.left < T.side, nR = S.right !== null && S.right < T.side;
        if (nL && nR) {
          st = st === 'safe' ? 'warn' : st;
          fire('side_both', '左右两侧都窄，减速直行', 'warn', 'both', 3800);
        } else if (nL) {
          st = st === 'safe' ? 'warn' : st;
          fire('side_left', '左前方障碍，右侧震动引导', 'warn', 'left', 3800);
        } else if (nR) {
          st = st === 'safe' ? 'warn' : st;
          fire('side_right', '右前方障碍，左侧震动引导', 'warn', 'right', 3800);
        }
        if (hasDown && S.down > T.down) { st = 'danger'; fire('step', '地面高度突变，判定台阶', 'danger', 'step', 7000); S.steps++; }
        if (S.lux < 300 && !lastTrig.night) { fire('night', '照度不足，LED 警示灯点亮', 'info', 'night'); }
        if (S.bat !== null && S.bat < 20 && !lastTrig.battery) { fire('battery', '电量低于 20%', 'warn', 'battery'); }
        if (S.front > 120 && S.left > 100 && (S.right === null || S.right > 100) && (!hasDown || S.down < 26) && st === 'safe' && !lastTrig.clear && Math.random() < .012) {
          fire('clear', '道路畅通', 'info', null);
        }
        S.state = st;
      }
    }

    function tick() {
      const dt = 0.12;
      sceneLeft -= dt * 1000;
      if (sceneLeft <= 0 && S.fallPhase === 0) nextScene();

      // —— 超声波：目标逼近 + 噪声
      S.front = U.lerp(S.front, target.front, 0.09) + U.rnd(-1.6, 1.6);
      S.left = U.lerp(S.left, target.left, 0.08) + U.rnd(-1.4, 1.4);
      S.right = U.lerp(S.right, target.right, 0.085) + U.rnd(-1.4, 1.4);
      S.down = U.lerp(S.down, target.down, 0.12) + U.rnd(-.5, .5);
      S.front = U.clamp(S.front, 12, 240);
      S.left = U.clamp(S.left, 12, 220);
      S.right = U.clamp(S.right, 12, 220);
      S.down = U.clamp(S.down, 8, 90);

      // —— 光敏
      const luxT = target.lux || 420;
      S.lux = U.lerp(S.lux, luxT, 0.03) + U.rnd(-3, 3);
      S.lux = U.clamp(S.lux, 2, 700);

      // —— MPU6050：加速度 + 姿态角
      if (S.fallPhase > 0) {
        S.ax = U.rnd(1.6, 2.8); S.az = U.rnd(-.6, .4);
        S.pitch = U.lerp(S.pitch, 78, .3);
        S.roll = U.lerp(S.roll, U.rnd(-40, 40), .2);
      } else {
        S.ax = U.rnd(-.12, .12);
        S.ay = U.rnd(-.10, .10);
        S.az = 0.98 + U.rnd(-.06, .06);
        S.pitch = U.lerp(S.pitch, 2 + Math.sin(Date.now() / 900) * 4, .12);
        S.roll = U.lerp(S.roll, Math.cos(Date.now() / 1100) * 3, .12);
      }

      // —— AI 概率平滑逼近
      if (S.aiTarget) {
        Object.keys(S.ai).forEach(k => {
          S.ai[k] = U.lerp(S.ai[k], S.aiTarget[k], 0.06);
        });
      }
      const top = Object.entries(S.ai).sort((a, b) => b[1] - a[1])[0];
      votes[top[0]] = (votes[top[0]] || 0) + 1;

      // —— 性能抖动
      S.fps = U.clamp(S.fps + U.rnd(-.6, .6), 22, 31);
      S.latency = U.clamp(S.latency + U.rnd(-6, 6), 168, 245);
      S.cpu = U.clamp(S.cpu + U.rnd(-1.5, 1.5), 32, 68);
      S.temp = U.clamp(S.temp + U.rnd(-.05, .05), 29, 38);

      // —— 电量
      S.bat = Math.max(0, S.bat - 0.0016);

      // —— MAX30102：血氧 / 心率
      // 心率随意图变化：走路和遇险时上浮，静息回落。血氧只在小范围浮动，
      // 真机上这个值会更稳，模拟器不能做得像心电图一样跳，否则读数没有参考价值。
      if (S.faults.spo2) {
        S.spo2 = 0; S.hr = 0;
      } else {
        const exert = (S.scene === 'crossing' || S.scene === 'obstacle' || S.scene === 'stair') ? 7 : 0;
        const hrT = 72 + exert + Math.sin(Date.now() / 7000) * 4;
        S.hr = U.clamp(U.lerp(S.hr || hrT, hrT, 0.035) + U.rnd(-1.4, 1.4), 52, 140);
        S.spo2 = U.clamp(U.lerp(S.spo2 || 97.4, 97.6 - (exert ? 0.8 : 0), 0.05) + U.rnd(-.22, .22), 86, 100);
      }

      // 超声波探头故障：读数卡死在同一个值不再变化
      if (S.faults.ultra) { S.front = 400; S.left = 400; S.right = S.caps.right ? 400 : null; S.down = S.caps.down ? 0 : null; }

      // —— 事件判定（与真机共用同一套规则）
      judge();

      // —— 摔倒阶段机：0 正常 / 1 倒计时 3s / 2 报警中
      if (S.fallPhase === 1) {
        S.fallCountdown -= dt;
        if (S.fallCountdown <= 0) { S.fallPhase = 2; S.state = 'danger'; fire('fall_alarm', '3 秒未取消，已推送紧急联系人', 'danger', 'fall_alarm'); }
      } else if (S.fallPhase === 2) {
        S.fallAlarmLeft -= dt;
        if (S.fallAlarmLeft <= 0) { S.fallPhase = 0; S.state = 'safe'; target.front = 170; }
      }

      S.frames++;
      publish();
    }

    /* 统一出口：所有帧（模拟 / 真机）都从这里进历史与订阅者 */
    function publish() {
      const frame = snapshot();
      // 保留最近 360 帧，供图表切页时回填，避免每次进页面都要等波形长出来
      S.hist.push(frame);
      if (S.hist.length > 360) S.hist.shift();
      listeners.forEach(fn => { try { fn(frame); } catch (e) {} });
      bus.emit('sim:frame', frame);
      return frame;
    }

    /* ------------------------------------------------------------
       真机数据注入
       串口 / BLE / WebSocket 收到的任意格式帧，经归一化后写进 S，
       再走与模拟器完全相同的判定与广播路径 —— 上层页面无需感知来源。
       ------------------------------------------------------------ */
    function feed(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const num = v => (v === undefined || v === null || v === '' || isNaN(+v)) ? null : +v;
      const take = (k, min, max) => {
        const v = num(raw[k]);
        if (v === null) return;
        S[k] = (min === undefined) ? v : U.clamp(v, min, max);
      };

      // 超声波（cm）/ 加速度（g）/ 姿态（deg）/ 环境（lux, %）
      take('front', 0, 400); take('left', 0, 400);
      /* RN=0 表示没装右探头：此时绝不能拿模拟值充数，
         否则界面会一直念「右前方 1.3 米」，其实那个方向根本没测过。
         和 DN 一样走能力位，装了探头 RN=1 就自动恢复三路。 */
      if (raw.hasRight !== undefined) S.caps.right = !!Number(raw.hasRight);
      if (S.caps.right) take('right', 0, 400);
      else S.right = null;
      /* DN=0 先处理，避免把「没装探头」的 0 当成贴地距离 */
      if (raw.hasDown !== undefined) S.caps.down = !!Number(raw.hasDown);
      if (S.caps.down) take('down', 0, 200);
      else S.down = null;
      take('ax', -8, 8); take('ay', -8, 8); take('az', -8, 8);
      take('pitch', -180, 180); take('roll', -180, 180);
      take('lux', 0, 5000); take('bat', 0, 100);
      take('temp', -20, 90); take('fps', 0, 120);
      take('latency', 0, 5000); take('cpu', 0, 100);
      /* SP=0：血氧板没接或没认出来。这时 caps.spo2 关掉，页面显示「未接入」，
         而不是「未采集」——两者对用户的含义完全不同。 */
      if (raw.sp !== undefined) S.caps.spo2 = !!Number(raw.sp);
      if (S.caps.spo2) {
        take('spo2', 0, 100); take('hr', 0, 240);
      } else {
        S.spo2 = null; S.hr = null;
      }

      // AI 四分类概率
      if (raw.ai && typeof raw.ai === 'object') {
        const a = {};
        ['wall', 'person', 'stair', 'door'].forEach(k => {
          const v = num(raw.ai[k]);
          if (v !== null) a[k] = U.clamp(v > 1 ? v / 100 : v, 0, 1);
        });
        if (Object.keys(a).length) Object.assign(S.ai, a);
      }
      // 只给了类别没给分布：把该类别顶到 0.9，其余均分，避免图表空转
      if (!raw.ai && raw.aiTop && S.ai[raw.aiTop] !== undefined) {
        const rest = 0.1 / 3;
        Object.keys(S.ai).forEach(k => { S.ai[k] = k === raw.aiTop ? 0.9 : rest; });
      }

      // 摔倒阶段：固件上报优先
      const fp = num(raw.fallPhase);
      if (fp !== null) {
        if (fp === 1 && S.fallPhase === 0) {
          S.fallPhase = 1;
          S.fallCountdown = num(raw.fallLeft) ?? 3;
          fire('fall', 'MPU6050 检测到自由落体 + 姿态翻转，启动 3 秒倒计时', 'danger', 'fall');
        } else if (fp === 2 && S.fallPhase !== 2) {
          S.fallPhase = 2; S.fallAlarmLeft = 6; S.state = 'danger';
          fire('fall_alarm', '3 秒未取消，已推送紧急联系人', 'danger', 'fall_alarm');
        } else if (fp === 0 && S.fallPhase !== 0) {
          S.fallPhase = 0;
        }
      }

      if (raw.scene) S.scene = String(raw.scene);
      if (raw.state) S.state = String(raw.state);

      // 故障位：0x01 超声 / 0x02 陀螺仪 / 0x04 血氧；也接受 "ultra,imu" 这种写法
      if (raw.faultBits !== undefined) {
        const s = String(raw.faultBits).trim();
        const f = { ultra: false, imu: false, spo2: false };
        if (/^(0x)?[0-9a-f]{1,2}$/i.test(s)) {
          const v = parseInt(s, 16);
          f.ultra = !!(v & 1); f.imu = !!(v & 2); f.spo2 = !!(v & 4);
        } else {
          f.ultra = /ultra|us/i.test(s);
          f.imu = /imu|gyro|mpu/i.test(s);
          f.spo2 = /spo2|o2|max/i.test(s);
        }
        S.faults = f;
      }

      S.mode = 'live';
      S._rx = (S._rx || 0) + 1;
      S._lastRx = Date.now();
      const rssi = num(raw.rssi);
      if (rssi !== null) S._rssi = rssi;
      S.frames++;

      judge();
      return publish();
    }

    /* 切换到真机模式：停掉模拟定时器，清空模拟历史 */
    function goLive() {
      if (timer) { clearInterval(timer); timer = null; }
      S.running = false;
      S.mode = 'live';
      S.hist.length = 0;
      lastTrig = {};
      bus.emit('sim:mode', 'live');
    }

    /* 回落模拟：真机断开时调用 */
    function goSim() {
      S.mode = 'sim';
      S.caps.down = true;        // 模拟器三路齐全，含脚下
      S.caps.right = true;
      if (S.down === null) S.down = 20;
      if (S.right === null) S.right = 130;
      S.hist.length = 0;
      lastTrig = {};
      bus.emit('sim:mode', 'sim');
      start(120);
    }

    function history(n) {
      return n ? S.hist.slice(-n) : S.hist.slice();
    }

    function snapshot() {
      return {
        ts: Date.now(),
        front: +S.front.toFixed(1), left: +S.left.toFixed(1),
        right: S.right === null ? null : +S.right.toFixed(1),
        down: S.down === null ? null : +S.down.toFixed(1),
        caps: { ...S.caps },
        ax: +S.ax.toFixed(3), ay: +S.ay.toFixed(3), az: +S.az.toFixed(3),
        pitch: +S.pitch.toFixed(1), roll: +S.roll.toFixed(1),
        lux: Math.round(S.lux), bat: +S.bat.toFixed(1), temp: +S.temp.toFixed(1),
        /* caps.spo2=false 时这两个是 null，直接 toFixed 会抛错把整帧渲染打断 */
        spo2: S.spo2 == null ? null : +S.spo2.toFixed(1),
        hr: S.hr == null ? null : Math.round(S.hr),
        faults: { ...S.faults },
        thr: { ...S.thr },
        ai: { ...S.ai }, aiTop: Object.entries(S.ai).sort((a, b) => b[1] - a[1])[0][0],
        fps: +S.fps.toFixed(1), latency: Math.round(S.latency), cpu: Math.round(S.cpu),
        state: S.state, scene: S.scene, fallPhase: S.fallPhase,
        fallLeft: S.fallPhase === 1 ? Math.ceil(S.fallCountdown) : (S.fallPhase === 2 ? Math.ceil(S.fallAlarmLeft) : 0),
        frames: S.frames, steps: S.steps, avoids: S.avoids,
        uptime: Math.floor((Date.now() - S.t0) / 1000),
        src: S.mode === 'live' ? 'live' : 'sim',
        rssi: S._rssi ?? null
      };
    }

    function start(intervalMs) {
      if (S.running) return;
      S.running = true;
      timer = setInterval(tick, intervalMs || 120);
    }
    function stop() { S.running = false; clearInterval(timer); timer = null; }

    function injectFall() {
      if (S.fallPhase) return;
      S.fallPhase = 1; S.fallCountdown = 3; S.fallAlarmLeft = 6;
      S.state = 'danger';
      fire('fall', 'MPU6050 检测到自由落体 + 姿态翻转，启动 3 秒倒计时', 'danger', 'fall');
      bus.emit('sim:fall', { phase: 1 });
    }
    function cancelFall() {
      if (S.fallPhase !== 1) return;
      S.fallPhase = 0; S.state = 'safe';
      fire('fall_cancel', '用户按下取消键，报警已取消', 'info', 'fall_cancel');
      bus.emit('sim:fall', { phase: 0 });
    }
    function inject(kind) {
      if (kind === 'obstacle') { target.front = 24; sceneLeft = 5000; S.scene = 'obstacle'; }
      if (kind === 'left') { target.left = 22; sceneLeft = 5000; }
      if (kind === 'right') { target.right = 22; sceneLeft = 5000; }
      if (kind === 'step') { target.down = 56; sceneLeft = 5000; S.scene = 'stair'; }
      if (kind === 'night') { target.lux = 18; sceneLeft = 6000; S.scene = 'night'; }
    }

    /* 阈值：设置页调用，立刻改变判定，不用重启数据源 */
    function setThresholds(t) {
      if (!t) return;
      if (t.warn != null) S.thr.warn = U.clamp(+t.warn, 30, 200);
      if (t.crit != null) S.thr.crit = U.clamp(+t.crit, 10, 60);
      if (t.side != null) S.thr.side = U.clamp(+t.side, 15, 120);
      if (t.down != null) S.thr.down = U.clamp(+t.down, 20, 90);
      lastTrig = {};
      bus.emit('sim:thr', { ...S.thr });
    }

    /* 传感器故障：ultra / imu / spo2 */
    function setFault(kind, on) {
      if (!(kind in S.faults)) return;
      S.faults[kind] = !!on;
      bus.emit('sim:fault', { kind, on: !!on, faults: { ...S.faults } });
    }

    function warmup(n) {
      const prev = S.silent;
      S.silent = true;
      for (let i = 0; i < (n || 120); i++) tick();
      S.silent = prev;
    }

    return {
      warmup, history,
      start, stop, snapshot, inject, injectFall, cancelFall,
      setThresholds, setFault,
      feed, goLive, goSim,
      onFrame(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      get state() { return S; },
      get mode() { return S.mode; },
      votes
    };
  })();

  /* ---------------- 语音播报（真实 Web Speech） ---------------- */
  const audio = (() => {
    let voice = null;
    let enabled = true;
    const synth = window.speechSynthesis;

    function pickVoice() {
      if (!synth) return;
      const vs = synth.getVoices();
      voice = vs.find(v => /zh[-_]CN/i.test(v.lang) && /female|女|Ting|Xiao|Hui/i.test(v.name))
           || vs.find(v => /zh/i.test(v.lang)) || null;
    }
    if (synth) { pickVoice(); synth.onvoiceschanged = pickVoice; }

    function speak(text, opts) {
      if (!enabled || !synth || !text) return false;
      try {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = (opts && opts.rate) || store.get('a11y.voiceRate', 1.0);
        u.pitch = 1.02;
        if (voice) u.voice = voice;
        u.onstart = () => bus.emit('voice:start', text);
        u.onend = () => bus.emit('voice:end', text);
        synth.speak(u);
        return true;
      } catch (e) { return false; }
    }
    return {
      speak,
      setEnabled(v) { enabled = v; if (!v && synth) synth.cancel(); },
      isEnabled: () => enabled,
      get supported() { return !!synth; }
    };
  })();

  /* ---------------- 设备连接状态 ---------------- */
  const device = {
    id: null, name: '知途引路杖 ZT-01', sn: 'ZT01-2026-A7K3',
    fw: 'v0.4.1-edge', mode: 'sim',   // 'sim' | 'ble'
    connected: false
  };

  return { U, bus, store, vault, audit, Sim, audio, device, VOICE, AI_CLASSES };
})();

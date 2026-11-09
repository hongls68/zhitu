/* ============================================================
   知途 · 用户端逻辑
   ------------------------------------------------------------
   设计前提：使用者看不见屏幕。
     1) 所有操作都是普通按钮，只用系统读屏的双击激活
     2) 每个动作都有语音结果，用户必须知道「点上了没有」
     3) 信息以文字为准，颜色和图形只是给低视力用户的辅助
   ============================================================ */
(function () {
  'use strict';
  const { U, bus, store, vault, audit, Sim, audio } = ZT;
  const AX = ZT.a11y;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const screen = $('#screen');

  AX.init();

  /* ---------------- 设置：先应用，再渲染 ---------------- */
  const a11y = {
    fs: store.get('a11y.fs', 1.15),
    hc: store.get('a11y.hc', false),
    voice: store.get('a11y.voice', true),
    vib: store.get('a11y.vib', 3),
    rate: store.get('a11y.rate', 1.0),
    fall: store.get('a11y.fall', true),
    spo2: store.get('a11y.spo2', true),
    thr: store.get('a11y.thr', 75)
  };
  screen.style.setProperty('--fs', a11y.fs);
  screen.classList.toggle('hc', !!a11y.hc);
  audio.setEnabled(a11y.voice);
  AX.setTts(a11y.voice);
  store.set('a11y.rate', a11y.rate);

  // 阈值直接写进数据层，判定规则跟着变，不是 UI 上的假开关
  Sim.setThresholds({ warn: a11y.thr });

  /* ---------------- 通用 UI ---------------- */
  let toastTimer = null;
  function toast(msg, ms, silent) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 2600);
    // 浮层对看不见的人是无效信息，必须同时进耳朵
    if (!silent) AX.say(msg, { level: 'polite', key: 'toast:' + msg, gap: 900 });
  }

  /* 结果反馈：用户刚按了按钮，必须立刻听到结果，不能排队等。
     同时必须写屏：调试的人多半是看着屏幕的，只有声音等于「点了没反应」。 */
  function confirm(text) {
    AX.sayNow(text);
    toast(text, 4000, true);   // 语音已由 sayNow 说过，这里只补视觉，不重复朗读
  }

  /* ---------------- 弹层 ---------------- */
  let releaseSheetFocus = null;

  function openSheet(html, onMount) {
    const mask = $('#sheetMask');
    const sh = $('#sheet');
    AX.markOpener();
    sh.innerHTML = html;
    mask.hidden = false;
    if (onMount) onMount(sh);
    releaseSheetFocus = AX.trapFocus(sh);

    const head = sh.querySelector('h3, h2');
    if (head) {
      const t = head.textContent.trim();
      mask.setAttribute('aria-label', t || '操作面板');
      // 弹层打开必须自动朗读，否则用户不知道屏幕变了
      AX.say(t, { level: 'polite', key: 'sheet:' + t, gap: 600, force: true });
    }
  }

  function closeSheet() {
    const mask = $('#sheetMask');
    if (mask.hidden) return;
    mask.hidden = true;
    if (releaseSheetFocus) { releaseSheetFocus(); releaseSheetFocus = null; }
    AX.restoreFocus();
  }

  $('#sheetMask').addEventListener('click', e => {
    if (e.target.id === 'sheetMask' || e.target.dataset.close === '1') closeSheet();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSheet();
  });

  /* 浏览器要求震动必须发生在用户操作之后，否则只会打一条控制台警告 */
  let userActed = false;
  ['pointerdown', 'keydown', 'click'].forEach(t => {
    document.addEventListener(t, () => { userActed = true; }, { once: true, capture: true });
  });

  function buzz(pattern) {
    if (!userActed) return;
    if (navigator.vibrate && a11y.vib > 0) {
      try { navigator.vibrate(pattern); } catch (e) {}
    }
  }

  /* ---------------- 视图切换 ---------------- */
  const VIEW_NAME = { guard: '状态页', trip: '出行页', me: '设置页' };

  function go(view, silent) {
    $$('.view').forEach(v => v.classList.toggle('is-active', v.dataset.view === view));
    $$('.tab').forEach(t => {
      const on = t.dataset.go === view;
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-current', on ? 'page' : 'false');
    });
    $('#uMain').scrollTop = 0;
    if (!silent) {
      buzz(12);
      bus.emit('view:change', VIEW_NAME[view] || view);
      if (history.replaceState) history.replaceState(null, '', '#' + view);
    }
  }
  // 只有带 data-go 的才是导航项。求助按钮没有 data-go，
  // 若不守卫会走到 go(undefined)，把所有视图都隐藏掉。
  $$('.tab').forEach(t => {
    if (t.dataset.go) t.addEventListener('click', () => go(t.dataset.go));
  });
  if (location.hash) {
    const v = location.hash.slice(1);
    if (VIEW_NAME[v]) go(v, true);
  }

  /* ============================================================
     设备连接
     焦点顺序第一位。每次操作都有明确的三段式反馈：
     开始 → 「正在扫描蓝牙设备」
     成功 → 「导盲杖已连接」
     失败 → 具体原因 + 「请重试」
     ============================================================ */
  const deviceCard = $('#deviceCard');
  const LIVE = ['ble', 'serial', 'ws'];
  const KIND_NAME = { serial: 'USB 已连接', ws: 'WiFi 已连接', ble: '蓝牙已连接' };
  let linkMode = 'sim';

  function setLink(mode, name) {
    linkMode = LIVE.indexOf(mode) >= 0 ? mode : 'sim';
    ZT.device.mode = linkMode;
    ZT.device.connected = linkMode !== 'sim';

    const live = linkMode !== 'sim';
    const busy = mode === 'busy';

    deviceCard.dataset.mode = live ? 'live' : busy ? 'busy' : 'sim';
    $('#devCardTitle').textContent = live ? '导盲杖已连接' : busy ? '正在连接…' : '连接导盲杖';
    $('#devCardSub').textContent = live ? '点按查看或断开' : busy ? '请稍候' : '点按开始扫描';
    $('#devCardState').textContent = live ? '已连接' : busy ? '连接中' : '未连接';
    deviceCard.setAttribute('aria-label',
      live ? '导盲杖已连接，' + (name || '') + '，点按查看或断开'
           : busy ? '正在连接导盲杖'
           : '连接导盲杖，当前未连接，点按开始扫描');

    const chip = $('#devChip');
    if (chip) chip.textContent = live ? '已连接' : '未连接';
  }
  setLink('sim');

  /* 把浏览器的错误翻译成用户能听懂的一句话 */
  function bleErrorText(err) {
    if (!err) return '连接失败，请重试';
    if (err.code === 'unsupported') return '此浏览器不支持蓝牙，请用 Chrome 打开';
    if (err.code === 'no-char') return '设备不匹配，请确认是知途引路杖';
    switch (err.name) {
      case 'NotFoundError': return '没有选择设备，连接已取消';
      case 'SecurityError': return '连接被系统拒绝，请检查蓝牙权限';
      case 'NetworkError': return '连接超时，请靠近导盲杖重试';
      case 'AbortError': return '连接已取消';
      default: return '连接失败，请重试';
    }
  }

  deviceCard.addEventListener('click', () => {
    if (linkMode !== 'sim') {
      const kind = KIND_NAME[linkMode] || '已连接';
      openSheet(`
        <h3>导盲杖已连接</h3>
        <p class="sh-desc">当前连接方式：${kind}。断开后会自动切到演示数据，避障提示不再实时。</p>
        <div class="row" style="flex-direction:column">
          <button class="btn-2 b-danger" data-act="off">断开连接</button>
          <button class="btn-2 b-ghost" data-close="1">保持连接</button>
        </div>
      `, sh => {
        sh.querySelector('[data-act="off"]').onclick = () => {
          closeSheet();
          quietClose();
          setLink('sim');
          confirm('已断开连接，正在使用演示数据');
        };
      });
      return;
    }

    const canBle = ZT.ble.supported();
    const canSerial = !!(navigator.serial && navigator.serial.requestPort);
    // 预览窗格是 iframe，浏览器不给它串口权限，点了不会弹框
    const inFrame = window.top !== window.self;

    /* 装到桌面：安卓走 beforeinstallprompt，iOS 只能手动「添加到主屏幕」 */
    const P = window.ZT && ZT.pwa;
    const standalone = !!(P && P.installed());
    const canInstall = !!(P && P.canInstall());
    const iosTip = !!(P && P.isIOS());
    const installBtn = standalone ? ''
      : canInstall ? '<button class="btn-2 b-ghost" data-act="install">安装到手机桌面</button>'
      : iosTip ? '<button class="btn-2 b-ghost" data-act="install">安装到手机桌面</button>'
      : '';

    openSheet(`
      <h3>连接导盲杖</h3>
      <p class="sh-desc">${canBle
        ? '请先打开手机蓝牙，并让导盲杖开机。'
        : '当前浏览器不支持蓝牙。请用手机 Chrome 打开，或用 USB 线连接电脑。'}</p>
      ${inFrame && canSerial ? '<p class="sh-desc">USB 串口只能在独立打开的页面里用。现在这个窗口是嵌套的，点下面按钮不会弹串口列表。</p>' : ''}
      ${standalone ? '' : '<p class="sh-desc">把这个页面装到桌面，以后点图标就能打开，不用再找网址。</p>'}
      <div class="row" style="flex-direction:column">
        ${canBle ? '<button class="btn-2 b-primary" data-act="ble">扫描蓝牙设备</button>' : ''}
        ${canSerial ? `<button class="btn-2 b-primary" data-act="serial">${inFrame ? '用 USB 线连接（需单独打开页面）' : '用 USB 线连接'}</button>` : ''}
        ${installBtn}
        <button class="btn-2 b-ghost" data-act="sim">先用演示数据</button>
      </div>
    `, sh => {
      const bleBtn = sh.querySelector('[data-act="ble"]');
      const serBtn = sh.querySelector('[data-act="serial"]');

      if (bleBtn) bleBtn.onclick = async () => {
        closeSheet();
        setLink('busy');
        confirm('正在扫描蓝牙设备');

        // 先查适配器状态：关着蓝牙时直接告诉用户怎么办，不要让系统弹一个空列表
        const on = await ZT.ble.availability();
        if (!on) {
          setLink('sim');
          confirm('蓝牙未打开，请开启手机蓝牙后重试');
          return;
        }
        try {
          await ZT.link.open('ble');
          setLink('ble', '蓝牙');
          confirm('导盲杖已连接');
          audit.append('设备连接', 'BLE', 'user-app');
        } catch (err) {
          setLink('sim');
          confirm(bleErrorText(err));
          audit.append('连接失败', 'BLE', (err && err.name) || 'unknown');
        }
      };

      if (serBtn) serBtn.onclick = async () => {
        closeSheet();
        setLink('busy');
        confirm('正在通过 USB 连接');
        try {
          await ZT.link.open('serial', { baud: 115200 });
          setLink('serial', 'USB');
          confirm('导盲杖已连接');
          audit.append('设备连接', 'SERIAL', 'user-app');
        } catch (err) {
          setLink('sim');
          if (err && err.code === 'env') confirm(err.message);
          else if (err && err.code === 'no-picker') confirm('串口列表没弹出来。请用 Edge 或 Chrome 单独打开这个页面再点。');
          else if (err && err.name === 'NotFoundError') confirm('没有选择串口，连接已取消');
          else if (err && err.name === 'SecurityError') confirm('浏览器拒绝了串口权限，请用 Edge 或 Chrome 单独打开页面。');
          else confirm('连接失败：' + ((err && err.message) || '请检查数据线后重试'));
        }
      };

      sh.querySelector('[data-act="sim"]').onclick = () => {
        closeSheet();
        ZT.link.close();
        ZT.Sim.goSim();
        setLink('sim');
        confirm('正在使用演示数据');
      };

      const insBtn = sh.querySelector('[data-act="install"]');
      if (insBtn) insBtn.onclick = async () => {
        if (!P) { confirm('当前浏览器不支持安装到桌面'); return; }
        if (P.canInstall()) {
          const r = await P.install();
          if (r && r.ok) { closeSheet(); confirm('已安装，请到手机桌面找「知途」'); }
          else confirm('已取消安装');
          return;
        }
        if (P.isIOS()) {
          confirm('点浏览器底部「分享」，再选「添加到主屏幕」');
          return;
        }
        // 安卓 Chrome 有时要等一会儿才触发安装能力，给一条手动路径
        confirm('点浏览器右上角菜单，选「安装应用」或「添加到主屏幕」');
      };
    });
  });

  /* 链路变化（含被动断开）：必须主动说，否则用户以为还在实时避障 */
  bus.on('link:status', s => {
    if (closingByUser) return;
    if (s.state === 'online') { setLink(s.kind, KIND_NAME[s.kind]); return; }
    if (s.state === 'closed' || s.state === 'error') {
      if (linkMode === 'sim') return;
      setLink('sim');
      confirm('导盲杖连接已断开，已切到演示数据');
      audit.append('连接断开', 'LINK', s.detail || s.state);
    }
  });

  /* ============================================================
     状态渲染
     ============================================================ */
  let lastPaint = 0;
  let lastState = null;
  let lastTitle = null;   // 上一次播报的标题，用于判断文案是否真的变了
  let lastFaultKey = '';

  /* 距离统一说成「米」或「厘米」，不用 cm 这种缩写 */
  function dist(cm) {
    return cm >= 100 ? (cm / 100).toFixed(1) + ' 米' : Math.round(cm) + ' 厘米';
  }
  function setText(el, t) { if (el && el.textContent !== t) el.textContent = t; }

  function stateCopy(f) {
    const T = f.thr || { warn: 75, crit: 30, side: 40, down: 40 };
    const fs = f.faults || {};
    if (f.fallPhase === 1) return { s: 'danger', t: '检测到跌倒', sub: Math.ceil(f.fallLeft) + ' 秒后呼叫联系人' };
    if (f.fallPhase === 2) return { s: 'danger', t: '正在求助', sub: '已通知紧急联系人' };
    if (fs.ultra) return { s: 'warn', t: '超声波异常', sub: '避障可能不准，请放慢' };
    const hasDown = !f.caps || f.caps.down !== false;
    if (hasDown && f.down !== null && f.down > T.down) return { s: 'danger', t: '注意脚下', sub: '前方有台阶或坑洞' };
    if (f.front < T.crit) return { s: 'danger', t: '请立即停下', sub: '正前方 ' + dist(f.front) };
    if (f.front < T.warn) return { s: 'warn', t: '前方有障碍', sub: dist(f.front) + '，请放慢' };
    /* 侧向：两侧同时变窄先说一句合并的，避免「向左」「向右」互相打架。
       没装右探头时 right 是 null，不能参与比较（null < 40 会算成 0，误判右侧有障碍）。 */
    const nL = f.left < T.side, nR = f.right != null && f.right < T.side;
    if (nL && nR) return { s: 'warn', t: '两侧都有障碍', sub: '路很窄，减速直行' };
    if (nL) return { s: 'warn', t: '左前方有障碍', sub: '请略微向右' };
    if (nR) return { s: 'warn', t: '右前方有障碍', sub: '请略微向左' };
    return { s: 'safe', t: '安全通行', sub: '正前方 ' + dist(f.front) + ' 内没有障碍' };
  }

  function render(f) {
    const c = stateCopy(f);
    const hero = $('#statusHero');

    /* 只在 state 等级变化时播报是不够的：
       「左前方有障碍」和「两侧都有障碍」都是 warn，
       但后者意味着不能再往右躲 —— 必须让用户听到。
       所以文案变了也要播，用 key 去重防止复读。 */
    const copyChanged = c.t !== lastTitle;
    if (hero.dataset.state !== c.s || copyChanged) {
      hero.dataset.state = c.s;

      if (c.s === 'danger') {
        // 安全最高优先级：先掐掉对话，一句话都不能压住告警
        if (ZT.agent) ZT.agent.interrupt('danger');
        // 危险要抢占：3.5 秒重复一次，像倒车雷达。持续危险必须持续提醒
        buzz([80, 60, 80]);
        AX.say(c.t + '，' + c.sub, { level: 'assertive', key: 'st:' + c.t, gap: 3500 });
      } else if (c.s === 'warn' && (copyChanged || (lastState !== 'warn' && lastState !== 'danger'))) {
        buzz(40);
        AX.say(c.t + '，' + c.sub, { level: 'polite', key: 'st:' + c.t, gap: 9000 });
      } else if (lastState === 'danger' && c.s === 'safe') {
        AX.say('危险解除，可以继续', { level: 'polite', key: 'st:clear', gap: 10000 });
      }
      lastState = c.s;
      lastTitle = c.t;
    }

    setText($('#shTitle'), c.t);
    setText($('#shSub'), c.sub);

    /* ---- 读数表：文字是主通道，读屏逐个朗读 ---- */
    const T = f.thr || { warn: 75, crit: 30, side: 40, down: 40 };
    const fs = f.faults || {};

    const rFront = $('#rdFront');
    setText(rFront, fs.ultra ? '无数据' : dist(f.front));
    rFront.parentElement.dataset.lv = fs.ultra ? 'warn' : f.front < T.crit ? 'danger' : f.front < T.warn ? 'warn' : '';

    const rLeft = $('#rdLeft');
    setText(rLeft, fs.ultra ? '无数据' : dist(f.left));
    rLeft.parentElement.dataset.lv = fs.ultra ? 'warn' : f.left < T.side ? 'warn' : '';

    const rRight = $('#rdRight');
    const rightOn = !f.caps || f.caps.right !== false;
    if (rRight) {
      setText(rRight, !rightOn ? '未装探头' : fs.ultra ? '无数据' : dist(f.right));
      /* 没装探头不是故障，别标黄；真读不到才提示 */
      rRight.parentElement.dataset.lv = (!rightOn || fs.ultra) ? '' : f.right < T.side ? 'warn' : '';
    }

    const rDown = $('#rdDown');
    const downOn = !f.caps || f.caps.down !== false;
    /* 没装探头必须说「未装」，不能说「平坦」——
       「平坦」是一句安全承诺，而我们并没有测过 */
    setText(rDown, !downOn || f.down === null ? '未装探头'
      : f.down > T.down ? '台阶 ' + Math.round(f.down) + ' 厘米' : '平坦');
    rDown.parentElement.dataset.lv = (downOn && f.down !== null && f.down > T.down) ? 'danger' : '';

    setText($('#rdTilt'), Math.round(Math.abs(f.pitch)) + ' 度');
    /* 血氧/心率三种状态必须分清，不能混成 0%：
         没接血氧板   → 未接入
         接了但没盖好 → 未采集（固件发 0）
         有效读数     → 97% / 74 次每分 */
    const spo2On = !f.caps || f.caps.spo2 !== false;
    if (!spo2On) {
      setText($('#rdSpo2'), '未接入');
      setText($('#rdHr'), '未接入');
    } else if (fs.spo2) {
      setText($('#rdSpo2'), '无数据');
      setText($('#rdHr'), '无数据');
    } else {
      setText($('#rdSpo2'), f.spo2 > 0 ? Math.round(f.spo2) + '%' : '未采集');
      setText($('#rdHr'), f.hr > 0 ? Math.round(f.hr) + ' 次每分' : '未采集');
    }
    setText($('#rdLux'), f.lux < 60 ? '很暗' : f.lux < 300 ? '较暗' : '明亮');
    setText($('#rdBat'), Math.round(f.bat) + '%');

    /* ---- 故障：不是变色，是一句话 ---- */
    const faults = [];
    if (fs.ultra) faults.push('超声波探头没有数据，避障提示可能不准');
    if (fs.imu) faults.push('陀螺仪异常，跌倒检测可能失效');
    if (fs.spo2) faults.push('血氧传感器异常，血氧和心率没有读数');
    const fk = faults.join('|');
    const box = $('#faultBox');
    if (fk !== lastFaultKey) {
      lastFaultKey = fk;
      if (fk) {
        box.hidden = false;
        box.textContent = '设备异常：' + faults.join('；') + '。请重新开机，仍不正常就联系售后。';
        AX.say('设备异常，' + faults[0], { level: 'assertive', key: 'fault', gap: 30000 });
      } else {
        box.hidden = true;
        box.textContent = '';
      }
    }

    /* ---- 血氧 / 心率异常 ---- */
    if (a11y.spo2 && !fs.spo2 && f.spo2 > 0 && f.spo2 < 92) {
      AX.say('血氧偏低，请停下来休息', { level: 'assertive', key: 'spo2low', gap: 60000 });
    }

    /* ---- 电量 ---- */
    const bat = Math.round(f.bat);
    setText($('#batTxt'), bat + '%');
    const fill = $('#batFill');
    if (fill) {
      fill.style.width = bat + '%';
      fill.style.background = bat < 20 ? 'var(--red)' : bat < 40 ? 'var(--amber)' : 'var(--green)';
    }
    const batChip = $('#batChip');
    if (batChip) batChip.textContent = bat + '%';
    setText($('#lifeText'), '约 ' + Math.floor(bat / 20) + ' 小时 ' + (bat % 20) * 3 + ' 分');
    setText($('#devBatLine'), '电量 ' + bat + '%');

    /* ---- 出行页 ---- */
    const mins = Math.max(1, Math.round(f.uptime / 60) + 12);
    setText($('#tripSub'), '望江路 · 人行道向北 · ' + mins + ' 分钟');
    const nt = $('#nightTip');
    if (nt) nt.hidden = !(f.lux < 300);

    setText($('#tAvoid'), String(17 + f.avoids));
    setText($('#tFall'), String(store.get('stat.fall', 0)));
  }

  /* 读数 2.5 次/秒足够，太快反而看不清。
     但节流必须「延迟最后一次」，不能直接丢：
     模拟器 8Hz 时丢一帧无所谓，真机若 1Hz 上报，
     被丢掉的那帧就是全部 —— 界面会永远停在旧读数上。 */
  let pendingFrame = null, paintTimer = null;
  Sim.onFrame(f => {
    const now = performance.now();
    if (now - lastPaint >= 400) {
      lastPaint = now;
      render(f);
      return;
    }
    pendingFrame = f;
    if (!paintTimer) {
      paintTimer = setTimeout(() => {
        paintTimer = null;
        if (!pendingFrame) return;
        lastPaint = performance.now();
        const pf = pendingFrame;
        pendingFrame = null;
        render(pf);
      }, 400 - (now - lastPaint));
    }
  });

  /* ============================================================
     语音播报
     ============================================================ */
  const eq = $('#eq');
  bus.on('voice:start', () => { eq.hidden = false; buzz(10); });
  bus.on('voice:end', () => { eq.hidden = true; });

  /* 朗读当前状态：一句一条，先说结论再说细节 */
  function readStatus() {
    const f = Sim.snapshot();
    const c = stateCopy(f);
    const parts = [c.t, c.sub];

    if (!(f.faults || {}).spo2) {
      parts.push('血氧 ' + Math.round(f.spo2) + '，心率 ' + Math.round(f.hr));
    }
    parts.push('电量 ' + Math.round(f.bat) + '%');
    parts.push(linkMode === 'sim' ? '演示数据' : '导盲杖已连接');

    const text = parts.join('。') + '。';
    eq.hidden = false;
    AX.sayNow(text);
    setTimeout(() => { eq.hidden = true; }, 8000);
    audit.append('语音播报', '当前状态', '用户主动触发');
    return text;
  }

  $('#speakBtn').addEventListener('click', readStatus);
  bus.on('a11y:read', readStatus);

  /* ============================================================
     紧急求助：底栏常驻第 4 格，按一下就发，10 秒内可撤销
     —— 不再要求长按。长按是自定义手势，读屏用户很难稳定完成。
     —— 不再放在滚动内容里：原位置在第 1004px，要滚一屏半才摸得到。
     ============================================================ */
  const sosBtn = $('#tabSos');
  const sosUndo = $('#sosUndo');
  let sosTimer = null;
  let sosPending = false;

  function fireSOS() {
    if (sosPending) {
      // 已经在倒计时里：不能静默忽略，否则用户以为没按上，会反复按
      AX.sayNow('求助已经发出，正在撤销倒计时中');
      return;
    }
    sosPending = true;
    buzz([200, 100, 200, 100, 400]);
    sosUndo.hidden = false;
    confirm('求助已发送，十秒内可取消');
    audit.append('紧急求助', 'SOS', '已通知 2 位紧急联系人 · 附带位置');
    store.set('stat.sos', store.get('stat.sos', 0) + 1);
    // 家属联动：广播给同浏览器的家属端标签页（见 sos.js）
    if (window.ZTSOS) ZTSOS.fire({ place: '望江路 · 人行道', note: '使用者手动发起紧急求助' });

    clearTimeout(sosTimer);
    sosTimer = setTimeout(() => {
      sosPending = false;
      sosUndo.hidden = true;
      AX.sayNow('求助已生效，联系人正在赶来');
      audit.append('求助生效', 'SOS', '10 秒撤销期结束');
      if (window.ZTSOS) ZTSOS.fire({ place: '望江路 · 人行道', note: '10 秒撤销期结束，求助正式生效' });
    }, 10000);
  }

  sosBtn.addEventListener('click', fireSOS);

  $('#sosCancel').addEventListener('click', () => {
    clearTimeout(sosTimer);
    sosPending = false;
    sosUndo.hidden = true;
    confirm('已取消求助，联系人会收到取消通知');
    audit.append('求助取消', 'SOS', '用户在 10 秒内撤销');
    if (window.ZTSOS) ZTSOS.cancel('使用者在 10 秒内撤销了求助');
    buzz(20);
    // 撤销后把焦点还给求助按钮，否则读屏用户会掉回页面顶部
    sosBtn.focus({ preventScroll: true });
  });

  bus.on('a11y:sos', fireSOS);

  /* ============================================================
     跌倒倒计时
     ============================================================ */
  const mask = $('#fallMask');
  let fallTimer = null, fallLeft = 3, releaseFallFocus = null;

  function showFall(sec) {
    fallLeft = sec || 3;
    mask.hidden = false;
    $('#fmCount').textContent = fallLeft;
    $('#fmProg').style.strokeDashoffset = '0';
    buzz([300, 100, 300]);

    AX.say('检测到跌倒，三秒后呼叫联系人。要取消，按取消键。', {
      level: 'assertive', key: 'fall:countdown', gap: 4000
    });
    // 焦点直接落到「我没事，取消」，读屏用户双击一次就能取消
    releaseFallFocus = AX.trapFocus(mask);

    clearInterval(fallTimer);
    fallTimer = setInterval(() => {
      fallLeft--;
      $('#fmCount').textContent = Math.max(0, fallLeft);
      $('#fmProg').style.strokeDashoffset = String(276 * (1 - fallLeft / 3));

      if (fallLeft === 1) AX.say('还有一秒', { level: 'assertive', key: 'fall:1', gap: 2000 });

      if (fallLeft <= 0) {
        clearInterval(fallTimer);
        mask.hidden = true;
        if (releaseFallFocus) { releaseFallFocus(); releaseFallFocus = null; }
        store.set('stat.fall', store.get('stat.fall', 0) + 1);
        confirm('已自动报警，位置已发给紧急联系人');
        audit.append('摔倒报警', 'MPU6050', '倒计时结束未取消 · 已通知联系人');
        Sim.injectFall();
      }
    }, 1000);
  }

  $('#fmCancel').addEventListener('click', () => {
    clearInterval(fallTimer);
    mask.hidden = true;
    if (releaseFallFocus) { releaseFallFocus(); releaseFallFocus = null; }
    Sim.cancelFall();
    confirm('已取消报警');
    toast('如需帮助，底栏最后一个按钮就是紧急求助');
    audit.append('摔倒报警', 'MPU6050', '用户主动取消');
    buzz(20);
  });

  bus.on('sim:fall', d => {
    if (d.phase === 1 && mask.hidden) {
      // 用户关掉了「跌倒自动报警」时，只播报，不自动呼叫
      if (a11y.fall) showFall(3);
      else AX.say('检测到跌倒，请按紧急求助联系家人', { level: 'assertive', key: 'fall:off', gap: 8000 });
    }
    if (d.phase === 0 && !mask.hidden) { clearInterval(fallTimer); mask.hidden = true; }
  });

  /* ============================================================
     最近提示
     ============================================================ */
  const feed = $('#voiceFeed');
  const feedColor = {
    danger: 'red', warn: 'amber',
    obstacle_warn: 'amber', obstacle_crit: 'red', step: 'red', fall: 'red', fall_alarm: 'red',
    side_left: 'amber', side_right: 'amber', side_both: 'amber',
    night: 'teal', clear: 'teal', battery: 'amber', fall_cancel: 'teal'
  };
  bus.on('sim:event', ev => {
    const color = feedColor[ev.kind] || (ev.level === 'danger' ? 'red' : ev.level === 'warn' ? 'amber' : 'teal');
    const el = document.createElement('div');
    el.className = 'vf-item';
    const t = new Date(ev.ts);
    el.innerHTML = `<i class="${color}" aria-hidden="true"></i><div><b></b><span></span></div>`;
    el.querySelector('b').textContent = ev.label;
    el.querySelector('span').textContent = `${U.hhmmss(t)} · 前 ${ev.snapshot.front} 左 ${ev.snapshot.left} 右 ${ev.snapshot.right} 厘米`;
    feed.prepend(el);
    while (feed.children.length > 5) feed.lastElementChild.remove();

    // 语音统一由 render() 负责，这里只补震动，避免两处都念造成结巴
    if (ev.kind === 'step' || ev.kind === 'obstacle_crit') buzz([60, 40, 60]);
    if (ev.kind === 'night') AX.say('环境变暗，警示灯已开', { level: 'polite', key: 'ev:night', gap: 20000 });
    if (ev.kind === 'battery') AX.say('电量低于百分之二十，请充电', { level: 'polite', key: 'ev:bat', gap: 60000 });
  });

  /* ============================================================
     设置
     ============================================================ */
  /* 预警距离：三档，档位写进数据层并回读确认 */
  const thrNames = { 45: '近', 75: '标准', 120: '远' };
  function paintThr() {
    $$('#thrSeg button').forEach(b => {
      const on = +b.dataset.thr === a11y.thr;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('#thrLabel').textContent = `${thrNames[a11y.thr] || '标准'} · 前方 ${a11y.thr} 厘米开始提醒`;
  }
  paintThr();

  $$('#thrSeg button').forEach(b => {
    b.addEventListener('click', () => {
      a11y.thr = +b.dataset.thr;
      store.set('a11y.thr', a11y.thr);
      Sim.setThresholds({ warn: a11y.thr });
      paintThr();
      buzz(12);
      confirm(`提醒距离已设为${thrNames[a11y.thr]}，前方 ${a11y.thr} 厘米开始提醒`);
      audit.append('参数变更', '预警距离', a11y.thr + 'cm');
    });
  });

  /* 字号 */
  const fontSeg = $('#fontSeg');
  $$('#fontSeg button').forEach(b => {
    const on = parseFloat(b.dataset.font) === a11y.fs;
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');

    b.addEventListener('click', () => {
      a11y.fs = parseFloat(b.dataset.font);
      screen.style.setProperty('--fs', a11y.fs);
      store.set('a11y.fs', a11y.fs);
      $$('#fontSeg button').forEach(x => {
        const sel = x === b;
        x.classList.toggle('is-on', sel);
        x.setAttribute('aria-pressed', sel ? 'true' : 'false');
      });
      buzz(12);
      confirm('字号已调到' + b.textContent);
    });
  });

  /* 开关通用绑定：每个开关都要有打开/关闭的语音结果 */
  function bindSwitch(id, get, set, onText, offText) {
    const el = $('#' + id);
    if (!el) return;
    el.checked = !!get();
    el.addEventListener('change', () => {
      set(el.checked);
      confirm(el.checked ? onText : offText);
    });
  }

  bindSwitch('fallSw', () => a11y.fall,
    v => { a11y.fall = v; store.set('a11y.fall', v); },
    '跌倒自动报警已开启', '跌倒自动报警已关闭，跌倒时只播报不报警');

  bindSwitch('spo2Sw', () => a11y.spo2,
    v => { a11y.spo2 = v; store.set('a11y.spo2', v); },
    '血氧异常提醒已开启', '血氧异常提醒已关闭');

  bindSwitch('hcSw', () => a11y.hc,
    v => { a11y.hc = v; screen.classList.toggle('hc', v); store.set('a11y.hc', v); },
    '高对比模式已开启', '已恢复标准配色');

  bindSwitch('voiceSw', () => a11y.voice,
    v => {
      a11y.voice = v; audio.setEnabled(v); AX.setTts(v); store.set('a11y.voice', v);
    },
    '语音播报已开启', '语音播报已关闭，只会由读屏朗读');

  bindSwitch('readerSw', () => AX.reader,
    v => AX.setReaderMode(v),
    '读屏模式已开启，不再重复朗读', '读屏模式已关闭');

  /* 是否把位置与健康数据同步给家属 */
  bindSwitch('syncSw', () => store.get('sync.family', true),
    v => {
      store.set('sync.family', v);
      audit.append('数据共享', '家属端', v ? '已开启同步' : '已停止同步');
    },
    '已同步给家属', '已停止同步，家属端将看不到位置和健康数据');

  /* ============================================================
     AI 陪伴
     ------------------------------------------------------------
     分工：拐杖只负责上传传感器数据；对话、情感逻辑、TTS 都在手机端。
     安全优先级最高：一进入危险状态就掐掉对话，把声音通道让给告警。
     ============================================================ */
  const AG = ZT.agent;

  /* 按钮文案里必须始终出现「小杖」这两个字。
     盲人靠读屏按名字找东西，名字里没有「小杖」，他就不知道这是语音助手。 */
  const TALK_COPY = {
    off:       { t: '和小杖说话', s: '按一下就能用', st: '未开启' },
    idle:      { t: '小杖待命', s: '按一下，或喊「小杖」', st: '已开启' },
    listening: { t: '小杖在听', s: '说完会自动结束', st: '聆听中' },
    thinking:  { t: '小杖在想', s: '马上就好', st: '思考中' },
    speaking:  { t: '小杖在说', s: '按一下可以打断', st: '说话中' }
  };

  const talkBtn = $('#talkBtn');

  function paintEngine() {
    const el = $('#engLabel');
    if (!el) return;
    el.textContent = AG.cfg.engine === 'cloud'
      ? (AG.cfg.endpoint ? '云端大模型 · 需要网络' : '云端 · 还没配地址，先用本地')
      : '本地规则 · 没网也能用';
  }

  function paintAgent() {
    if (!talkBtn) return;
    const key = AG.cfg.on ? AG.state : 'off';
    const c = TALK_COPY[key] || TALK_COPY.off;
    talkBtn.dataset.st = key;
    setText($('#talkTitle'), c.t);
    setText($('#talkSub'), c.s);
    setText($('#talkState'), c.st);
    // 读屏需要完整状态，不能只念标题；顺序按"是什么 → 怎么用 → 现在什么状态"
    talkBtn.setAttribute('aria-label', c.t + '。' + c.s + '。' + c.st);
    const sw = $('#agentSw');
    if (sw) sw.checked = AG.cfg.on;
  }

  /* 识别不可用时的兜底：不假装能听，直接给一条走得通的路 */
  function openTalkSheet() {
    const canHear = AG.asrAvailable();
    openSheet(`
      <h3>和小杖说话</h3>
      <p class="tk-desc">${canHear
        ? '也可以直接打字。说「累了」「害怕」「讲故事」都行。'
        : '这个浏览器用不了语音识别。打字，或者用输入法上的麦克风键。'}</p>
      <label class="sr-only" for="tkInput">你想说的话</label>
      <textarea id="tkInput" class="tk-input" rows="3" placeholder="比如：我有点累"></textarea>
      <div class="row" style="flex-direction:column">
        <button class="btn-2 b-primary" id="tkSend">发送</button>
        <button class="btn-2 b-ghost" data-close="1">取消</button>
      </div>
    `, sh => {
      const inp = sh.querySelector('#tkInput');
      setTimeout(() => inp.focus(), 60);
      const send = () => {
        const v = inp.value.trim();
        if (!v) { confirm('还没说呢'); return; }
        closeSheet();
        AG.ask(v, { src: 'text' });
      };
      sh.querySelector('#tkSend').onclick = send;
      inp.addEventListener('keydown', e => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
      });
    });
  }

  if (talkBtn) {
    talkBtn.addEventListener('click', () => {
      // 按下先震一下：盲人靠这个确认"我确实按到它了"，而不是按到了旁边
      buzz(15);
      // 正在说话时，这个按钮就是"打断"
      if (AG.cfg.on && AG.state === 'speaking') {
        AG.interrupt('user');
        confirm('好，你说');
        return;
      }
      if (!AG.cfg.on) { AG.start(); paintAgent(); }

      // 以前只判断"API 存不存在"。国内浏览器 API 在、服务连不上，
      // 于是盲人听到"小杖在听"之后什么都没有，还以为是自己没说清。
      // 现在识别过一次硬失败就直说，并直接给打字入口。
      const dead = !AG.asrAvailable() || (AG.asrBroken && AG.asrBroken());
      if (dead) {
        confirm('这个设备用不了语音，我打开打字的地方');
        openTalkSheet();
        return;
      }
      confirm('小杖在听，你说');
      AG.listen({ purpose: 'button' }).then(t => {
        if (t) AG.ask(t, { src: 'voice' });
        else if (AG.asrBroken && AG.asrBroken()) {
          confirm('还是听不到，我给你打开打字的地方');
          openTalkSheet();
        } else confirm('没听清，可以再按一次');
      });
    });
  }

  bus.on('agent:state', paintAgent);
  bus.on('agent:config', paintAgent);

  /* —— 设置项 —— */
  bindSwitch('agentSw', () => AG.cfg.on,
    v => { if (v) AG.start(); else AG.stop(true); },
    'AI 陪伴已开启，叫一声小杖就行', 'AI 陪伴已关闭');

  bindSwitch('wakeSw', () => AG.cfg.mode === 'wake',
    v => AG.config('mode', v ? 'wake' : 'talk'),
    '只在你叫小杖时才会应答', '不用叫名字，直接说话就行');

  bindSwitch('proSw', () => AG.cfg.proactive,
    v => AG.config('proactive', v),
    '状态提醒已开启', '状态提醒已关闭，它不会再主动开口');

  (function bindEngine() {
    const seg = $('#engSeg');
    if (!seg) return;
    const paint = () => $$('#engSeg button').forEach(x => {
      const on = x.dataset.eng === AG.cfg.engine;
      x.classList.toggle('is-on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    seg.querySelectorAll('button').forEach(b => {
      b.addEventListener('click', () => {
        AG.config('engine', b.dataset.eng);
        paint(); paintEngine();
        if (b.dataset.eng === 'cloud') {
          confirm(AG.cfg.endpoint ? '已切到云端' : '已切到云端，但还没配接口地址，会先用本地的');
        } else {
          confirm('已切回本地，没网也能用');
        }
      });
    });
    paint();
  })();

  paintEngine();
  AG.attach();
  paintAgent();

  /* 震动 */
  const vibRange = $('#vibRange');
  const vibWord = ['关闭', '弱', '中', '强'];
  vibRange.value = a11y.vib;
  vibRange.setAttribute('aria-valuetext', vibWord[a11y.vib]);
  $('#vibLabel').textContent = vibWord[a11y.vib];
  vibRange.addEventListener('input', () => {
    a11y.vib = +vibRange.value;
    store.set('a11y.vib', a11y.vib);
    $('#vibLabel').textContent = vibWord[a11y.vib];
    vibRange.setAttribute('aria-valuetext', vibWord[a11y.vib]);
  });
  vibRange.addEventListener('change', () => {
    buzz([20, 30, 20 * a11y.vib]);
    confirm('震动强度' + vibWord[a11y.vib]);
  });

  /* 语速 */
  const rateRange = $('#rateRange');
  rateRange.value = a11y.rate;
  rateRange.setAttribute('aria-valuetext', a11y.rate.toFixed(1) + ' 倍速');
  $('#rateLabel').textContent = a11y.rate.toFixed(1) + ' 倍';
  rateRange.addEventListener('input', () => {
    a11y.rate = +rateRange.value;
    rateRange.setAttribute('aria-valuetext', a11y.rate.toFixed(1) + ' 倍速');
    store.set('a11y.rate', a11y.rate);
    $('#rateLabel').textContent = a11y.rate.toFixed(1) + ' 倍';
  });
  rateRange.addEventListener('change', () => confirm('这是当前语速'));

  /* ============================================================
     隐私与安全
     ============================================================ */
  const vaultBtn = $('#vaultBtn'), vaultState = $('#vaultState');

  function refreshVault() {
    const meta = vault.info();
    if (!meta) {
      vaultState.textContent = '未启用 · 明文存储';
      vaultState.style.color = 'var(--tx-3)';
    } else if (vault.isUnlocked()) {
      vaultState.textContent = '已启用 · 已解锁';
      vaultState.style.color = 'var(--green)';
    } else {
      vaultState.textContent = '已启用 · 已锁定';
      vaultState.style.color = 'var(--amber)';
    }
  }
  refreshVault();

  vaultBtn.addEventListener('click', () => {
    const meta = vault.info();
    if (!meta) {
      openSheet(`
        <h3>启用本地加密保险箱</h3>
        <p class="sh-desc">位置历史、授权关系、健康事件会用 AES-256-GCM 加密后存在本机。
        密钥由口令现场派生，只存在内存里，不上传、不备份。忘记口令无法找回。</p>
        <div class="fld"><label class="fl" for="vp1">设置口令（至少 6 位）</label>
          <input type="password" id="vp1" placeholder="输入口令" autocomplete="new-password"></div>
        <div class="fld"><label class="fl" for="vp2">再输一次</label>
          <input type="password" id="vp2" placeholder="确认口令" autocomplete="new-password"></div>
        <div class="row">
          <button class="btn-2 b-ghost" data-close="1">取消</button>
          <button class="btn-2 b-primary" id="vDo">创建并加密</button>
        </div>
      `, sh => {
        sh.querySelector('#vDo').onclick = async () => {
          const p1 = sh.querySelector('#vp1').value, p2 = sh.querySelector('#vp2').value;
          if (p1.length < 6) return toast('口令至少 6 位');
          if (p1 !== p2) return toast('两次输入不一致');
          toast('正在派生密钥…', 4000);
          try {
            await vault.create(p1);
          } catch (err) {
            toast('当前环境不支持加密存储，请用 localhost 或 HTTPS 打开', 3800);
            return;
          }
          await vault.put('profile', {
            name: '张明', uid: 'u_' + U.uid(), createdAt: Date.now(),
            perms: { status: true, location: true, health: false },
            contacts: ['李伟', '王敏']
          });
          await vault.put('trips', [{ d: U.dateKey(new Date()), min: 52, avoid: 17 }]);
          refreshVault();
          closeSheet();
          confirm('保险箱已启用');
          audit.append('加密启用', '本地保险箱', 'PBKDF2-SHA256 120k / AES-256-GCM');
        };
      });
    } else if (vault.isUnlocked()) {
      vault.lock();
      refreshVault();
      confirm('保险箱已锁定');
      audit.append('保险箱锁定', '本地保险箱', '手动锁定');
    } else {
      openSheet(`
        <h3>解锁保险箱</h3>
        <p class="sh-desc">输入口令解密本机数据。密钥只在本页内存中短暂存在。</p>
        <div class="fld"><label class="fl" for="vp">口令</label>
          <input type="password" id="vp" placeholder="输入口令" autocomplete="current-password"></div>
        <div class="row">
          <button class="btn-2 b-ghost" data-close="1">取消</button>
          <button class="btn-2 b-primary" id="vUn">解锁</button>
        </div>
      `, sh => {
        sh.querySelector('#vUn').onclick = async () => {
          const p = sh.querySelector('#vp').value;
          toast('正在派生密钥…', 3000);
          const ok = await vault.unlock(p);
          if (!ok) { toast('口令错误，请重试'); audit.append('保险箱解锁失败', '本地保险箱', '口令错误'); return; }
          refreshVault();
          closeSheet();
          confirm('保险箱已解锁');
          audit.append('保险箱解锁', '本地保险箱', '口令校验通过');
        };
      });
    }
  });

  $('#auditBtn').addEventListener('click', () => {
    const v = audit.verify();
    const rows = audit.chain().slice(-14).reverse();
    const html = `
      <h3>隐私审计记录</h3>
      <p class="sh-desc">每次授权变更、数据访问都被记录，并用链式哈希串起来。</p>
      ${v.ok
        ? `<div class="chain-ok">校验通过 · 共 ${v.count} 条 · 链头 ${v.head}</div>`
        : `<div class="chain-ok" style="background:var(--red-dim);border-color:rgba(175,55,43,.3);color:var(--red)">校验失败：第 ${v.at + 1} 条${v.reason}</div>`}
      <div class="audit-list">
        ${rows.map(r => `<div class="au-row">
          <span class="au-t">${U.hhmmss(new Date(r.ts))}</span>
          <div><b>${r.action} · ${r.target}</b><span>${r.detail || '—'} · #${r.hash}</span></div>
        </div>`).join('')}
      </div>
      <div class="row"><button class="btn-2 b-ghost" data-close="1">关闭</button></div>
    `;
    openSheet(html);
  });

  $('#exportBtn').addEventListener('click', () => {
    const f = Sim.snapshot();
    const data = {
      应用: '知途用户端', 导出时间: new Date().toISOString(),
      用户: { 姓名: '张明', 账号: 'u_' + (store.get('uid') || 'local') },
      无障碍设置: a11y,
      设备: { 型号: 'ZT-01', 固件: ZT.device.fw, 序列号: ZT.device.sn },
      当前读数: {
        前方厘米: f.front, 左侧厘米: f.left, 右侧厘米: f.right, 地面厘米: f.down,
        倾斜度: f.pitch, 血氧: f.spo2, 心率: f.hr, 环境光: f.lux, 电量: f.bat
      },
      今日统计: { 出行分钟: 52, 避障次数: 17 + Sim.state.avoids, 跌倒: store.get('stat.fall', 0) },
      审计链: audit.chain().map(r => ({ 时间: new Date(r.ts).toISOString(), 动作: r.action, 对象: r.target, 摘要: r.hash })),
      说明: '本文件由用户主动导出，包含与本人相关的全部本地记录。不含任何摄像头图像。'
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `知途数据导出_${U.dateKey(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    confirm('数据副本已生成');
    audit.append('数据导出', '全部本地数据', '用户主动导出 JSON');
  });

  $('#wipeBtn').addEventListener('click', () => {
    openSheet(`
      <h3 style="color:var(--red)">清除全部本地数据</h3>
      <p class="sh-desc">将删除：设置、加密保险箱、审计记录、统计与配对信息。
      此操作<b>不可恢复</b>，云端不会保留副本。</p>
      <div class="fld"><label class="fl" for="wipeIn">输入「清除」以确认</label>
        <input type="text" id="wipeIn" placeholder="清除"></div>
      <div class="row">
        <button class="btn-2 b-ghost" data-close="1">取消</button>
        <button class="btn-2 b-danger" id="wipeDo">确认清除</button>
      </div>
    `, sh => {
      sh.querySelector('#wipeDo').onclick = () => {
        if (sh.querySelector('#wipeIn').value.trim() !== '清除') return toast('请输入「清除」两个字');
        vault.wipe();
        store.clearAll();
        closeSheet();
        confirm('已清除，正在重启');
        setTimeout(() => location.reload(), 900);
      };
    });
  });

  /* 序列号脱敏 */
  let snShown = false;
  $('#snBtn').addEventListener('click', () => {
    snShown = !snShown;
    $('#snText').textContent = snShown ? ZT.device.sn : 'ZT01-2026-••••';
    $('#snBtn').textContent = snShown ? '隐藏' : '显示';
    confirm(snShown ? '序列号已显示，十秒后自动隐藏' : '序列号已隐藏');
    if (snShown) {
      audit.append('查看序列号', ZT.device.sn, '本地明文展示，10 秒后自动隐藏');
      setTimeout(() => {
        if (snShown) {
          snShown = false;
          $('#snText').textContent = 'ZT01-2026-••••';
          $('#snBtn').textContent = '显示';
        }
      }, 10000);
    }
  });

  /* ============================================================
     启动
     ============================================================ */
  Sim.start(120);
  audit.append('会话开始', '用户端', '设备 ' + ZT.device.sn + ' · 演示模式');

  setTimeout(() => {
    if (!store.get('onboarded')) {
      store.set('onboarded', 1);
      AX.sayNow('欢迎使用知途。当前道路畅通。');
      setTimeout(() => {
        // 这段是盲人唯一一次系统性的"哪里有按钮"介绍，必须点出「小杖」这个名字。
        // 原来的"紧急求助在状态页下方"已经过时 —— 求助改到底栏常驻了。
        AX.say('向下滑动找按钮，双击激活。想聊天就找「和小杖说话」，也可以直接喊小杖。紧急求助在最底下，随时能按。', {
          level: 'polite', key: 'onboard:tips', gap: 0
        });
      }, 3800);
    }
  }, 900);

  setInterval(() => { store.set('stat.lastSeen', Date.now()); }, 20000);

})();

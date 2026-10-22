/* ============================================================
   知途 · 陪伴智能体 (ZT.agent)
   ------------------------------------------------------------
   定位：手机端跑对话与情感逻辑，拐杖只负责上传传感器数据。
   分层（从下到上，断网也不塌）：
     1) 安全层   危险帧 → 立刻打断对话、清空队列、让位给告警
     2) 感知层   久走 / 血氧偏低 / 障碍密集 → 主动开口（纯规则，不依赖云）
     3) 对话层   云端 API 优先，失败自动降级本地规则库
     4) 输入层   唤醒词 → 一句话收音；识别不可用时退回文字输入
   ------------------------------------------------------------
   关键取舍：
     · 安全与状态判断绝不交给大模型，延迟和幻觉都不能接受
     · 大模型只负责"怎么把话说得像个伴"，不负责"该不该提醒"
     · 浏览器 SpeechRecognition 依赖厂商在线服务，国内多数不可用，
       所以必须提供 setASR() 给原生 App 注入，以及文字兜底
   ============================================================ */
window.ZT.agent = (function () {
  'use strict';
  const { store, bus } = ZT;
  const AX = ZT.a11y;

  /* ---------------- 配置：全部可持久化 ---------------- */
  const cfg = {
    on: store.get('agent.on', false),          // 总开关：开启 AI 语音陪伴
    mode: store.get('agent.mode', 'wake'),     // wake 只响应唤醒词 | talk 可直接对话
    proactive: store.get('agent.proactive', true), // 允许主动提醒（久走 / 血氧 / 障碍）
    engine: store.get('agent.engine', 'local'),    // local | cloud
    wake: store.get('agent.wake', '小杖'),
    endpoint: store.get('agent.endpoint', ''),
    name: store.get('agent.name', '小杖')
  };

  const S = {
    state: 'idle',        // idle | listening | thinking | speaking
    lastReply: '',
    lastAskAt: 0,
    cloudOk: null,        // null 未测 | true | false
    fallbackOnce: false,
    asrBroken: false,     // 识别服务硬失败过：别让用户反复对着空气说话
    history: store.get('agent.history', []),
    sense: {
      walkStart: 0,       // 连续行走开始时间
      walkMin: 0,
      lowSpo2Ticks: 0,
      dangerHits: [],     // 最近 3 分钟的避障时间戳
      saidAt: {}          // 主动提醒冷却
    }
  };

  /* ---------------- 状态广播（UI 订阅） ---------------- */
  function setState(s) {
    if (S.state === s) return;
    S.state = s;
    bus.emit('agent:state', s);
  }

  function config(k, v) {
    if (v === undefined) return cfg[k];
    cfg[k] = v;
    store.set('agent.' + k, v);
    if (k === 'on') {
      if (!v) stop(true);
      else setState('idle');
    }
    bus.emit('agent:config', { k, v });
    return v;
  }

  /* ---------------- 历史记录 ---------------- */
  function log(role, text, extra) {
    S.history.push(Object.assign({
      role, text, t: Date.now()
    }, extra || {}));
    if (S.history.length > 80) S.history.shift();
    store.set('agent.history', S.history);
    bus.emit('agent:line', { role, text });
  }

  function clearHistory() {
    S.history = [];
    store.set('agent.history', []);
    bus.emit('agent:line', { role: 'system', text: '' });
  }

  /* ============================================================
     一、语音输出
     ------------------------------------------------------------
     不能用 AX.say：那是"提醒"通道，会丢弃长句、且合并 700ms。
     对话需要完整说完、需要在结束时回到待命。
     但两者共用同一个 speechSynthesis，所以危险时 AX 的
     cancel() 天然会打断我们，这是想要的效果。
     ============================================================ */
  let guardTimer = null;
  let utter = null;

  function estMs(text) {
    const rate = store.get('a11y.rate', 1.0) || 1.0;
    return (text.length / 4.2) * 1000 / rate;
  }

  /* ------------------------------------------------------------
     对话用独立播报区
     ------------------------------------------------------------
     不能借用 AX 的 polite 通道：那是状态播报的，700ms 会合并，
     而且「危险解除，可以继续」这类消息会把刚说完的回答顶掉。
     独立 region 让两路互不干扰，读屏按 DOM 顺序分别念。
     ------------------------------------------------------------ */
  let liveEl = null;
  function liveAgent(text) {
    if (!text) return;
    if (!liveEl) {
      liveEl = document.getElementById('live-agent');
      if (!liveEl) {
        liveEl = document.createElement('div');
        liveEl.id = 'live-agent';
        liveEl.className = 'sr-only';
        liveEl.setAttribute('aria-live', 'polite');
        liveEl.setAttribute('aria-atomic', 'true');
        liveEl.setAttribute('role', 'status');
        document.body.appendChild(liveEl);
      }
    }
    liveEl.textContent = '';
    setTimeout(() => { liveEl.textContent = text; }, 60);
  }

  function finishSpeak() {
    clearTimeout(guardTimer);
    guardTimer = null;
    utter = null;
    if (S.state === 'speaking') setState('idle');
  }

  function speakReply(text, opt) {
    if (!text) return;
    const synth = window.speechSynthesis;
    S.lastReply = text;

    if (!synth || ZT.a11y.reader) {
      // 读屏 / 无 TTS：走对话自己的 Live Region，不和状态播报抢通道
      liveAgent(text);
      return;
    }

    try { synth.cancel(); } catch (e) {}
    setState('speaking');

    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = store.get('a11y.rate', 1.0) || 1.0;
    u.pitch = 1.06;
    const vs = synth.getVoices();
    const v = vs.find(x => /zh[-_]CN/i.test(x.lang) && /女|female|Xiao|Hui|Ting/i.test(x.name))
           || vs.find(x => /zh[-_]CN/i.test(x.lang)) || null;
    if (v) u.voice = v;
    u.onend = finishSpeak;
    u.onerror = finishSpeak;
    utter = u;

    // 兜底：某些浏览器 cancel 后不触发 onend，会把状态永久卡在 speaking
    clearTimeout(guardTimer);
    guardTimer = setTimeout(finishSpeak, estMs(text) + 2600);

    try { synth.speak(u); } catch (e) { finishSpeak(); }
    if (opt && opt.quiet) { /* 保留位：静默模式不降音量 */ }
  }

  /* 安全抢占：危险来了，立刻闭嘴把通道让给告警 */
  function interrupt(reason) {
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) {}
    finishSpeak();
    if (S.state === 'listening') stopListening();
    bus.emit('agent:interrupt', reason || 'safety');
  }

  /* ============================================================
     二、语音输入
     ------------------------------------------------------------
     优先用注入的 ASR（原生 App 能力），其次浏览器 SpeechRecognition，
     都没有就返回 false，让 UI 退到文字输入 —— 不假装能用。
     ============================================================ */
  let injectedASR = null;
  function setASR(fn) { injectedASR = typeof fn === 'function' ? fn : null; }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let recog = null;

  function asrAvailable() {
    return !!(injectedASR || SR);
  }

  function stopListening() {
    if (recog) {
      try { recog.abort(); } catch (e) {}
      recog = null;
    }
    if (S.state === 'listening') setState('idle');
  }

  /* 收一句话。返回 Promise<string|null>（null = 没听清 / 不可用） */
  function listen(opt) {
    opt = opt || {};
    if (!cfg.on) return Promise.resolve(null);

    if (injectedASR) {
      setState('listening');
      return Promise.resolve(injectedASR(opt)).then(t => {
        setState('idle');
        return t || null;
      }).catch(() => { setState('idle'); return null; });
    }

    if (!SR) return Promise.resolve(null);

    return new Promise(resolve => {
      let done = false;
      const finish = t => {
        if (done) return;
        done = true;
        recog = null;
        setState('idle');
        resolve(t || null);
      };

      try {
        recog = new SR();
        recog.lang = 'zh-CN';
        recog.interimResults = false;
        recog.maxAlternatives = 1;
        recog.continuous = false;

        setState('listening');

        recog.onresult = ev => {
          let text = '';
          for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
          finish(text.trim());
        };
        recog.onerror = ev => {
          const err = (ev && ev.error) || '';
          if (err === 'network' || err === 'service-not-allowed' ||
              err === 'not-allowed' || err === 'audio-capture') {
            S.asrBroken = true;
          }
          finish(null);
        };
        recog.onend = () => finish(null);

        // 8 秒没人说话就收摊，避免一直占着麦克风
        setTimeout(() => { if (!done) { try { recog && recog.abort(); } catch (e) {} finish(null); } }, 8000);
        recog.start();
      } catch (e) {
        finish(null);
      }
    });
  }

  /* ============================================================
     三、本地大脑（规则）
     ------------------------------------------------------------
     不追求"聪明"，追求三件事：
       1) 听懂情绪并给短句安慰（行走中的人没耐心听长段）
       2) 回答里带真实传感器数据，让人觉得它真的在杖上
       3) 永远不承诺"我会帮你叫车"这种做不到的事
     ============================================================ */
  const STORIES = [
    '有个盲人爷爷每天走同一条路去买豆浆。他不需要看见，他记得第幾棵树旁边有一块松动的地砖，会提前半步绕开。后来修路的把砖换了，他第一天就站住了。他说，不是路变了，是没人告诉他路变了。',
    '一条导盲犬退休那天，主人蹲下来摸它的头，说这八年你替我看了太多东西。狗不懂这句话，但它把下巴搁在他膝盖上，一直没有动。',
    '有人问，看不见的人怎么知道天亮了。他说，楼道里的脚步声会变多，早点摊的油锅会响，风从窗户缝里进来是暖的。天亮不是看见的，是听见的。'
  ];

  let storyIdx = (Math.random() * STORIES.length) | 0;

  function laser(f) {
    if (f.state === 'danger') return '正前方很近了，先停一下。';
    const d = (f.front / 100).toFixed(1);
    const side = f.thr && f.thr.side ? f.thr.side : 40;
    const nL = f.left < side, nR = f.right != null && f.right < side;
    /* 三路都报太长。只有侧向真的变窄时才补一句，否则只说前方 */
    if (nL && nR) return `前面 ${d} 米，两边都窄，慢一点直着走。`;
    if (nL) return `前面 ${d} 米，左边偏窄，靠右一点。`;
    if (nR) return `前面 ${d} 米，右边偏窄，靠左一点。`;
    if (f.front < 120) return `前方 ${d} 米有东西，慢一点。`;
    return `前方 ${d} 米是空的，可以走。`;
  }

  /* 只问某一侧时给单侧答案，不要把所有数字都倒出来 */
  function side(f, which) {
    const d = (n) => (n / 100).toFixed(1);
    /* 没装右探头就直说测不到。这里绝不能报一个数字 —— 盲人可能真按它去躲 */
    const noRight = f.right == null;
    if (which === 'both') {
      return noRight
        ? `左边 ${d(f.left)} 米。右边这个方向没装探头，测不到。`
        : `左边 ${d(f.left)} 米，右边 ${d(f.right)} 米。`;
    }
    if (which === 'left') return `左边 ${d(f.left)} 米${f.left < 40 ? '，比较近，往右靠一点' : '，还宽'}`;
    if (noRight) return '右边没装探头，这个方向我测不到，请用左前方那一路判断。';
    return `右边 ${d(f.right)} 米${f.right < 40 ? '，比较近，往左靠一点' : '，还宽'}`;
  }

  function localBrain(text, f) {
    const t = (text || '').trim();
    const has = arr => arr.some(k => t.indexOf(k) >= 0);

    if (!t) return '我在，你说。';

    /* —— 安全相关的永远最优先，且直接给动作 —— */
    if (has(['救命', '帮帮我', '报警', '摔了', '摔倒'])) {
      return '我这就把位置发给家人。屏幕上有「紧急求助」，按一下就行。要不要我再说一遍怎么按？';
    }
    /* 单侧提问要先匹配，否则会被下面的通用「障碍」问句吃掉，
       回答成前方距离，答非所问 */
    if (has(['两边', '两侧', '左右'])) return side(f, 'both');
    if (has(['左边', '左侧', '左面'])) return side(f, 'left');
    if (has(['右边', '右侧', '右面'])) return side(f, 'right');

    if (has(['看不见路', '前面有什么', '有没有障碍', '路怎么样', '能走吗', '障碍', '有东西', '挡着', '堵住'])) {
      return laser(f);
    }

    /* —— 情绪 —— */
    if (has(['累', '走不动', '腿酸', '歇会儿', '休息'])) {
      return '走了这么久，累是正常的。' + (f.front > 120 ? '前面这会儿是空的，靠边停两分钟也行。' : '等前面空一点再停，我盯着。');
    }
    if (has(['怕', '害怕', '紧张', '不敢', '慌'])) {
      return '我在这儿。' + laser(f) + '你只要听我的，一步一步来。';
    }
    if (has(['焦虑', '着急', '来不及', '赶时间'])) {
      return '越急越容易踩空。路是能走完的，我们先把这一段走稳。';
    }
    if (has(['难受', '不舒服', '头晕', '胸闷', '心慌'])) {
      const s = f.spo2 && f.spo2 < 95 ? `血氧现在是 ${Math.round(f.spo2)}，偏低。` : '';
      return s + '先停下来，扶着东西站稳。要不要我帮你叫家人？';
    }
    if (has(['孤单', '没人', '一个人', '想家', '想我妈', '想我爸'])) {
      return '一个人走路的时候，是容易想很多。我陪着，你想说就说，不想说就安静走一段也行。';
    }
    if (has(['没意思', '无聊'])) {
      return '那我给你讲个短的？你说「讲故事」就行。';
    }

    /* —— 闲聊 —— */
    if (has(['讲故事', '讲个故事', '说个故事'])) {
      const s = STORIES[storyIdx % STORIES.length];
      storyIdx++;
      return s;
    }
    if (has(['你是谁', '你叫什么', '你是什么'])) {
      return '我是小杖，住在你手机里。你走路的时候我听着，有事我会先开口。';
    }
    if (has(['谢谢', '好的', '知道了', '嗯'])) {
      return '嗯，我在。';
    }
    if (has(['几点', '时间'])) {
      const d = new Date();
      return `现在${d.getHours()}点${d.getMinutes() < 10 ? '零' : ''}${d.getMinutes()}分。`;
    }
    if (has(['天气', '下雨', '冷不冷', '热不热'])) {
      return '我这儿看不到天气预报，不过你要是出门，我可以先帮你听一眼前面有没有障碍。';
    }
    if (has(['到了', '我到家', '到门口'])) {
      return '到了就好。今天这一趟走完了，歇着吧。';
    }
    if (has(['关掉', '别说了', '安静', '闭嘴'])) {
      setTimeout(() => config('on', false), 600);
      return '好，我安静。要再找我，说一声「小杖」或者按屏幕上的按钮。';
    }

    /* —— 兜底：承接 + 把话头递回去，别装懂 —— */
    const fallback = [
      '嗯，我在听。',
      '这个我说不好，但我能陪你走这一段。',
      '你说，我听着呢。'
    ];
    return fallback[(Math.random() * fallback.length) | 0];
  }

  /* ============================================================
     四、云端大脑（OpenAI 兼容代理）
     ------------------------------------------------------------
     不直连厂商：浏览器里放 Key 等于公开，且多数厂商不给 CORS。
     约定 POST {endpoint} {messages, sensors} → {reply}
     ============================================================ */
  const SYSTEM = [
    '你是「小杖」，住在一位视障人士手机里的陪伴助手，语气像一个熟悉的朋友，不是客服。',
    '硬性要求：',
    '1. 每次回答不超过 45 个汉字，行走中的人听不了长句。',
    '2. 不要用书面语、不要排比、不要说"作为AI"。',
    '3. 如果用户表达害怕或想求助，先给一句安定，再给一个具体动作。',
    '4. 不要编造你看不到的信息（天气、新闻、他人位置）。',
    '5. 传感器数据只是参考，安全判断由设备本地完成，你不需要重复播报危险。'
  ].join('\n');

  function sensorBrief(f) {
    if (!f) return '暂无传感器数据';
    const near = f.front < 80 ? '很近' : f.front < 130 ? '偏近' : '通畅';
    /* null 不能进 Math.round —— 会变成 0，模型就会说「右前方 0 厘米」，
       等于凭空造出一个障碍物。 */
    const rightTxt = f.right == null ? '未装探头' : Math.round(f.right) + ' 厘米';
    const spo2Txt = f.spo2 == null ? '未采集' : Math.round(f.spo2) + '%';
    return `正前方 ${Math.round(f.front)} 厘米（${near}），左前方 ${Math.round(f.left)} 厘米，` +
      `右前方 ${rightTxt}，` +
      `血氧 ${spo2Txt}，心率 ${f.hr || '--'}，` +
      `环境${f.lux < 300 ? '偏暗' : '明亮'}，状态 ${f.state === 'danger' ? '危险' : f.state === 'warn' ? '注意' : '正常'}`;
  }

  function cloudBrain(text, f) {
    if (!cfg.endpoint) return Promise.reject(new Error('no endpoint'));

    const msgs = [{ role: 'system', content: SYSTEM }];
    // 只带最近 6 轮，控制延迟与费用
    S.history.slice(-12).forEach(h => {
      if (h.role === 'user' || h.role === 'agent') {
        msgs.push({ role: h.role === 'agent' ? 'assistant' : 'user', content: h.text });
      }
    });
    msgs.push({ role: 'user', content: text });

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => { if (ctrl) ctrl.abort(); }, 6000);

    return fetch(cfg.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: msgs, sensors: sensorBrief(f) }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(r => {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(d => {
      const reply = (d && (d.reply || (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content))) || '';
      if (!reply.trim()) throw new Error('empty');
      S.cloudOk = true;
      return reply.trim().slice(0, 90);
    }).finally(() => clearTimeout(timer));
  }

  /* ============================================================
     五、对外唯一对话入口
     ============================================================ */
  let frame = null;
  function feed(f) { frame = f; }

  let busy = false;
  function ask(text, opt) {
    opt = opt || {};
    if (!cfg.on) {
      return Promise.resolve(null);
    }
    const t = String(text || '').trim();
    if (!t) return Promise.resolve(null);
    if (busy) return Promise.resolve(null);   // 一句话没说完不再接

    busy = true;
    S.lastAskAt = Date.now();

    /* 危险中不谈感情：先给动作。这句话不经过任何模型，固定打法 */
    if (frame && frame.state === 'danger') {
      busy = false;
      log('user', t, { src: opt.src || 'text' });
      const r = laser(frame);
      log('agent', r, { engine: 'safety' });
      speakReply(r);
      return Promise.resolve(r);
    }

    log('user', t, { src: opt.src || 'text' });

    setState('thinking');
    const useCloud = cfg.engine === 'cloud' && cfg.endpoint;

    const fallback = () => {
      const r = localBrain(t, frame);
      return Promise.resolve(r);
    };

    const p = useCloud ? cloudBrain(t, frame).catch(err => {
      // 只提示一次，避免每次失败都念一遍
      if (!S.fallbackOnce) {
        S.fallbackOnce = true;
        S.cloudOk = false;
        AX.say('网络不太稳，我先用本地的说法', { level: 'polite', key: 'ag:fb', gap: 60000 });
      }
      return fallback();
    }) : fallback();

    return p.then(reply => {
      busy = false;
      if (!reply) { setState('idle'); return null; }
      log('agent', reply, { engine: useCloud && S.cloudOk ? 'cloud' : 'local' });
      speakReply(reply);
      return reply;
    }).catch(() => { busy = false; setState('idle'); return null; });
  }

  /* ============================================================
     六、状态感知（主动开口）
     ------------------------------------------------------------
     纯规则、纯本地。哪怕云端全挂，这三句话也必须说得出来。
     冷却时间刻意拉长：陪伴的价值在于"不吵"。
     ============================================================ */
  const COOL = { walk: 12 * 60e3, spo2: 8 * 60e3, obstacle: 6 * 60e3 };

  function canSpeak() {
    return cfg.on && S.state !== 'speaking' && S.state !== 'listening' && !busy;
  }

  function proactiveSay(kind, text) {
    const now = Date.now();
    if (S.sense.saidAt[kind] && now - S.sense.saidAt[kind] < COOL[kind]) return false;
    if (frame && frame.state === 'danger') return false;   // 危险时让位给告警
    S.sense.saidAt[kind] = now;
    log('agent', text, { proactive: kind });
    // 主动开口必须先给一个极短的前缀，否则安静环境里突然出声会吓人
    speakReply(text);
    bus.emit('agent:proactive', kind);
    return true;
  }

  function tickSense() {
    if (!frame) return;
    const now = Date.now();
    const f = frame;

    /* --- 连续行走时长 --- */
    if (f.state !== 'danger' && f.state !== 'warn') {
      if (!S.sense.walkStart) S.sense.walkStart = now;
    } else if (S.sense.walkStart) {
      // 停下来 / 遇险就重新计时，避免"走走停停也算连续"
      S.sense.walkStart = 0;
    }
    S.sense.walkMin = S.sense.walkStart ? (now - S.sense.walkStart) / 60000 : 0;

    /* --- 避障密度：最近 3 分钟 --- */
    if (f.state === 'danger') {
      const last = S.sense.dangerHits[S.sense.dangerHits.length - 1];
      if (!last || now - last > 4000) S.sense.dangerHits.push(now);  // 同一次险情只记一次
    }
    S.sense.dangerHits = S.sense.dangerHits.filter(t => now - t < 3 * 60e3);

    /* --- 血氧连续偏低 --- */
    if (f.spo2 && f.spo2 < 94 && !f.faults.spo2) S.sense.lowSpo2Ticks++;
    else S.sense.lowSpo2Ticks = 0;

    if (!cfg.on || !cfg.proactive || !canSpeak()) return;

    if (S.sense.lowSpo2Ticks >= 2) {
      S.sense.lowSpo2Ticks = 0;
      if (proactiveSay('spo2', `血氧现在是 ${Math.round(f.spo2)}，有点低。找个地方坐一下，好吗？`)) return;
    }
    if (S.sense.dangerHits.length >= 4) {
      if (proactiveSay('obstacle', '刚才几段路都不太平，前面障碍多，我们走慢一点。')) return;
    }
    if (S.sense.walkMin >= 20) {
      if (proactiveSay('walk', '你已经走了挺久了，前面要是能靠边，就歇两分钟吧。')) return;
    }
  }

  let senseTimer = null;

  /* ============================================================
     七、唤醒词
     ------------------------------------------------------------
     连续识别 → 命中唤醒词 → 播「我在」→ 收一句 → 回答。
     识别不可用时整条链路降级为按钮触发，不静默失败。
     ============================================================ */
  let wakeRecog = null;
  let wakeOn = false;
  let wakeDead = false;   // 硬失败后停止重试，避免盲人对着空气喊

  function normalize(s) {
    return String(s || '').replace(/[\s，。？！,.?!]/g, '');
  }

  /* 唤醒循环。
     speech API 存在 ≠ 能用：国内浏览器多半连不上识别服务。
     以前这里 onerror 静默吞掉、onend 每 800ms 无脑重拉，
     盲人开了开关会一直等一个永远不来的回应，还不知道为什么。
     现在硬失败（网络/无权限/无麦克风）只播报一次并停止重试。 */
  function startWake() {
    if (!SR || wakeOn || wakeDead) return false;
    try {
      wakeRecog = new SR();
      wakeRecog.lang = 'zh-CN';
      wakeRecog.continuous = true;
      wakeRecog.interimResults = true;
      wakeRecog.onresult = ev => {
        const last = ev.results[ev.results.length - 1];
        if (!last) return;
        const said = normalize(last[0].transcript);
        if (said.indexOf(normalize(cfg.wake)) >= 0) {
          if (S.state === 'idle') onWake();
        }
      };
      wakeRecog.onerror = ev => {
        wakeOn = false;
        const err = (ev && ev.error) || '';
        const hard = err === 'network' || err === 'service-not-allowed' ||
                     err === 'not-allowed' || err === 'audio-capture';
        if (hard && !wakeDead) {
          wakeDead = true;
          AX.say('这个设备用不了语音唤醒。按「和小杖说话」按钮一样能聊，也可以打字。', {
            level: 'polite', key: 'wake:dead', gap: 0
          });
        }
      };
      wakeRecog.onend = () => {
        wakeOn = false;
        if (wakeDead) return;
        // 只要还开着陪伴就继续听；用户关掉就不要再拉起
        if (cfg.on && cfg.mode === 'wake') setTimeout(() => { if (cfg.on) startWake(); }, 800);
      };
      wakeRecog.start();
      wakeOn = true;
      return true;
    } catch (e) {
      wakeOn = false;
      return false;
    }
  }

  function stopWake() {
    wakeOn = false;
    if (wakeRecog) { try { wakeRecog.abort(); } catch (e) {} wakeRecog = null; }
  }

  function onWake() {
    if (!cfg.on) return;
    AX.say('我在', { level: 'polite', key: 'ag:wake', gap: 0 });
    setTimeout(() => {
      listen({ purpose: 'wake' }).then(t => {
        if (t) ask(t, { src: 'voice' });
      });
    }, 700);
  }

  /* ============================================================
     八、启停
     ============================================================ */
  function start() {
    if (!cfg.on) config('on', true);
    wakeDead = false;        // 重新开启时给识别服务一次机会
    S.asrBroken = false;
    setState('idle');
    clearInterval(senseTimer);
    senseTimer = setInterval(tickSense, 3000);
    if (cfg.mode === 'wake') startWake();
    return true;
  }

  function stop(silent) {
    wakeDead = false;
    stopWake();
    stopListening();
    clearInterval(senseTimer);
    senseTimer = null;
    interrupt('stop');
    if (!silent) AX.say('陪伴已关闭', { level: 'polite', key: 'ag:off', gap: 0 });
  }

  /* 订阅帧：user.js 调一次即可 */
  let unsub = null;
  function attach() {
    if (unsub) return;
    unsub = ZT.Sim.onFrame(feed);
    if (cfg.on) start();
  }

  /* 开发者端：手动触发一次主动关怀，用于答辩演示 */
  function trigger(kind) {
    const map = {
      walk: '你已经走了挺久了，前面要是能靠边，就歇两分钟吧。',
      spo2: '血氧有点低，找个地方坐一下，好吗？',
      obstacle: '刚才几段路都不太平，前面障碍多，我们走慢一点。'
    };
    if (!map[kind]) return false;
    S.sense.saidAt = {};
    log('agent', map[kind], { proactive: kind, manual: true });
    speakReply(map[kind]);
    return true;
  }

  return {
    attach, start, stop, ask, listen, interrupt,
    setASR, asrAvailable, config, trigger, clearHistory,
    asrBroken: () => S.asrBroken,
    get cfg() { return cfg; },
    get state() { return S.state; },
    get history() { return S.history; },
    get sense() { return S.sense; },
    get lastReply() { return S.lastReply; },
    get cloudOk() { return S.cloudOk; }
  };
})();

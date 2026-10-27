/* ============================================================
   知途 · 陪伴智能体本地代理 (零依赖)
   ------------------------------------------------------------
   为什么必须有这一层：
     1) 浏览器里放 API Key 等于公开，任何人按 F12 就能拿走
     2) 豆包 / 通义 / DeepSeek 都不给网页直连的 CORS 头
     3) 顺手做超时、限流、日志，页面侧就只管说话

   启动：
     LLM_KEY=sk-xxx node server/agent-proxy.js

   环境变量（都走 OpenAI 兼容格式，四家只改 BASE 和 MODEL）：
     豆包     LLM_BASE=https://ark.cn-beijing.volces.com/api/v3
              LLM_MODEL=ep-2024xxxx（控制台里的推理接入点 ID）
     通义千问 LLM_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1
              LLM_MODEL=qwen-flash
     DeepSeek LLM_BASE=https://api.deepseek.com/v1
              LLM_MODEL=deepseek-chat
     本机     LLM_BASE=http://127.0.0.1:11434/v1   LLM_MODEL=qwen2.5:1.8b
              （离线备选：手机或电脑上跑 Ollama，不联网）
   ============================================================ */
'use strict';

const http = require('http');
const https = require('https');
const { URL } = require('url');

const PORT = +(process.env.PORT || 8790);
const BASE = (process.env.LLM_BASE || 'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/+$/, '');
const KEY = process.env.LLM_KEY || '';
const MODEL = process.env.LLM_MODEL || 'qwen-flash';
const TIMEOUT = +(process.env.LLM_TIMEOUT || 8000);

if (!KEY && !/127\.0\.0\.1|localhost/.test(BASE)) {
  console.warn('[agent] 没读到 LLM_KEY。云端调用会被厂商拒绝，页面会自动降级到本地规则。');
}

/* 简易限流：单进程每分钟最多 60 次，防止误触发把额度刷穿 */
let hits = [];
function limited() {
  const now = Date.now();
  hits = hits.filter(t => now - t < 60000);
  if (hits.length >= 60) return true;
  hits.push(now);
  return false;
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  });
  res.end(body);
}

/* 把页面传来的 messages 拼成厂商要的格式。
   sensors 不进 messages，而是注入 system，保证模型知道"他现在站在哪"。 */
function buildMessages(payload) {
  const msgs = Array.isArray(payload.messages) ? payload.messages.slice(-14) : [];
  const sensors = payload.sensors ? String(payload.sensors).slice(0, 300) : '';

  const sysIdx = msgs.findIndex(m => m && m.role === 'system');
  if (sensors) {
    const line = `当前传感器读数：${sensors}`;
    if (sysIdx >= 0) msgs[sysIdx] = { role: 'system', content: msgs[sysIdx].content + '\n' + line };
    else msgs.unshift({ role: 'system', content: line });
  }
  return msgs.filter(m => m && m.role && typeof m.content === 'string');
}

function callLLM(messages) {
  const u = new URL(BASE + '/chat/completions');
  const lib = u.protocol === 'https:' ? https : http;

  const body = JSON.stringify({
    model: MODEL,
    messages,
    temperature: 0.7,
    max_tokens: 160,          // 45 个汉字用不了多少 token，压住成本也压住延迟
    stream: false
  });

  return new Promise((resolve, reject) => {
    const req = lib.request({
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + (u.search || ''),
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
        ...(KEY ? { Authorization: 'Bearer ' + KEY } : {})
      }
    }, resp => {
      let buf = '';
      resp.setEncoding('utf8');
      resp.on('data', c => { buf += c; });
      resp.on('end', () => {
        if (resp.statusCode < 200 || resp.statusCode >= 300) {
          return reject(new Error('上游 ' + resp.statusCode + ' ' + buf.slice(0, 200)));
        }
        try {
          const d = JSON.parse(buf);
          const text = d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
          if (!text) return reject(new Error('上游返回空内容'));
          resolve(text.trim());
        } catch (e) { reject(e); }
      });
    });

    req.on('error', reject);
    req.setTimeout(TIMEOUT, () => req.destroy(new Error('超时 ' + TIMEOUT + 'ms')));
    req.write(body);
    req.end();
  });
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return json(res, 204, {});

  if (req.method === 'GET' && req.url === '/health') {
    return json(res, 200, { ok: true, model: MODEL, base: BASE, hasKey: !!KEY });
  }

  if (req.method !== 'POST' || req.url !== '/chat') {
    return json(res, 404, { error: 'not found' });
  }

  if (limited()) {
    console.warn('[agent] 触发限流');
    return json(res, 429, { error: '请求太频繁，请稍后再试' });
  }

  let raw = '';
  req.setEncoding('utf8');
  req.on('data', c => {
    raw += c;
    if (raw.length > 200000) { req.destroy(); }
  });
  req.on('end', async () => {
    let payload;
    try { payload = JSON.parse(raw || '{}'); }
    catch (e) { return json(res, 400, { error: 'body 不是合法 JSON' }); }

    const messages = buildMessages(payload);
    if (!messages.length) return json(res, 400, { error: 'messages 为空' });

    const t0 = Date.now();
    try {
      const reply = await callLLM(messages);
      const dt = Date.now() - t0;
      console.log(`[agent] ${dt}ms "${String(messages[messages.length - 1].content).slice(0, 20)}" -> ${reply.slice(0, 24)}`);
      json(res, 200, { reply, ms: dt, model: MODEL });
    } catch (e) {
      console.error('[agent]', e.message);
      json(res, 502, { error: e.message });
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[agent] 代理已启动 http://127.0.0.1:${PORT}/chat`);
  console.log(`[agent] 上游 ${BASE} · 模型 ${MODEL} · Key ${KEY ? '已配置' : '未配置'}`);
  console.log('[agent] 页面里把「对话引擎」切到云端，并在开发者端填入接口地址');
});

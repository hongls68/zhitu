# 陪伴智能体 · 云端接入说明

## 为什么需要这一层

页面里直接 `fetch` 豆包 / 通义 / DeepSeek 会卡在两件事上：

1. **Key 会泄露**。前端代码任何人都能看，Key 写进 JS 等于公开。
2. **没有 CORS**。这些厂商的接口不给浏览器直连的跨域头，请求会被浏览器拦掉。

所以加一个本地代理：页面只连 `127.0.0.1`，Key 只存在代理进程的环境变量里。

代理是**零依赖**的，不需要 `npm install`，Node 18 以上直接跑。

## 启动

```bash
# 通义千问
LLM_BASE=https://dashscope.aliyuncs.com/compatible-mode/v1 \
LLM_MODEL=qwen-flash \
LLM_KEY=sk-xxxxxxxx \
node server/agent-proxy.js
```

Windows PowerShell：

```powershell
$env:LLM_BASE="https://dashscope.aliyuncs.com/compatible-mode/v1"
$env:LLM_MODEL="qwen-flash"
$env:LLM_KEY="sk-xxxxxxxx"
node server/agent-proxy.js
```

启动后终端会打印：

```
[agent] 代理已启动 http://127.0.0.1:8790/chat
[agent] 上游 https://dashscope... · 模型 qwen-flash · Key 已配置
```

## 四家的参数

| 厂商 | LLM_BASE | LLM_MODEL |
|---|---|---|
| 豆包（火山方舟） | `https://ark.cn-beijing.volces.com/api/v3` | 控制台里的推理接入点 ID，形如 `ep-2024xxxx` |
| 通义千问（DashScope） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-flash` / `qwen-plus` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 本机 Ollama（离线备选） | `http://127.0.0.1:11434/v1` | `qwen2.5:1.8b` |

四家都走 OpenAI 兼容格式，所以只换这两个环境变量，代码一个字不用改。

> 离线备选那一行就是方案里说的「本地轻量模型」。1.8B 在手机上跑得动，对话能力弱，但它只负责把话说得像个人——**安全判断和状态感知本来就不经过模型**，所以断网不会让提醒失效。

## 页面里怎么接

1. 打开 `dev.html`，输入口令进入开发者端
2. 左侧点「陪伴智能体」
3. 在「云端接入」里填 `http://127.0.0.1:8790/chat`，点「测试」
   - 通：会显示 `通了：… · 480ms`
   - 不通：会显示具体错误，页面会自动留在本地规则，不会卡死
4. 回到 `user.html` → 设置 → AI 语音陪伴 → 对话引擎切到「云端」

## 接口约定

**请求**

```json
POST /chat
{
  "messages": [
    { "role": "system", "content": "你是小杖…" },
    { "role": "user", "content": "我有点累" }
  ],
  "sensors": "正前方 165 厘米（通畅），血氧 97%，状态 正常"
}
```

`sensors` 会被代理拼进 system 消息，让模型知道使用者此刻站在什么环境里。这是回答"前面有没有障碍"能结合实际数据的原因。

**响应**

```json
{ "reply": "走了这么久，累是正常的。", "ms": 486, "model": "qwen-flash" }
```

## 已经做的防护

- 单进程每分钟最多 60 次请求，超了返回 429，防止误触发刷额度
- 上游超时 8 秒，`max_tokens` 压到 160（45 个汉字用不完）
- 上游报错一律返回 502，页面侧静默降级到本地规则，只提示一次「网络不太稳」
- 只监听 `127.0.0.1`，不对外暴露

## 注意

代理里的 `Access-Control-Allow-Origin` 是 `*`，只适合本地演示。真要部署到公网，至少要做三件事：绑定来源域名、加访问令牌、把 Key 放进服务端密钥管理而不是环境变量。

另外，正式产品里**不该由网页来调模型**——手机 App 有自己的网络层，代理应该退化成 App 里的一个模块。现在这一层是为了让网页版能演示完整链路。

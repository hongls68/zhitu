/* ============================================================
   知途 · SOS 家属联动
   ------------------------------------------------------------
   纯前端闭环：使用者端点求助 → 同浏览器的家属端标签页收到告警。
   用 BroadcastChannel（现代浏览器）+ storage 事件（兼容兜底），
   数据落 localStorage，家属端刷新后仍能看到未处理的求助。

   边界（答辩要如实说）：这是**同浏览器同设备**的演示闭环。
   真正的跨设备推送需要服务端 + 推送服务，server/relay.js 的
   WebSocket 通道已具备雏形，但未接推送网关。
   ============================================================ */
(function (global) {
  'use strict';

  var KEY = 'zt.sos.event';
  var CH = 'zhitu-sos';
  var listeners = [];
  var ch = null;

  try {
    if (global.BroadcastChannel) ch = new BroadcastChannel(CH);
  } catch (e) { ch = null; }

  function read() {
    try { return JSON.parse(global.localStorage.getItem(KEY) || 'null'); }
    catch (e) { return null; }
  }

  function write(evt) {
    try {
      if (evt) global.localStorage.setItem(KEY, JSON.stringify(evt));
      else global.localStorage.removeItem(KEY);
    } catch (e) {}
  }

  function emit(evt) {
    listeners.forEach(function (fn) { try { fn(evt); } catch (e) {} });
  }

  if (ch) {
    ch.onmessage = function (e) { if (e.data && e.data.__zt) emit(e.data.evt); };
  }
  global.addEventListener('storage', function (e) {
    if (e.key !== KEY) return;
    emit(read());
  });

  function publish(evt) {
    write(evt);
    if (ch) { try { ch.postMessage({ __zt: 1, evt: evt }); } catch (e) {} }
    emit(evt);
  }

  /* 使用者端调用：发起求助。返回带 id 的事件对象 */
  function fire(opts) {
    opts = opts || {};
    var evt = {
      id: 'S' + Date.now(),
      type: 'fire',
      ts: Date.now(),
      name: opts.name || '使用者',
      place: opts.place || '望江路 · 人行道',
      lat: opts.lat || 22.5431,
      lng: opts.lng || 114.0579,
      note: opts.note || '手动发起紧急求助'
    };
    publish(evt);
    return evt;
  }

  /* 使用者端 10 秒撤销 */
  function cancel(reason) {
    publish({ id: 'C' + Date.now(), type: 'cancel', ts: Date.now(), note: reason || '使用者撤销求助' });
  }

  /* 家属端点「知道了」 */
  function ack() {
    write(null);
    var evt = { id: 'A' + Date.now(), type: 'ack', ts: Date.now() };
    if (ch) { try { ch.postMessage({ __zt: 1, evt: evt }); } catch (e) {} }
    emit(evt);
  }

  global.ZTSOS = {
    fire: fire,
    cancel: cancel,
    ack: ack,
    current: read,
    on: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }
  };
})(window);

package com.zhitu.cane;

import android.os.Handler;
import android.os.Looper;

/**
 * 通过 WebSocket 取数据。两种用法：
 *   1. 手机连导盲杖热点 → ws://192.168.4.1:81/
 *   2. 经服务器中转     → wss://你的域名/ws
 * 两者协议一致，所以共用一个实现。
 */
public class WsSource extends Source {

    private final String url;
    private final Handler h = new Handler(Looper.getMainLooper());
    private MiniWs ws;
    private StringBuilder buf = new StringBuilder();
    private volatile boolean wantOpen = false;
    private int retry = 0;
    private long lastDataAt = 0;
    private Thread worker;

    public WsSource(String url) {
        this.url = normalize(url);
    }

    /** 用户可能只填 example.com，这里补全成 wss://example.com/ws */
    public static String normalize(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        if (!s.startsWith("ws://") && !s.startsWith("wss://")
                && !s.startsWith("http://") && !s.startsWith("https://")) {
            s = "wss://" + s;
        }
        s = s.replace("https://", "wss://").replace("http://", "ws://");
        // 没有路径就补默认的
        int schemeEnd = s.indexOf("://") + 3;
        int slash = s.indexOf('/', schemeEnd);
        if (slash < 0) s = s + "/ws";
        return s;
    }

    @Override
    public void start(Listener l) {
        this.listener = l;
        wantOpen = true;
        retry = 0;
        l.onStatus(ST_CONNECTING, "正在连接", url);
        open();
    }

    private void open() {
        if (!wantOpen) return;
        ws = new MiniWs();
        worker = new Thread(() -> ws.connect(url, sink), "ws-connect");
        worker.setDaemon(true);
        worker.start();
        // 看门狗：20 秒没数据就当链路死了，主动重连
        h.postDelayed(watchdog, 20000);
    }

    private final Runnable watchdog = new Runnable() {
        @Override
        public void run() {
            if (!wantOpen) return;
            long idle = System.currentTimeMillis() - lastDataAt;
            if (lastDataAt > 0 && idle > 20000) {
                reconnect("超过 20 秒没有数据");
                return;
            }
            h.postDelayed(this, 5000);
        }
    };

    private final MiniWs.Sink sink = new MiniWs.Sink() {
        @Override
        public void onOpen() {
            retry = 0;
            lastDataAt = System.currentTimeMillis();
            post(() -> listener.onStatus(ST_ONLINE, "已连接", url));
        }

        @Override
        public void onText(String text) {
            lastDataAt = System.currentTimeMillis();
            buf.append(text);
            if (buf.length() > 8192) buf.setLength(0);
            int nl;
            while ((nl = buf.indexOf("\n")) >= 0) {
                String line = buf.substring(0, nl).trim();
                buf.delete(0, nl + 1);
                if (!line.isEmpty()) emit(line);
            }
            // 有些服务端不发换行，一行就是一帧
            if (buf.length() > 0 && buf.indexOf(",") > 0 && buf.length() < 512) {
                String line = buf.toString().trim();
                if (line.startsWith("F=") || line.startsWith("{")) {
                    buf.setLength(0);
                    emit(line);
                }
            }
        }

        @Override
        public void onClosed(String reason) {
            if (wantOpen) reconnect(reason);
        }

        @Override
        public void onError(String msg) {
            if (wantOpen) reconnect(msg);
        }
    };

    private void emit(String line) {
        final Frame f = FrameParser.parse(line);
        if (f != null) post(() -> listener.onFrame(f));
    }

    private void reconnect(String why) {
        if (!wantOpen) return;
        try { if (ws != null) ws.close(); } catch (Exception ignored) { }
        retry++;
        if (retry > 5) {
            post(() -> listener.onStatus(ST_ERROR, "连接失败", why));
            return;
        }
        int delay = retry <= 2 ? 2000 : 8000;
        post(() -> listener.onStatus(ST_CONNECTING, "正在重连（第 " + retry + " 次）", why));
        h.postDelayed(this::open, delay);
    }

    @Override
    public void stop() {
        wantOpen = false;
        h.removeCallbacks(watchdog);
        try { if (ws != null) ws.close(); } catch (Exception ignored) { }
        if (worker != null) worker.interrupt();
    }

    @Override
    public void send(String cmd) {
        if (ws != null) ws.send(cmd);
    }

    @Override
    public String label() {
        return url;
    }

    private void post(Runnable r) {
        h.post(r);
    }
}

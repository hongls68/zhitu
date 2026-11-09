package com.zhitu.cane;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

/**
 * 最小可用的 WebSocket 客户端（RFC 6455 子集）。
 *
 * 为什么不用 OkHttp：少一个第三方依赖，APK 小、构建时不用下 Maven。
 * 只实现项目需要的部分——文本帧、客户端掩码、ping/pong、close。
 * 不支持：分片续帧（累积）、扩展、压缩。服务端一次发完整帧就够用。
 */
public class MiniWs {

    public interface Sink {
        void onOpen();
        void onText(String text);
        void onClosed(String reason);
        void onError(String msg);
    }

    private Socket socket;
    private InputStream in;
    private OutputStream out;
    private volatile boolean open = false;
    private volatile boolean closing = false;
    private Thread reader;
    private Sink sink;
    private final SecureRandom rnd = new SecureRandom();

    public boolean isOpen() {
        return open;
    }

    /** 必须在后台线程调用（会阻塞到连接建立） */
    public void connect(String url, Sink s) {
        this.sink = s;
        try {
            URI u = new URI(url);
            String scheme = u.getScheme() == null ? "ws" : u.getScheme().toLowerCase();
            boolean tls = scheme.equals("wss") || scheme.equals("https");
            if (!scheme.startsWith("ws") && !scheme.equals("https") && !scheme.equals("http")) {
                throw new IOException("地址必须以 ws:// 或 wss:// 开头");
            }
            String host = u.getHost();
            if (host == null || host.isEmpty()) throw new IOException("地址里没有主机名");
            int port = u.getPort();
            if (port <= 0) port = tls ? 443 : 80;
            String path = u.getRawPath();
            if (path == null || path.isEmpty()) path = "/";
            if (u.getRawQuery() != null) path += "?" + u.getRawQuery();

            int timeout = 8000;
            if (tls) {
                SSLSocket ss = (SSLSocket) SSLSocketFactory.getDefault()
                        .createSocket();
                ss.connect(new InetSocketAddress(host, port), timeout);
                ss.setSoTimeout(15000);
                ss.startHandshake();
                socket = ss;
            } else {
                Socket sk = new Socket();
                sk.connect(new InetSocketAddress(host, port), timeout);
                sk.setSoTimeout(15000);
                socket = sk;
            }
            socket.setTcpNoDelay(true);

            in = new BufferedInputStream(socket.getInputStream());
            out = socket.getOutputStream();

            /* ---- 握手 ---- */
            byte[] nonce = new byte[16];
            rnd.nextBytes(nonce);
            String key = b64(nonce);
            String hostHeader = (port == 80 || port == 443) ? host : host + ":" + port;
            String req = "GET " + path + " HTTP/1.1\r\n"
                    + "Host: " + hostHeader + "\r\n"
                    + "Upgrade: websocket\r\n"
                    + "Connection: Upgrade\r\n"
                    + "Sec-WebSocket-Key: " + key + "\r\n"
                    + "Sec-WebSocket-Version: 13\r\n"
                    + "\r\n";
            out.write(req.getBytes(StandardCharsets.UTF_8));
            out.flush();

            String head = readHttpHead();
            int code = parseCode(head);
            if (code != 101) {
                throw new IOException("服务器拒绝升级（HTTP " + code + "）");
            }

            open = true;
            sink.onOpen();

            reader = new Thread(this::readLoop, "ws-reader");
            reader.setDaemon(true);
            reader.start();

        } catch (Exception e) {
            open = false;
            closeQuietly();
            if (sink != null) sink.onError(msgOf(e));
        }
    }

    private String readHttpHead() throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int prev3 = -1, prev2 = -1, prev1 = -1;
        while (true) {
            int c = in.read();
            if (c < 0) throw new IOException("连接被关闭");
            b.write(c);
            if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && c == '\n') break;
            prev3 = prev2; prev2 = prev1; prev1 = c;
            if (b.size() > 8192) throw new IOException("响应头过长");
        }
        return b.toString("UTF-8");
    }

    private int parseCode(String head) {
        try {
            int i = head.indexOf(' ');
            return Integer.parseInt(head.substring(i + 1, i + 4));
        } catch (Exception e) {
            return -1;
        }
    }

    private void readLoop() {
        StringBuilder frag = new StringBuilder();
        try {
            while (open) {
                int b1 = in.read();
                if (b1 < 0) break;
                boolean fin = (b1 & 0x80) != 0;
                int op = b1 & 0x0F;

                int b2 = in.read();
                if (b2 < 0) break;
                boolean masked = (b2 & 0x80) != 0;
                long len = b2 & 0x7F;
                if (len == 126) {
                    len = ((long) in.read() << 8) | in.read();
                } else if (len == 127) {
                    len = 0;
                    for (int i = 0; i < 8; i++) len = (len << 8) | in.read();
                }
                if (len < 0 || len > 1 << 20) break;

                byte[] mask = null;
                if (masked) {
                    mask = readN(4);
                    if (mask == null) break;
                }
                byte[] data = readN((int) len);
                if (data == null) break;
                if (masked) {
                    for (int i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
                }

                if (op == 0x1 || op == 0x0) {
                    frag.append(new String(data, StandardCharsets.UTF_8));
                    if (fin) {
                        String text = frag.toString();
                        frag.setLength(0);
                        if (sink != null) sink.onText(text);
                    }
                } else if (op == 0x8) {
                    break;
                } else if (op == 0x9) {
                    writeFrame(0xA, data);
                }
                // 0xA pong：忽略
            }
        } catch (Exception e) {
            if (open && !closing && sink != null) sink.onError(msgOf(e));
        } finally {
            boolean wasOpen = open;
            open = false;
            closeQuietly();
            if (wasOpen && !closing && sink != null) sink.onClosed("连接断开");
        }
    }

    private byte[] readN(int n) throws IOException {
        byte[] buf = new byte[n];
        int got = 0;
        while (got < n) {
            int r = in.read(buf, got, n - got);
            if (r < 0) return null;
            got += r;
        }
        return buf;
    }

    public void send(String text) {
        if (!open) return;
        try {
            writeFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
        }
    }

    private synchronized void writeFrame(int op, byte[] payload) throws IOException {
        if (out == null) return;
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        b.write(0x80 | op);
        int len = payload.length;
        if (len < 126) {
            b.write(0x80 | len);
        } else if (len < 65536) {
            b.write(0x80 | 126);
            b.write((len >> 8) & 0xFF);
            b.write(len & 0xFF);
        } else {
            b.write(0x80 | 127);
            for (int i = 7; i >= 0; i--) b.write((int) (((long) len >> (8 * i)) & 0xFF));
        }
        byte[] mask = new byte[4];
        rnd.nextBytes(mask);
        b.write(mask);
        for (int i = 0; i < payload.length; i++) b.write(payload[i] ^ mask[i & 3]);
        out.write(b.toByteArray());
        out.flush();
    }

    public void close() {
        closing = true;
        open = false;
        try {
            if (out != null) writeFrame(0x8, new byte[0]);
        } catch (Exception ignored) {
        }
        closeQuietly();
    }

    private void closeQuietly() {
        try { if (socket != null) socket.close(); } catch (Exception ignored) { }
        socket = null;
        in = null;
        out = null;
    }

    private static String msgOf(Exception e) {
        String m = e.getMessage();
        if (m == null || m.isEmpty()) m = e.getClass().getSimpleName();
        return m;
    }

    /**
     * 自己实现 Base64：java.util.Base64 要 Android 8.0（API 26）才有，
     * 而这个包的 minSdk 是 24，直接引用会让 7.x 手机一握手就 NoClassDefFoundError。
     */
    private static final char[] B64 =
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".toCharArray();

    private static String b64(byte[] d) {
        StringBuilder sb = new StringBuilder(((d.length + 2) / 3) * 4);
        int i = 0;
        while (i + 3 <= d.length) {
            int n = ((d[i] & 0xFF) << 16) | ((d[i + 1] & 0xFF) << 8) | (d[i + 2] & 0xFF);
            sb.append(B64[(n >> 18) & 63]).append(B64[(n >> 12) & 63])
                    .append(B64[(n >> 6) & 63]).append(B64[n & 63]);
            i += 3;
        }
        int rem = d.length - i;
        if (rem == 1) {
            int n = (d[i] & 0xFF) << 16;
            sb.append(B64[(n >> 18) & 63]).append(B64[(n >> 12) & 63]).append("==");
        } else if (rem == 2) {
            int n = ((d[i] & 0xFF) << 16) | ((d[i + 1] & 0xFF) << 8);
            sb.append(B64[(n >> 18) & 63]).append(B64[(n >> 12) & 63])
                    .append(B64[(n >> 6) & 63]).append('=');
        }
        return sb.toString();
    }
}

package com.zhitu.cane;

/**
 * 一条数据来源。蓝牙、热点 WebSocket、服务器 WebSocket、模拟器，
 * 都实现这一个接口，界面层不需要知道数据是哪来的。
 */
public abstract class Source {

    public static final int ST_IDLE = 0;
    public static final int ST_CONNECTING = 1;
    public static final int ST_ONLINE = 2;
    public static final int ST_ERROR = 3;

    public interface Listener {
        void onFrame(Frame f);
        void onStatus(int state, String text, String detail);
        void onError(String msg);
    }

    protected Listener listener;

    public abstract void start(Listener l);

    public abstract void stop();

    /** 向设备下发指令，不支持就静默忽略 */
    public void send(String cmd) { }

    public abstract String label();
}

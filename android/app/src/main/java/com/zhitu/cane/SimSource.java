package com.zhitu.cane;

import android.os.Handler;
import android.os.Looper;

import java.util.Random;

/**
 * 没连上硬件时的演示数据。
 *
 * 界面必须标明「演示」，绝不能让人误以为在测真实环境。
 *
 * 覆盖范围要和真实硬件一致：三路超声波、MPU6050 姿态、MAX30102 血氧心率、
 * 光敏控灯、握持。少任何一路，界面上就会露出「未接入」，
 * 让人误以为是软件没做——这是之前被指出的问题。
 *
 * 数据刻意保持平缓：不主动制造「请停下」级别的高危提示，
 * 免得演示时一直在报警，盖住真实使用时该听到的东西。
 */
public class SimSource extends Source {

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Random rnd = new Random();
    private volatile boolean running = false;

    private double front = 200, left = 160, right = 175;
    private double hrBase = 74, spo2Base = 97.4;
    private double phase = 0;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!running) return;

            phase += 0.12;

            front = drift(front, 95, 330, 16);
            left = drift(left, 100, 270, 12);
            right = drift(right, 105, 260, 13);

            Frame f = new Frame();
            f.front = front;
            f.left = left;
            f.right = right;
            f.hasRight = true;

            /* 姿态：模拟手持时的轻微晃动，不会触发跌倒判定 */
            f.ax = Math.sin(phase) * 0.06;
            f.ay = Math.cos(phase * 0.7) * 0.08;
            f.az = 0.99 + Math.sin(phase * 1.3) * 0.02;
            f.pitch = Math.sin(phase) * 4.0;
            f.roll = Math.cos(phase * 0.8) * 3.0;

            /* 光敏 + 灯档：跟随环境亮度，和固件三档一致 */
            f.lux = 60 + rnd.nextInt(300);
            f.led = f.lux < 25 ? 2 : f.lux < 80 ? 1 : 0;

            /* 血氧 / 心率：在正常范围内缓慢起伏，不做病态演示 */
            hrBase = clamp(hrBase + (rnd.nextDouble() - 0.5) * 1.6, 66, 84);
            spo2Base = clamp(spo2Base + (rnd.nextDouble() - 0.5) * 0.25, 96.2, 98.6);
            f.hr = Math.round(hrBase);
            f.spo2 = Math.round(spo2Base * 10) / 10.0;
            f.hasSpo2 = true;
            f.hold = 1;

            /* 电量没有分压电路，演示也不编一个数出来 */
            f.bat = Double.NaN;

            f.ts = System.currentTimeMillis();
            if (listener != null) listener.onFrame(f);

            h.postDelayed(this, 400);
        }
    };

    private double drift(double v, double min, double max, double step) {
        v += (rnd.nextDouble() - 0.5) * step * 2;
        if (v < min) v = min + rnd.nextDouble() * step;
        if (v > max) v = max - rnd.nextDouble() * step;
        return v;
    }

    private double clamp(double v, double lo, double hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    }

    @Override
    public void start(Listener l) {
        this.listener = l;
        running = true;
        l.onStatus(ST_ONLINE, "演示数据", "这不是真实读数，连上导盲杖后自动切换");
        h.postDelayed(tick, 200);
    }

    @Override
    public void stop() {
        running = false;
        h.removeCallbacks(tick);
    }

    @Override
    public String label() {
        return "演示";
    }
}

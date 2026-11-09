package com.zhitu.cane;

import android.content.Context;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;

import java.util.Locale;

/**
 * 声音与震动。对看不见屏幕的人，这两样才是真正的输出。
 * 所有播报都走这里，方便统一开关和节流。
 *
 * 注意：这里的每个方法都吞掉了异常。声音和震动只是「锦上添花」，
 * 任何一次失败都不该把整个界面带走 —— 之前缺 VIBRATE 权限时
 * vibrate() 抛 SecurityException，一启动就闪退，教训很贵。
 */
public class Speaker {

    private TextToSpeech tts;
    private Vibrator vib;
    private boolean ready = false;
    private boolean enabled = true;
    private String lastText = "";
    private long lastAt = 0;
    /** TTS 彻底不可用时置位，后面就不再反复尝试 */
    private boolean ttsDead = false;
    /** 语速由设置页给，默认 1.05 倍稍快一点 */
    private float rate = 1.05f;
    /** 震动强度倍率：弱 0.6 / 中 1 / 强 1.4 */
    private float vibScale = 1f;

    public void init(Context ctx) {
        try {
            vib = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
        } catch (Throwable ignore) {
            vib = null;
        }
        try {
            tts = new TextToSpeech(ctx.getApplicationContext(), status -> {
                if (status != TextToSpeech.SUCCESS) {
                    ttsDead = true;
                    return;
                }
                try {
                    int r = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
                    ready = r != TextToSpeech.LANG_MISSING_DATA
                            && r != TextToSpeech.LANG_NOT_SUPPORTED;
                    if (ready) tts.setSpeechRate(rate);
                    else ttsDead = true;
                } catch (Throwable ignore) {
                    ttsDead = true;
                }
            });
        } catch (Throwable e) {
            tts = null;
            ttsDead = true;
        }
    }

    public boolean isEnabled() {
        return enabled;
    }

    public void setEnabled(boolean on) {
        enabled = on;
        if (!on) stop();
    }

    public boolean ttsReady() {
        return ready && !ttsDead;
    }

    /** 设置页里的语速，0.7～1.5 */
    public void setRate(float r) {
        rate = r;
        try {
            if (ready && tts != null) tts.setSpeechRate(r);
        } catch (Throwable ignore) {
        }
    }

    /** 设置页里的震动强度，0.6～1.4 */
    public void setVibScale(float s) {
        vibScale = s;
    }

    /** 立即播报，打断上一句。同一句话 2 秒内不重复，避免刷屏。 */
    public void say(String text) {
        if (!enabled || text == null || text.isEmpty()) return;
        long now = System.currentTimeMillis();
        if (text.equals(lastText) && now - lastAt < 2000) return;
        lastText = text;
        lastAt = now;
        speak(text, "zt");
    }

    /** 状态播报：允许重复，因为用户主动点了按钮 */
    public void sayNow(String text) {
        if (!enabled || text == null) return;
        lastText = text;
        lastAt = System.currentTimeMillis();
        speak(text, "zt-now");
    }

    private void speak(String text, String id) {
        if (!ready || ttsDead || tts == null) return;
        try {
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, id);
        } catch (Throwable e) {
            ttsDead = true;
        }
    }

    public void stop() {
        if (!ready || tts == null) return;
        try {
            tts.stop();
        } catch (Throwable ignore) {
        }
    }

    public void buzz(int ms) {
        try {
            if (vib == null || !vib.hasVibrator()) return;
            long dur = Math.max(10, (long) (ms * vibScale));
            if (Build.VERSION.SDK_INT >= 26) {
                vib.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vib.vibrate(dur);
            }
        } catch (Throwable ignore) {
            // 没权限 / 某些系统把震动禁用时，静默跳过
        }
    }

    public void pattern(long[] p) {
        try {
            if (vib == null || !vib.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= 26) {
                vib.vibrate(VibrationEffect.createWaveform(p, -1));
            } else {
                vib.vibrate(p, -1);
            }
        } catch (Throwable ignore) {
        }
    }

    public void release() {
        if (tts == null) return;
        try {
            tts.stop();
            tts.shutdown();
        } catch (Throwable ignore) {
        }
        tts = null;
        ready = false;
    }
}

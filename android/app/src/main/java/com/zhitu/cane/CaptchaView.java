package com.zhitu.cane;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.util.AttributeSet;
import android.view.View;

import java.util.Random;

/**
 * 图形验证码：4 位字符，带旋转、噪点、干扰线和一道压字横线。
 * 只负责画，校验在图外做（登录页拿 code() 和用户输入比）。
 */
public class CaptchaView extends View {

    private static final String CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ3456789";

    private final Random rnd = new Random();
    private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF box = new RectF();
    private final Path path = new Path();

    private String code = "";
    private float radius;

    public CaptchaView(Context c) {
        super(c);
        init();
    }

    public CaptchaView(Context c, AttributeSet a) {
        super(c, a);
        init();
    }

    private void init() {
        radius = dp(10);
        text.setFakeBoldText(true);
        text.setTextAlign(Paint.Align.LEFT);
        line.setStyle(Paint.Style.STROKE);
        setClickable(true);
        setFocusable(true);
        setContentDescription("图形验证码，点按可以换一张");
    }

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }

    /** 换一张，返回新验证码 */
    public String newCode() {
        StringBuilder sb = new StringBuilder(4);
        for (int i = 0; i < 4; i++) sb.append(CHARS.charAt(rnd.nextInt(CHARS.length())));
        code = sb.toString();
        invalidate();
        return code;
    }

    public String code() {
        return code;
    }

    @Override
    protected void onMeasure(int wSpec, int hSpec) {
        int w = (int) dp(108);
        int h = (int) dp(48);
        setMeasuredDimension(resolveSize(w, wSpec), resolveSize(h, hSpec));
    }

    @Override
    protected void onDraw(Canvas c) {
        int w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;

        box.set(0, 0, w, h);

        // 纸感底
        fill.setShader(new LinearGradient(0, 0, w, h,
                Color.parseColor("#FBFAF8"), Color.parseColor("#F3EFE8"), Shader.TileMode.CLAMP));
        fill.setStyle(Paint.Style.FILL);
        c.drawRoundRect(box, radius, radius, fill);
        fill.setShader(null);

        // 噪点
        for (int i = 0; i < 40; i++) {
            int a = 10 + rnd.nextInt(26);
            fill.setColor(Color.argb(a, 20, 19, 15));
            c.drawCircle(rnd.nextFloat() * w, rnd.nextFloat() * h, dp(0.4f + rnd.nextFloat() * 1.2f), fill);
        }

        // 干扰曲线
        for (int i = 0; i < 3; i++) {
            line.setColor(Color.argb(45 + rnd.nextInt(40), 180, 86, 46));
            line.setStrokeWidth(dp(1));
            path.reset();
            path.moveTo(rnd.nextFloat() * w, rnd.nextFloat() * h);
            path.cubicTo(rnd.nextFloat() * w, rnd.nextFloat() * h,
                    rnd.nextFloat() * w, rnd.nextFloat() * h,
                    rnd.nextFloat() * w, rnd.nextFloat() * h);
            c.drawPath(path, line);
        }

        // 字符
        if (!code.isEmpty()) {
            float slot = w / (float) code.length();
            text.setTextSize(h * 0.56f);
            for (int i = 0; i < code.length(); i++) {
                c.save();
                float cx = slot * i + slot / 2f;
                float cy = h / 2f + text.getTextSize() / 3f;
                c.rotate((rnd.nextFloat() - 0.5f) * 22f, cx, cy);
                text.setColor(i % 2 == 0 ? Color.parseColor("#14130F") : Color.parseColor("#B4562E"));
                text.setAlpha(228);
                float tw = text.measureText(String.valueOf(code.charAt(i)));
                c.drawText(String.valueOf(code.charAt(i)), cx - tw / 2f, cy, text);
                c.restore();
            }
        }

        // 压字横线
        line.setColor(Color.argb(56, 20, 19, 15));
        line.setStrokeWidth(dp(1.2f));
        c.drawLine(dp(4), h * 0.62f, w - dp(4), h * 0.44f, line);
    }
}

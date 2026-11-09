package com.zhitu.cane;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.Paint;
import android.util.AttributeSet;
import android.view.View;

/**
 * 出行页那张地图卡。
 *
 * 定位模块没接，所以这里**不画路线**。
 * 早先版本画了一条固定的橙色虚线折线，看着像真轨迹，
 * 实际只是照抄网页里的示意形状——那属于「不该出现的」：
 * 家属看到一条完整路线，会以为真在导航。
 *
 * 现在只画淡网格 + 一个「定位不可用」的空心圆，
 * 卡片上的文字同时写「定位未接入」，图形和文字口径一致。
 */
public class MapView extends View {

    private final Paint grid = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint ring = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint dot = new Paint(Paint.ANTI_ALIAS_FLAG);

    public MapView(Context c) {
        super(c);
        init();
    }

    public MapView(Context c, AttributeSet a) {
        super(c, a);
        init();
    }

    public MapView(Context c, AttributeSet a, int defStyle) {
        super(c, a, defStyle);
        init();
    }

    private float dp(float v) {
        return v * getResources().getDisplayMetrics().density;
    }

    private void init() {
        grid.setStrokeWidth(dp(1));
        grid.setColor(0x0C14130F);

        ring.setStyle(Paint.Style.STROKE);
        ring.setStrokeWidth(dp(1.4f));
        ring.setColor(0x2E14130F);
        ring.setPathEffect(new DashPathEffect(new float[]{dp(5), dp(6)}, 0));

        dot.setColor(0x3314130F);

        setLayerType(LAYER_TYPE_SOFTWARE, null);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float step = dp(30);
        for (float x = step; x < w; x += step) {
            canvas.drawLine(x, 0, x, h, grid);
        }
        for (float y = step; y < h; y += step) {
            canvas.drawLine(0, y, w, y, grid);
        }

        /* 定位不可用的符号：一个虚线空圈，里面一个灰点。
           不画任何折线，避免被当成真实路线。 */
        float cx = w / 2f;
        float cy = h / 2f;
        float r = Math.min(w, h) * 0.22f;
        canvas.drawCircle(cx, cy, r, ring);
        canvas.drawCircle(cx, cy, dp(2.5f), dot);
    }

    @Override
    public boolean hasOverlappingRendering() {
        return false;
    }
}

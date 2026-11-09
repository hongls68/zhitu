package com.zhitu.cane;

/**
 * 一帧传感器数据。
 * 距离单位厘米，无效用 Double.NaN 表示——绝不能当成 0，
 * 否则「没有回波」会被判成「贴脸障碍」。
 */
public class Frame {
    public double front = Double.NaN;
    public double left = Double.NaN;
    public double right = Double.NaN;
    public boolean hasRight = false;   // RN=0 表示没装右探头
    public double lux = Double.NaN;
    public double bat = Double.NaN;
    public double pitch = Double.NaN;
    public double roll = Double.NaN;

    /* 三轴加速度（单位 g）。跌倒判定要用，之前只解析了角度、
       原始分量被丢掉了，导致明明有 MPU6050 却做不了跌倒识别。 */
    public double ax = Double.NaN;
    public double ay = Double.NaN;
    public double az = Double.NaN;

    /* v9 固件新增：
       spo2/hr 为 0 表示「板在但手没盖好」，不是真的 0%；
       hasSpo2=false 表示血氧板根本没接/没认出来。
       这两种在界面上必须分开说（未采集 / 未接入）。 */
    public double spo2 = Double.NaN;
    public double hr = Double.NaN;
    public boolean hasSpo2 = false;
    public double led = Double.NaN;    // 0=灭 1=低亮 2=慢闪 3=摔倒
    public double hold = Double.NaN;   // 1=手掌覆盖中

    /** 固件自报版本，如 "10"。没上报就是空串，界面不能编一个。 */
    public String fw = "";

    public long ts = 0;

    public boolean anyDistance() {
        return !Double.isNaN(front) || !Double.isNaN(left) || (hasRight && !Double.isNaN(right));
    }

    public static double parseDistance(String s) {
        if (s == null) return Double.NaN;
        double v;
        try {
            v = Double.parseDouble(s);
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
        // 固件用 -1 或 400 表示无回波
        if (v < 0 || v >= 400) return Double.NaN;
        return v;
    }
}

package com.zhitu.cane;

import java.util.HashMap;
import java.util.Map;

/**
 * 兼容两种帧：
 *   1. 本项目固件  F=165.2,L=120.4,RN=0,AX=0.02,...,LUX=420
 *   2. guide_cane_v8 调试行  前:123 左:456 右:-1 光:120 握持:1
 * 解析不出来就返回 null，交给上层丢弃。
 */
public class FrameParser {

    public static Frame parse(String line) {
        if (line == null) return null;
        line = line.trim();
        if (line.isEmpty() || line.length() < 4) return null;

        // JSON 帧（ESP32 桥自己发的欢迎包等），不含传感器字段，忽略
        if (line.charAt(0) == '{') return null;

        Frame f = new Frame();
        f.ts = System.currentTimeMillis();
        boolean sawDistance = false;

        if (line.indexOf('=') >= 0) {
            Map<String, String> kv = splitKv(line);
            sawDistance = kv.containsKey("F") || kv.containsKey("L") || kv.containsKey("RT");
            f.front = Frame.parseDistance(kv.get("F"));
            f.left = Frame.parseDistance(kv.get("L"));
            f.right = Frame.parseDistance(kv.get("RT"));
            String rn = kv.get("RN");
            if (rn != null) {
                f.hasRight = !("0".equals(rn.trim()));
            } else {
                f.hasRight = !Double.isNaN(f.right);
            }
            f.lux = num(kv.get("LUX"));
            f.bat = num(kv.get("BAT"));
            f.pitch = num(kv.get("P"));
            f.roll = num(kv.get("R"));
            f.ax = num(kv.get("AX"));
            f.ay = num(kv.get("AY"));
            f.az = num(kv.get("AZ"));

            // v9：血氧/心率/灯光/握持
            f.spo2 = num(kv.get("SPO2"));
            f.hr = num(kv.get("HR"));
            String sp = kv.get("SP");
            f.hasSpo2 = sp != null ? !("0".equals(sp.trim())) : !Double.isNaN(f.spo2);
            f.led = num(kv.get("LED"));
            f.hold = num(kv.get("HOLD"));
            String fwr = kv.get("FW");
            if (fwr != null) f.fw = fwr.trim();
        } else if (line.indexOf(':') >= 0) {
            // 中文调试行
            sawDistance = line.contains("前:") || line.contains("左:") || line.contains("右:");
            f.front = Frame.parseDistance(field(line, "前"));
            f.left = Frame.parseDistance(field(line, "左"));
            f.right = Frame.parseDistance(field(line, "右"));
            f.hasRight = !Double.isNaN(f.right);
            f.lux = num(field(line, "光"));
        } else {
            return null;
        }

        /* 关键：一帧里所有距离都是 -1（无回波）仍然是有效帧——
           它说明设备在线、只是没打到东西。若在这里返回 null，
           界面会一直显示「等待数据」，看不出设备其实是好的。
           所以只按「有没有出现距离字段」判断，不按数值判断。 */
        if (!sawDistance && Double.isNaN(f.lux) && Double.isNaN(f.bat)) {
            return null;
        }
        return f;
    }

    private static Map<String, String> splitKv(String line) {
        Map<String, String> m = new HashMap<>();
        for (String part : line.split("[,;]")) {
            int i = part.indexOf('=');
            if (i <= 0) continue;
            String k = part.substring(0, i).trim().toUpperCase();
            String v = part.substring(i + 1).trim();
            m.put(k, v);
        }
        return m;
    }

    /** 从 "前:123 左:456" 里取某个中文键的值 */
    private static String field(String line, String key) {
        int i = line.indexOf(key + ":");
        if (i < 0) return null;
        int s = i + key.length() + 1;
        int e = s;
        while (e < line.length()) {
            char c = line.charAt(e);
            if (c == ' ' || c == '\t' || c == ',') break;
            e++;
        }
        return line.substring(s, e).trim();
    }

    private static double num(String s) {
        if (s == null) return Double.NaN;
        try {
            return Double.parseDouble(s.trim());
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }
}

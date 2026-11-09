package com.zhitu.cane;

import android.content.Context;
import android.os.Build;

import java.io.File;
import java.io.FileOutputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 崩溃日志。闪退最怕的就是「什么都没有」，所以这里把堆栈和设备信息
 * 落到 Android/data/com.zhitu.cane/files/crash.txt，用文件管理器就能翻出来。
 */
public final class CrashLog {

    private CrashLog() {}

    public static File file(Context c) {
        File dir = null;
        try {
            dir = c.getExternalFilesDir(null);
        } catch (Throwable ignore) {
        }
        if (dir == null) dir = c.getFilesDir();
        return new File(dir, "crash.txt");
    }

    public static void save(Context c, String tag, Throwable t) {
        try {
            StringWriter sw = new StringWriter();
            PrintWriter pw = new PrintWriter(sw);
            pw.println("==== " + new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.CHINA)
                    .format(new Date()) + " ====");
            pw.println("tag   : " + tag);
            pw.println("app   : " + BuildConfigVersion.NAME + " (" + BuildConfigVersion.CODE + ")");
            pw.println("device: " + Build.MANUFACTURER + " " + Build.MODEL
                    + " / Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")");
            pw.println("abi   : " + (Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : "?"));
            t.printStackTrace(pw);
            pw.println();
            pw.flush();
            FileOutputStream fo = new FileOutputStream(file(c), true);
            fo.write(sw.toString().getBytes("UTF-8"));
            fo.close();
        } catch (Throwable ignore) {
            // 连日志都写不进去就只能认了，绝不能再抛
        }
    }
}

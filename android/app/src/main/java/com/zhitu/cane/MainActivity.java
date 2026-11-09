package com.zhitu.cane;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PorterDuff;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityManager;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * 界面按网页版 user.html 的「用户端」重做：顶栏 + 三个页面 + 常驻底栏。
 *
 * 和网页版的差别只有一处，但必须说清楚：网页版里的地图、血氧、心率、
 * 跌倒识别都是静态样机数据，这里一律标「未接入」，不拿假数字冒充传感器。
 */
public class MainActivity extends Activity {

    private static final int REQ_PERM = 1001;
    private static final int REQ_ENABLE_BT = 1002;

    private static final String HOTSPOT_URL = "ws://192.168.4.1:81/";

    /** 侧向判窄，固定 40 厘米，不跟提醒距离档位走 */
    private static final double T_SIDE = 40;

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Speaker spk = new Speaker();
    private SharedPreferences prefs;

    private Source source;
    private Runnable pendingAfterPerm;
    /** 最近一次连接状态，SOS 时用来判断求助手有没有真的送出去 */
    private int linkState = Source.ST_IDLE;

    /* 顶栏 */
    private View batFill;
    private TextView batTxt;

    /* 状态页 */
    private View devCard, statusHero, heroDot;
    private TextView devCardTitle, devCardSub, devCardState;
    private TextView shTitle, shSub;
    private TextView rdFront, rdLeft, rdRight, rdGround, rdTilt, rdSpo2, rdHr, rdLux, rdBat;
    private TextView tWalk, tAvoid, tFall, devBatLine;

    /* 出行页 */
    private TextView tripSub, tsMin, tsDist, tsAvoid, mapDist, feedEmpty;
    private LinearLayout voiceFeed;
    private View nightTip;

    /* 设置页 */
    private Switch swVoice, swReader, swFall, swSpo2, swHighContrast;
    private SeekBar sbRate, sbVib;
    private TextView rateVal, vibVal, thrLabel, connLine, serverLine, devChip2, devBatChip;
    private TextView segNear, segStd, segFar, segFontStd, segFontLarge, segFontXL;
    private TextView devFwLine, appVerLine, fallDesc;
    private TextView acctLine;
    private TextView btnLogout;

    /* 底栏 */
    private LinearLayout tabStatus, tabTrip, tabMe, tabSos;
    private ImageView icTabStatus, icTabTrip, icTabMe;
    private TextView txTabStatus, txTabTrip, txTabMe;

    /* 页面容器 */
    private View viewStatus, viewTrip, viewSettings, root;

    /* 连接面板 */
    private LinearLayout sheetMask;
    private EditText etServer;

    /* 运行状态 */
    private String lastAdvice = "";
    private long lastAdviceAt = 0;
    /** 上次血氧低提醒时刻；60 秒内不重复念，避免一直吵 */
    private long lastSpo2Warn = 0;
    /** 跌倒判定：连续处于摔倒姿态的起始时刻，0 表示当前没在判定 */
    private long fallSince = 0;
    /** 本轮跌倒是否已经报过，防止同一次摔倒反复播报 */
    private boolean fallAlerted = false;
    /** 跌倒后自动求助的倒计时结束时刻；>0 表示正在倒计时，可点卡片取消 */
    private long fallCountdownEnd = 0;
    /** 设备上报的固件版本，没上报就留空 */
    private String devFw = "";
    private int lastLevel = -1;
    private boolean sosArmed = false;
    private boolean loading = true;
    private long bootAt = 0;
    private int tripAvoid = 0;
    private int todayAvoid = 0;
    /** 本次打开期间真正判定到的跌倒次数 */
    private int fallCount = 0;
    private double tStop = 80;
    private double tWarn = 130;
    private float curFont = 1f;
    /** 高对比模式是否开启，影响「次要文字」的颜色计算 */
    private boolean hcOn = false;
    private int feedCount = 0;
    private int lastHeroLevel = -99;

    private final int C_TX = 0xFF14130F;
    private final int C_TX3 = 0xFF6E6960;
    private final int C_GREEN = 0xFF2C7452;
    private final int C_WARN = 0xFF8A5D10;
    private final int C_RED = 0xFFAF372B;

    /* ================= 生命周期 ================= */

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        installCrashLogger();
        try {
            boot();
        } catch (Throwable e) {
            CrashLog.save(this, "onCreate", e);
            showFatal(e);
        }
    }

    private void installCrashLogger() {
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try {
                CrashLog.save(getApplicationContext(), "uncaught:" + t.getName(), e);
            } catch (Throwable ignore) {
            }
            if (prev != null) prev.uncaughtException(t, e);
        });
    }

    private void showFatal(Throwable e) {
        try {
            TextView tv = new TextView(this);
            tv.setText("应用启动失败\n\n"
                    + e.getClass().getSimpleName() + "\n"
                    + (e.getMessage() == null ? "" : e.getMessage())
                    + "\n\n详细信息已写入 crash.txt");
            tv.setTextSize(20);
            tv.setPadding(48, 180, 48, 48);
            setContentView(tv);
        } catch (Throwable ignore) {
        }
    }

    private void boot() {
        // 没登录就别进来：直接退回登录页（防止从最近任务或外部流程直接拉起）
        if (AuthStore.sessionAccount(this) == null) {
            startActivity(new Intent(this, LoginActivity.class));
            finish();
            return;
        }

        setContentView(R.layout.activity_main);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        prefs = getSharedPreferences("zhitu", MODE_PRIVATE);
        spk.init(this);
        bootAt = System.currentTimeMillis();

        bindViews();
        setupTabs();
        setupSettings();
        setupSheet();
        applyStoredSettings();

        showTab(0, false);

        // 界面先画出来，再连数据：连接出问题也碰不到窗口
        h.postDelayed(this::restoreLastSource, 250);
        h.postDelayed(this::tickClock, 30000);

        if (devCardState != null) {
            devCardState.postDelayed(() -> spk.say("知途已启动，点连接导盲杖开始"), 600);
        }
    }

    private void bindViews() {
        root = findViewById(R.id.root);
        batFill = findViewById(R.id.batFill);
        batTxt = findViewById(R.id.batTxt);

        devCard = findViewById(R.id.devCard);
        statusHero = findViewById(R.id.statusHero);
        heroDot = findViewById(R.id.heroDot);
        devCardTitle = findViewById(R.id.devCardTitle);
        devCardSub = findViewById(R.id.devCardSub);
        devCardState = findViewById(R.id.devCardState);
        shTitle = findViewById(R.id.shTitle);
        shSub = findViewById(R.id.shSub);

        rdFront = findViewById(R.id.rdFront);
        rdLeft = findViewById(R.id.rdLeft);
        rdRight = findViewById(R.id.rdRight);
        rdGround = findViewById(R.id.rdGround);
        rdTilt = findViewById(R.id.rdTilt);
        rdSpo2 = findViewById(R.id.rdSpo2);
        rdHr = findViewById(R.id.rdHr);
        rdLux = findViewById(R.id.rdLux);
        rdBat = findViewById(R.id.rdBat);
        tWalk = findViewById(R.id.tWalk);
        tAvoid = findViewById(R.id.tAvoid);
        tFall = findViewById(R.id.tFall);
        devBatLine = findViewById(R.id.devBatLine);

        tripSub = findViewById(R.id.tripSub);
        tsMin = findViewById(R.id.tsMin);
        tsDist = findViewById(R.id.tsDist);
        tsAvoid = findViewById(R.id.tsAvoid);
        mapDist = findViewById(R.id.mapDist);
        feedEmpty = findViewById(R.id.feedEmpty);
        voiceFeed = findViewById(R.id.voiceFeed);
        nightTip = findViewById(R.id.nightTip);

        swVoice = findViewById(R.id.swVoice);
        swReader = findViewById(R.id.swReader);
        swFall = findViewById(R.id.swFall);
        swSpo2 = findViewById(R.id.swSpo2);
        swHighContrast = findViewById(R.id.swHighContrast);
        sbRate = findViewById(R.id.sbRate);
        sbVib = findViewById(R.id.sbVib);
        rateVal = findViewById(R.id.rateVal);
        vibVal = findViewById(R.id.vibVal);
        thrLabel = findViewById(R.id.thrLabel);
        connLine = findViewById(R.id.connLine);
        serverLine = findViewById(R.id.serverLine);
        devChip2 = findViewById(R.id.devChip2);
        devBatChip = findViewById(R.id.devBatChip);
        devFwLine = findViewById(R.id.devFwLine);
        appVerLine = findViewById(R.id.appVerLine);
        fallDesc = findViewById(R.id.fallDesc);
        acctLine = findViewById(R.id.acctLine);
        btnLogout = findViewById(R.id.btnLogout);

        segNear = findViewById(R.id.segNear);
        segStd = findViewById(R.id.segStd);
        segFar = findViewById(R.id.segFar);
        segFontStd = findViewById(R.id.segFontStd);
        segFontLarge = findViewById(R.id.segFontLarge);
        segFontXL = findViewById(R.id.segFontXL);

        tabStatus = findViewById(R.id.tabStatus);
        tabTrip = findViewById(R.id.tabTrip);
        tabMe = findViewById(R.id.tabMe);
        tabSos = findViewById(R.id.tabSos);
        icTabStatus = findViewById(R.id.icTabStatus);
        icTabTrip = findViewById(R.id.icTabTrip);
        icTabMe = findViewById(R.id.icTabMe);
        txTabStatus = findViewById(R.id.txTabStatus);
        txTabTrip = findViewById(R.id.txTabTrip);
        txTabMe = findViewById(R.id.txTabMe);

        viewStatus = findViewById(R.id.viewStatus);
        viewTrip = findViewById(R.id.viewTrip);
        viewSettings = findViewById(R.id.viewSettings);

        sheetMask = findViewById(R.id.sheetMask);
        etServer = findViewById(R.id.etServer);
    }

    /* ================= 顶部 / 底栏 ================= */

    private void setupTabs() {
        if (tabStatus != null) tabStatus.setOnClickListener(v -> showTab(0, true));
        if (tabTrip != null) tabTrip.setOnClickListener(v -> showTab(1, true));
        if (tabMe != null) tabMe.setOnClickListener(v -> showTab(2, true));
        if (tabSos != null) tabSos.setOnClickListener(v -> handleSos());
        if (devCard != null) devCard.setOnClickListener(v -> openSheet());
        if (statusHero != null) statusHero.setOnClickListener(v -> cancelFallSos());

        View speak = findViewById(R.id.speakBtn);
        if (speak != null) speak.setOnClickListener(v -> {
            spk.buzz(25);
            speakCurrent();
        });
    }

    private void showTab(int i, boolean announce) {
        if (viewStatus == null || viewTrip == null || viewSettings == null) return;
        viewStatus.setVisibility(i == 0 ? View.VISIBLE : View.GONE);
        viewTrip.setVisibility(i == 1 ? View.VISIBLE : View.GONE);
        viewSettings.setVisibility(i == 2 ? View.VISIBLE : View.GONE);

        paintTab(icTabStatus, txTabStatus, i == 0);
        paintTab(icTabTrip, txTabTrip, i == 1);
        paintTab(icTabMe, txTabMe, i == 2);

        if (tabStatus != null) tabStatus.setContentDescription(i == 0 ? "状态页，当前" : "状态页");
        if (tabTrip != null) tabTrip.setContentDescription(i == 1 ? "出行页，当前" : "出行页");
        if (tabMe != null) tabMe.setContentDescription(i == 2 ? "设置页，当前" : "设置页");

        if (announce && !isReaderMode()) {
            spk.buzz(20);
            spk.sayNow(i == 0 ? "状态页" : i == 1 ? "出行页" : "设置页");
        }
    }

    private void paintTab(ImageView ic, TextView tx, boolean on) {
        int c = on ? C_TX : C_TX3;
        if (ic != null) ic.setColorFilter(c, PorterDuff.Mode.SRC_IN);
        if (tx != null) tx.setTextColor(c);
    }

    /* ================= 设置页 ================= */

    private void setupSettings() {
        if (acctLine != null) {
            String a = AuthStore.sessionAccount(this);
            acctLine.setText(a == null ? "未登录" : a);
        }
        if (btnLogout != null) {
            btnLogout.setOnClickListener(v -> confirmLogout());
        }
        if (swVoice != null) {
            swVoice.setOnCheckedChangeListener((b, on) -> {
                if (loading) return;
                prefs.edit().putBoolean("voice", on).apply();
                spk.setEnabled(on);
                spk.buzz(30);
                if (on) spk.sayNow("语音播报已打开");
            });
        }
        if (swReader != null) {
            swReader.setOnCheckedChangeListener((b, on) -> {
                if (loading) return;
                prefs.edit().putBoolean("reader", on).apply();
                if (on) spk.sayNow("读屏模式已打开，界面切换不再自动播报");
            });
        }
        if (swHighContrast != null) {
            swHighContrast.setOnCheckedChangeListener((b, on) -> {
                if (loading) return;
                prefs.edit().putBoolean("hc", on).apply();
                applyHighContrast(on);
                spk.sayNow(on ? "高对比模式已打开" : "高对比模式已关闭");
            });
        }
        if (sbRate != null) {
            sbRate.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) {
                    float r = 0.7f + p * 0.1f;
                    if (rateVal != null) rateVal.setText(String.format(Locale.CHINA, "%.1f 倍", r));
                    if (!loading && fromUser) {
                        prefs.edit().putFloat("rate", r).apply();
                        spk.setRate(r);
                    }
                }
                @Override public void onStartTrackingTouch(SeekBar s) { }
                @Override public void onStopTrackingTouch(SeekBar s) {
                    spk.sayNow("语速已调整");
                }
            });
        }
        if (sbVib != null) {
            sbVib.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
                @Override public void onProgressChanged(SeekBar s, int p, boolean fromUser) {
                    String[] names = {"弱", "中", "强"};
                    if (vibVal != null) vibVal.setText(names[Math.max(0, Math.min(2, p))]);
                    if (!loading && fromUser) {
                        prefs.edit().putInt("vib", p).apply();
                        spk.setVibScale(0.6f + p * 0.4f);
                    }
                }
                @Override public void onStartTrackingTouch(SeekBar s) { }
                @Override public void onStopTrackingTouch(SeekBar s) {
                    spk.buzz(120);
                }
            });
        }

        bindThr(segNear, 45);
        bindThr(segStd, 75);
        bindThr(segFar, 120);
        bindFont(segFontStd, 1f, "标准字号");
        bindFont(segFontLarge, 1.15f, "大字号");
        bindFont(segFontXL, 1.3f, "特大字号");

        View rowFall = findViewById(R.id.rowFall);
        View rowSpo2 = findViewById(R.id.rowSpo2);
        View rowConnect = findViewById(R.id.rowConnect);
        View rowServer = findViewById(R.id.rowServer);
        if (rowFall != null) rowFall.setOnClickListener(v -> {
            if (swFall != null) swFall.performClick();
        });

        /* 跌倒求助现在是真能用的：MPU6050 本来就在板子上，固件也在发 AX/AY/AZ。
           之前标「未接入」是因为 APP 端只解析了角度、没拿加速度做判定。 */
        if (swFall != null) {
            swFall.setChecked(prefs.getBoolean("fallwarn", true));
            swFall.setOnCheckedChangeListener((b, on) -> {
                if (loading) return;
                prefs.edit().putBoolean("fallwarn", on).apply();
                if (!on) {
                    fallSince = 0;
                    fallAlerted = false;
                }
                spk.sayNow(on ? "跌倒自动求助已打开" : "跌倒自动求助已关闭");
            });
        }
        /* 血氧提醒在 v1.3 起是真的可用：MAX30102 已经能测，
           低于 92% 时语音提醒。原来这里写「未接入」是因为固件没驱动血氧。 */
        if (swSpo2 != null) {
            swSpo2.setEnabled(true);
            swSpo2.setChecked(prefs.getBoolean("spo2warn", true));
            swSpo2.setOnClickListener(v -> {
                boolean on = swSpo2.isChecked();
                prefs.edit().putBoolean("spo2warn", on).apply();
                if (on) lastSpo2Warn = 0;   // 重新打开后允许立刻提醒
                spk.sayNow(on ? "血氧提醒已打开" : "血氧提醒已关闭");
            });
        }
        if (rowSpo2 != null) rowSpo2.setOnClickListener(v -> {
            if (swSpo2 != null) swSpo2.performClick();
        });
        if (rowConnect != null) rowConnect.setOnClickListener(v -> openSheet());
        if (rowServer != null) rowServer.setOnClickListener(v -> askServer());
    }

    private void bindThr(TextView v, int cm) {
        if (v == null) return;
        v.setOnClickListener(x -> setThr(cm));
    }

    private void bindFont(TextView v, float f, String say) {
        if (v == null) return;
        v.setOnClickListener(x -> {
            prefs.edit().putFloat("font", f).apply();
            paintFontSeg(f);
            applyFontScale(f);
            spk.sayNow(say);
        });
    }

    private void notYet(String what) {
        spk.buzz(40);
        spk.sayNow(what + "还没接入，现在用不了");
        toast(what + "还没接入硬件，暂时用不了");
    }

    private void toast(String s) {
        try {
            Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
        } catch (Throwable ignore) {
        }
    }

    /** 退出登录：断掉数据源，清掉会话，回登录页 */
    private void confirmLogout() {
        String a = AuthStore.sessionAccount(this);
        new AlertDialog.Builder(this)
                .setTitle("退出登录")
                .setMessage((a == null ? "" : "当前账号 " + a + "。")
                        + "退出后要重新输入账号和密码，设备连接会断开。")
                .setPositiveButton("退出", (d, w) -> {
                    try {
                        if (source != null) source.stop();
                    } catch (Throwable ignore) {
                    }
                    AuthStore.logout(this);
                    spk.sayNow("已退出登录");
                    startActivity(new Intent(this, LoginActivity.class));
                    finish();
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void askServer() {
        EditText et = new EditText(this);
        et.setText(prefs.getString("server", ""));
        et.setHint("wss://你的域名/ws");
        et.setSingleLine(true);
        et.setTextSize(15);
        int pad = (int) (16 * getResources().getDisplayMetrics().density);
        et.setPadding(pad, pad, pad, pad);

        new AlertDialog.Builder(this)
                .setTitle("服务器地址")
                .setMessage("家属远程看时才需要。不填就只在本机用。")
                .setView(et)
                .setPositiveButton("保存", (d, w) -> {
                    String u = et.getText().toString().trim();
                    prefs.edit().putString("server", u).apply();
                    paintServerLine();
                    if (!u.isEmpty()) {
                        setSource(new WsSource(u), "server");
                        spk.sayNow("已保存，正在连接服务器");
                    } else {
                        spk.sayNow("已清空服务器地址");
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    private void paintServerLine() {
        if (serverLine == null) return;
        String s = prefs.getString("server", "");
        serverLine.setText(s.isEmpty() ? "没填 · 家属远程看时才需要" : s);
    }

    private void setThr(int cm) {
        prefs.edit().putInt("thr", cm).apply();
        applyThr(cm);
        if (thrLabel != null) {
            String level = cm == 45 ? "近" : cm == 75 ? "标准" : "远";
            thrLabel.setText(level + " · 前方 " + (cm == 45 ? 90 : cm == 75 ? 130 : 180) + " 厘米开始提醒");
        }
        spk.sayNow(cm == 45 ? "提醒距离设为近" : cm == 75 ? "提醒距离设为标准" : "提醒距离设为远");
    }

    private void applyThr(int cm) {
        if (cm == 45) {
            tStop = 55;
            tWarn = 90;
        } else if (cm == 120) {
            tStop = 110;
            tWarn = 180;
        } else {
            tStop = 80;
            tWarn = 130;
        }
        paintSeg();
    }

    private void paintSeg() {
        int thr = prefs.getInt("thr", 75);
        paintOne(segNear, thr == 45);
        paintOne(segStd, thr == 75);
        paintOne(segFar, thr == 120);

        float f = prefs.getFloat("font", 1f);
        paintOne(segFontStd, Math.abs(f - 1f) < 0.01f);
        paintOne(segFontLarge, Math.abs(f - 1.15f) < 0.01f);
        paintOne(segFontXL, Math.abs(f - 1.3f) < 0.01f);
    }

    private void paintOne(TextView v, boolean on) {
        if (v == null) return;
        v.setBackgroundResource(on ? R.drawable.bg_seg_on : 0);
        v.setTextColor(on ? C_TX : C_TX3);
    }

    private void paintFontSeg(float f) {
        paintOne(segFontStd, Math.abs(f - 1f) < 0.01f);
        paintOne(segFontLarge, Math.abs(f - 1.15f) < 0.01f);
        paintOne(segFontXL, Math.abs(f - 1.3f) < 0.01f);
    }

    private void applyStoredSettings() {
        loading = true;
        try {
            boolean voice = prefs.getBoolean("voice", true);
            spk.setEnabled(voice);
            if (swVoice != null) swVoice.setChecked(voice);

            boolean reader = prefs.getBoolean("reader", false);
            if (swReader != null) swReader.setChecked(reader);

            boolean hc = prefs.getBoolean("hc", false);
            if (swHighContrast != null) swHighContrast.setChecked(hc);
            applyHighContrast(hc);

            float rate = prefs.getFloat("rate", 1.0f);
            spk.setRate(rate);
            if (sbRate != null) {
                int p = Math.round((rate - 0.7f) / 0.1f);
                sbRate.setProgress(Math.max(0, Math.min(8, p)));
            }
            if (rateVal != null) rateVal.setText(String.format(Locale.CHINA, "%.1f 倍", rate));

            int vib = prefs.getInt("vib", 2);
            spk.setVibScale(0.6f + vib * 0.4f);
            if (sbVib != null) sbVib.setProgress(Math.max(0, Math.min(2, vib)));
            if (vibVal != null) vibVal.setText(new String[]{"弱", "中", "强"}[Math.max(0, Math.min(2, vib))]);

            applyThr(prefs.getInt("thr", 75));
            paintSeg();

            float f = prefs.getFloat("font", 1.15f);
            applyFontScale(f);
            paintFontSeg(f);

            paintServerLine();
            if (etServer != null) etServer.setText(prefs.getString("server", ""));

            /* 版本号必须取自代码常量。之前这里是写死的「v1.2」，
               包都升到 1.4 了，界面上还印着 1.2，属于自己骗自己。 */
            if (appVerLine != null) {
                appVerLine.setText("知途用户端 v" + BuildConfigVersion.NAME + " · 数据存储于本机");
            }
            if (swFall != null) swFall.setChecked(prefs.getBoolean("fallwarn", true));
            if (devFwLine != null && devFw.isEmpty()) {
                devFwLine.setText("固件 — · 尚未连上设备");
            }
        } finally {
            loading = false;
        }
    }

    /* ================= 字号 / 高对比 ================= */

    private void applyFontScale(float f) {
        curFont = f;
        if (root == null) return;
        scaleText(root, f);
    }

    private void scaleText(View v, float f) {
        if (v == null) return;
        if (v instanceof TextView) {
            TextView t = (TextView) v;
            Object tag = t.getTag(R.id.tag_base_text);
            float base;
            if (tag instanceof Float) {
                base = (Float) tag;
            } else {
                base = t.getTextSize();
                t.setTag(R.id.tag_base_text, base);
            }
            t.setTextSize(TypedValue.COMPLEX_UNIT_PX, base * f);
        }
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) {
                scaleText(g.getChildAt(i), f);
            }
        }
    }

    private void applyHighContrast(boolean on) {
        hcOn = on;
        try {
            if (root != null) root.setBackgroundColor(on ? 0xFFFFFFFF : 0xFFF7F6F3);
            if (viewStatus != null) viewStatus.setBackgroundColor(on ? 0xFFFFFFFF : 0xFFFBFAF8);
            if (viewTrip != null) viewTrip.setBackgroundColor(on ? 0xFFFFFFFF : 0xFFFBFAF8);
            if (viewSettings != null) viewSettings.setBackgroundColor(on ? 0xFFFFFFFF : 0xFFFBFAF8);
            if (shSub != null) shSub.setTextColor(cTx3());
            if (root != null) recolorTree(root, on);
        } catch (Throwable ignore) {
        }
    }

    /** 高对比下把各种浅灰统一压深，否则白底上的灰字反而更难认 */
    private int cTx3() {
        return hcOn ? 0xFF2A2A2A : C_TX3;
    }

    private void recolorTree(View v, boolean on) {
        if (v instanceof TextView) {
            TextView t = (TextView) v;
            int c = t.getCurrentTextColor();
            if (c == C_TX3 || c == 0xFF5C584F) {
                t.setTextColor(on ? 0xFF2A2A2A : C_TX3);
            }
        }
        if (v instanceof ViewGroup) {
            ViewGroup g = (ViewGroup) v;
            for (int i = 0; i < g.getChildCount(); i++) recolorTree(g.getChildAt(i), on);
        }
    }

    /* ================= 连接 ================= */

    private void setupSheet() {
        if (sheetMask != null) {
            sheetMask.setOnClickListener(v -> closeSheet());
        }
        View cancel = findViewById(R.id.btnCancel);
        if (cancel != null) cancel.setOnClickListener(v -> closeSheet());

        View ble = findViewById(R.id.btnBle);
        if (ble != null) ble.setOnClickListener(v -> {
            closeSheet();
            startBle();
        });

        View wifi = findViewById(R.id.btnWifi);
        if (wifi != null) wifi.setOnClickListener(v -> {
            closeSheet();
            setSource(new WsSource(HOTSPOT_URL), "wifi");
            spk.sayNow("正在连接导盲杖热点");
        });

        View server = findViewById(R.id.btnServer);
        if (server != null) server.setOnClickListener(v -> {
            String u = etServer == null ? "" : etServer.getText().toString().trim();
            if (u.isEmpty()) {
                spk.sayNow("请先填服务器地址");
                toast("先在输入框里填服务器地址");
                return;
            }
            prefs.edit().putString("server", u).apply();
            paintServerLine();
            closeSheet();
            setSource(new WsSource(u), "server");
            spk.sayNow("正在连接服务器");
        });

        View sim = findViewById(R.id.btnSim);
        if (sim != null) sim.setOnClickListener(v -> {
            closeSheet();
            setSource(new SimSource(), "sim");
            spk.sayNow("正在使用演示数据");
        });
    }

    private void openSheet() {
        if (sheetMask == null) return;
        sheetMask.setVisibility(View.VISIBLE);
        sheetMask.setAlpha(0f);
        sheetMask.animate().alpha(1f).setDuration(160).start();
        spk.buzz(30);
    }

    private void closeSheet() {
        if (sheetMask != null) sheetMask.setVisibility(View.GONE);
    }

    private void startBle() {
        if (!BleSource.hasPermission(this)) {
            pendingAfterPerm = this::startBle;
            requestBlePermission();
            return;
        }
        BluetoothManager bm = (BluetoothManager) getSystemService(Context.BLUETOOTH_SERVICE);
        BluetoothAdapter ad = bm == null ? null : bm.getAdapter();
        if (ad == null) {
            setLinkStatus(Source.ST_ERROR, "没有蓝牙", "这台设备不支持蓝牙");
            spk.sayNow("这台设备没有蓝牙");
            return;
        }
        boolean enabled;
        try {
            enabled = ad.isEnabled();
        } catch (SecurityException e) {
            enabled = false;
        }
        if (!enabled) {
            spk.sayNow("请打开手机蓝牙");
            try {
                startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), REQ_ENABLE_BT);
            } catch (Exception e) {
                setLinkStatus(Source.ST_ERROR, "蓝牙没开", "请到系统设置里打开蓝牙");
            }
            return;
        }
        setSource(new BleSource(this), "ble");
        spk.sayNow("正在扫描导盲杖");
    }

    private void requestBlePermission() {
        /* Android 6.0 以下没有运行时权限，装完即授权：
           直接走原本排队的动作，不要调用 requestPermissions（那是 API 23 才有的） */
        if (Build.VERSION.SDK_INT < 23) {
            Runnable queued = pendingAfterPerm;
            pendingAfterPerm = null;
            if (queued != null) queued.run();
            return;
        }
        String[] perms;
        if (Build.VERSION.SDK_INT >= 31) {
            perms = new String[]{
                    Manifest.permission.BLUETOOTH_SCAN,
                    Manifest.permission.BLUETOOTH_CONNECT
            };
        } else {
            perms = new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
        }
        requestPermissions(perms, REQ_PERM);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (code != REQ_PERM) return;
        boolean all = res.length > 0;
        for (int r : res) if (r != PackageManager.PERMISSION_GRANTED) all = false;
        if (all) {
            Runnable r = pendingAfterPerm;
            pendingAfterPerm = null;
            if (r != null) r.run();
        } else {
            setLinkStatus(Source.ST_ERROR, "没给蓝牙权限", "到系统设置里允许「附近的设备」权限");
            spk.sayNow("没有蓝牙权限，连接不了");
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_ENABLE_BT) {
            if (res == RESULT_OK) startBle();
            else spk.sayNow("蓝牙没有打开");
        }
    }

    private void setSource(Source s, String mode) {
        if (source != null) {
            try {
                source.stop();
            } catch (Throwable ignore) {
            }
        }
        source = s;
        prefs.edit().putString("mode", mode).apply();

        lastLevel = -1;
        lastAdvice = "";
        lastAdviceAt = 0;

        try {
            s.start(new Source.Listener() {
                @Override
                public void onFrame(Frame f) {
                    runOnUiThread(() -> {
                        try {
                            applyFrame(f);
                        } catch (Throwable e) {
                            CrashLog.save(MainActivity.this, "applyFrame", e);
                        }
                    });
                }

                @Override
                public void onStatus(int state, String text, String detail) {
                    runOnUiThread(() -> {
                        try {
                            setLinkStatus(state, text, detail);
                            if (state == Source.ST_ONLINE) {
                                spk.buzz(60);
                                spk.sayNow(text + "。" + (detail == null ? "" : detail));
                                addFeed("已连接 " + text, 3);
                            }
                        } catch (Throwable e) {
                            CrashLog.save(MainActivity.this, "onStatus", e);
                        }
                    });
                }

                @Override
                public void onError(String msg) {
                    runOnUiThread(() -> {
                        try {
                            setLinkStatus(Source.ST_ERROR, "连接失败", msg);
                            spk.sayNow("连接失败。" + msg);
                        } catch (Throwable e) {
                            CrashLog.save(MainActivity.this, "onError", e);
                        }
                    });
                }
            });
        } catch (Throwable e) {
            CrashLog.save(this, "source.start", e);
            setLinkStatus(Source.ST_ERROR, "连不上", "点连接卡换一种方式试试");
            spk.sayNow("连接失败，换一种方式试试");
        }
    }

    private void setLinkStatus(int state, String title, String sub) {
        linkState = state;
        String chip;
        int chipColor;
        switch (state) {
            case Source.ST_ONLINE:
                chip = "已连接";
                chipColor = C_GREEN;
                break;
            case Source.ST_CONNECTING:
                chip = "连接中";
                chipColor = C_WARN;
                break;
            case Source.ST_ERROR:
                chip = "连接失败";
                chipColor = C_RED;
                break;
            default:
                chip = "未连接";
                chipColor = C_TX3;
        }

        if (devCardState != null) {
            devCardState.setText(chip);
            devCardState.setTextColor(chipColor);
        }
        if (devChip2 != null) {
            devChip2.setText(chip);
            devChip2.setTextColor(chipColor);
        }
        if (devCardTitle != null) {
            devCardTitle.setText(state == Source.ST_ONLINE ? "已连接导盲杖" : "连接导盲杖");
        }
        if (devCardSub != null) {
            devCardSub.setText(sub == null || sub.isEmpty() ? "点按开始扫描" : sub);
        }
        if (connLine != null) {
            connLine.setText((source == null ? "无数据来源" : source.label()) + " · 点按切换");
        }
        if (devCard != null) {
            devCard.setContentDescription("连接导盲杖，当前" + chip + "，"
                    + (sub == null ? "" : sub) + "，点按选择连接方式");
        }
    }

    /* ================= 数据 ================= */

    private void applyFrame(Frame f) {
        if (f == null) return;

        /* 固件版本以设备上报为准。之前这里写死 "v0.4.1-edge"，
           那个版本号从来没存在过。演示数据没有固件，就直说。 */
        if (source instanceof SimSource) {
            if (!"DEMO".equals(devFw)) {
                devFw = "DEMO";
                if (devFwLine != null) devFwLine.setText("演示数据 · 没有真实固件");
            }
        } else if (f.fw != null && !f.fw.isEmpty() && !f.fw.equals(devFw)) {
            devFw = f.fw;
            if (devFwLine != null) devFwLine.setText("固件 v" + devFw + " · 设备在线");
        }

        setRead(rdFront, f.front);
        setRead(rdLeft, f.left);
        if (f.hasRight) setRead(rdRight, f.right);
        else if (rdRight != null) {
            rdRight.setText("未装");
            rdRight.setTextColor(cTx3());
        }

        if (rdTilt != null) {
            if (Double.isNaN(f.pitch)) {
                rdTilt.setText("—");
                rdTilt.setTextColor(cTx3());
            } else {
                rdTilt.setText(String.format(Locale.CHINA, "%.0f 度", Math.abs(f.pitch)));
                rdTilt.setTextColor(C_TX);
            }
        }

        if (rdLux != null) {
            if (Double.isNaN(f.lux)) {
                rdLux.setText("—");
                rdLux.setTextColor(cTx3());
            } else {
                String s = f.lux < 60 ? "昏暗" : f.lux < 160 ? "偏暗" : "明亮";
                rdLux.setText(s);
                rdLux.setTextColor(C_TX);
            }
        }

        /* 血氧 / 心率：三种状态必须分开
             没接血氧板   → 未接入
             板在没盖手   → 未采集（固件发 0，不是真的 0%）
             有效读数     → 97% / 74 次每分 */
        if (rdSpo2 != null) {
            if (!f.hasSpo2) {
                rdSpo2.setText("未接入");
                rdSpo2.setTextColor(cTx3());
            } else if (Double.isNaN(f.spo2) || f.spo2 <= 0) {
                rdSpo2.setText("未采集");
                rdSpo2.setTextColor(cTx3());
            } else {
                rdSpo2.setText(String.format(Locale.CHINA, "%.0f%%", f.spo2));
                rdSpo2.setTextColor(f.spo2 < 92 ? C_RED : C_TX);
            }
        }
        if (rdHr != null) {
            if (!f.hasSpo2) {
                rdHr.setText("未接入");
                rdHr.setTextColor(cTx3());
            } else if (Double.isNaN(f.hr) || f.hr <= 0) {
                rdHr.setText("未采集");
                rdHr.setTextColor(cTx3());
            } else {
                rdHr.setText(String.format(Locale.CHINA, "%.0f 次每分", f.hr));
                rdHr.setTextColor(C_TX);
            }
        }

        /* 低血氧提醒：只有「有效读数」才触发。
           0 是未采集，不是血氧 0%，绝不能拿它报警。 */
        if (f.hasSpo2 && f.spo2 > 0 && f.spo2 < 92
                && prefs.getBoolean("spo2warn", true)) {
            long nowMs = System.currentTimeMillis();
            if (nowMs - lastSpo2Warn > 60000) {
                lastSpo2Warn = nowMs;
                spk.buzz(120);
                spk.sayNow("血氧 " + Math.round(f.spo2) + "，偏低，请坐下来休息");
                addFeed("血氧 " + Math.round(f.spo2) + "%，偏低", 2);
            }
        }

        if (rdBat != null) {
            if (Double.isNaN(f.bat)) {
                /* A3 接的是 ESP32-CAM 回传，没有电池分压，本来就测不到电量。
                   写「未接入」比留一个「—」清楚：不是没读数，是没这个硬件。 */
                rdBat.setText("未接入");
                rdBat.setTextColor(cTx3());
            } else {
                rdBat.setText(String.format(Locale.CHINA, "%.0f%%", f.bat));
                rdBat.setTextColor(C_TX);
            }
        }

        paintBattery(f.bat);

        if (nightTip != null) {
            boolean dark = !Double.isNaN(f.lux) && f.lux < 80;
            nightTip.setVisibility(dark ? View.VISIBLE : View.GONE);
        }

        // ---- 判断 ----
        boolean hf = !Double.isNaN(f.front);
        boolean hl = !Double.isNaN(f.left);
        boolean hr = f.hasRight && !Double.isNaN(f.right);

        String title, sub, say;
        int level, stateColor;

        if (hf && f.front < tStop) {
            title = "请停下";
            sub = "正前方 " + cm(f.front) + " 有障碍，停一下等它过去";
            say = "前方有障碍，请停下";
            level = 2;
            stateColor = C_RED;
        } else if (hf && f.front < tWarn) {
            title = "慢一点";
            sub = "正前方 " + cm(f.front) + "，减速通过";
            say = "前方比较近，慢一点";
            level = 1;
            stateColor = C_WARN;
        } else if (hl && hr && f.left < T_SIDE && f.right < T_SIDE) {
            title = "两侧很窄";
            sub = "左右都很窄，减速直行";
            say = "两侧都很窄，减速直行";
            level = 1;
            stateColor = C_WARN;
        } else if (hl && f.left < T_SIDE) {
            title = "左边很窄";
            sub = "左侧 " + cm(f.left) + "，往右靠一点";
            say = "左边很窄，往右靠一点";
            level = 1;
            stateColor = C_WARN;
        } else if (hr && f.right < T_SIDE) {
            title = "右边很窄";
            sub = "右侧 " + cm(f.right) + "，往左靠一点";
            say = "右边很窄，往左靠一点";
            level = 1;
            stateColor = C_WARN;
        } else if (hf || hl) {
            title = "安全通行";
            sub = "正前方 " + cm(f.front) + " 内没有障碍";
            say = "前方通畅";
            level = 0;
            stateColor = C_TX;
        } else {
            title = "等待数据";
            sub = "探头暂时没有回波";
            say = "等待数据";
            level = -1;
            stateColor = cTx3();
        }

        long now = System.currentTimeMillis();
        checkFall(f, now);

        /* 跌倒倒计时优先占用状态卡：这时候最要紧的是「还剩几秒」，
           不能被距离判断盖掉。点卡片可以取消。 */
        if (fallCountdownEnd > 0) {
            long leftSec = Math.max(1, (fallCountdownEnd - now + 999) / 1000);
            title = "跌倒求助 " + leftSec + " 秒";
            sub = "点这张卡片可以取消";
            level = 2;
            stateColor = C_RED;
        }

        if (shTitle != null) {
            shTitle.setText(title);
            shTitle.setTextColor(stateColor);
        }
        if (shSub != null) shSub.setText(sub);
        paintHero(level);
        if (statusHero != null) {
            statusHero.setContentDescription("当前状态：" + title + "。" + sub);
        }

        boolean changed = level != lastLevel || !title.equals(lastAdvice);
        boolean dangerRepeat = level == 2 && now - lastAdviceAt > 3000;

        if (level >= 0 && (changed || dangerRepeat)) {
            if (level == 2) spk.pattern(new long[]{0, 160, 90, 160});
            spk.say(say);
            if (changed) {
                if (level > 0) tripAvoid++;
                todayAvoid++;
                addFeed(say, level);
                paintStats();
            }
            lastAdvice = title;
            lastAdviceAt = now;
            lastLevel = level;
        }
    }

    /* ================= 跌倒判定 ================= */

    /**
     * 用 MPU6050 的倾角判跌倒。
     *
     * 为什么不用「合加速度明显偏离 1g」：人躺在地上时重力照样分布在三轴里，
     * 合值仍然接近 1g，跟站着没区别。真正区分「躺」和「站」的是倾角。
     * 所以判据是倾角超过 60° 且持续 2 秒——持续这一条是为了避开弯腰、
     * 捡东西、蹲下这类几秒钟就结束的动作。
     *
     * 判定成立后进入 5 秒倒计时，期间点状态卡可以取消；
     * 不取消就在倒计时结束时发求助。中途自己站直了也算没事，直接撤掉。
     */
    private void checkFall(Frame f, long now) {
        if (prefs == null || !prefs.getBoolean("fallwarn", true)) {
            fallSince = 0;
            fallCountdownEnd = 0;
            fallAlerted = false;
            return;
        }
        if (Double.isNaN(f.pitch)) return;

        boolean fallen = Math.abs(f.pitch) > 60;

        if (fallen) {
            if (fallSince == 0) fallSince = now;
            if (!fallAlerted && now - fallSince > 2000) {
                fallAlerted = true;
                fallCountdownEnd = now + 5000;
                fallCount++;
                paintStats();
                spk.pattern(new long[]{0, 220, 120, 220});
                spk.sayNow("检测到跌倒，五秒后自动求助。点屏幕可以取消");
                addFeed("检测到跌倒，5 秒后自动求助", 2);
            }
        } else {
            fallSince = 0;
            if (fallCountdownEnd > 0) {
                fallCountdownEnd = 0;
                spk.sayNow("已恢复直立，求助取消");
            }
            fallAlerted = false;
        }

        if (fallCountdownEnd > 0 && now >= fallCountdownEnd) {
            sendSos("跌倒");
        }
    }

    private void setRead(TextView v, double cmVal) {
        if (v == null) return;
        if (Double.isNaN(cmVal)) {
            v.setText("—");
            v.setTextColor(cTx3());
            return;
        }
        v.setText(String.format(Locale.CHINA, "%.1f 米", cmVal / 100.0));
        v.setTextColor(C_TX);
    }

    private void paintHero(int level) {
        if (statusHero == null) return;
        if (level == lastHeroLevel) return;
        lastHeroLevel = level;
        int bg = level == 2 ? 0xFFFDF1ED : level == 1 ? 0xFFFCF7EC : 0xFFFBFAF8;
        try {
            // 用 drawable 上色，直接 setBackgroundColor 会把 20dp 圆角丢掉
            statusHero.setBackgroundResource(R.drawable.bg_hero);
            if (statusHero.getBackground() != null) {
                statusHero.getBackground().setColorFilter(bg, PorterDuff.Mode.SRC_IN);
            }
        } catch (Throwable ignore) {
        }
        if (heroDot != null) {
            int c = level == 2 ? C_RED : level == 1 ? C_WARN : C_GREEN;
            try {
                heroDot.getBackground().setColorFilter(c, PorterDuff.Mode.SRC_IN);
            } catch (Throwable ignore) {
            }
        }
    }

    private void paintBattery(double pct) {
        if (batTxt != null) {
            batTxt.setText(Double.isNaN(pct) ? "未接" : String.format(Locale.CHINA, "%.0f%%", pct));
        }
        if (devBatLine != null) {
            devBatLine.setText(Double.isNaN(pct) ? "电量 —" : String.format(Locale.CHINA, "电量 %.0f%%", pct));
        }
        if (devBatChip != null) {
            devBatChip.setText(Double.isNaN(pct) ? "电量 —" : String.format(Locale.CHINA, "%.0f%%", pct));
        }
        if (batFill != null) {
            float d = getResources().getDisplayMetrics().density;
            int full = (int) (23 * d - 3 * d);
            int w = Double.isNaN(pct) ? 1 : Math.max(1, (int) (full * Math.max(0, Math.min(100, pct)) / 100f));
            ViewGroup.LayoutParams lp = batFill.getLayoutParams();
            if (lp != null && lp.width != w) {
                lp.width = w;
                batFill.setLayoutParams(lp);
            }
        }
    }

    private void paintStats() {
        int mins = sessionMinutes();
        if (tWalk != null) tWalk.setText(String.valueOf(mins));
        if (tAvoid != null) tAvoid.setText(String.valueOf(todayAvoid));
        if (tFall != null) tFall.setText(String.valueOf(fallCount));
        if (tsAvoid != null) tsAvoid.setText(tripAvoid + " 次");
        if (tsMin != null) tsMin.setText(mins + " 分");
        /* 没有 GPS、也没有计步。这里只能如实说「打开了多久」，
           写成「已行走」会让人以为有里程统计。 */
        if (tripSub != null) tripSub.setText("本次已打开 " + mins + " 分钟 · 定位未接入");
        if (mapDist != null) mapDist.setText("未接入");
        if (tsDist != null) tsDist.setText("未接入");
    }

    /** 本次打开 App 的时长。不是行走时长，界面上必须照这个说。 */
    private int sessionMinutes() {
        return (int) Math.max(0, (System.currentTimeMillis() - bootAt) / 60000L);
    }

    private void tickClock() {
        try {
            paintStats();
        } catch (Throwable ignore) {
        }
        h.postDelayed(this::tickClock, 30000);
    }

    private String cm(double v) {
        if (v >= 100) return String.format(Locale.CHINA, "%.1f 米", v / 100.0);
        return String.format(Locale.CHINA, "%.0f 厘米", v);
    }

    /* ================= 提示流 ================= */

    private void addFeed(String text, int kind) {
        if (voiceFeed == null || text == null) return;
        try {
            if (feedEmpty != null) feedEmpty.setVisibility(View.GONE);

            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.HORIZONTAL);
            int padV = (int) (13 * getResources().getDisplayMetrics().density);
            row.setPadding(0, padV, 0, padV);

            View dot = new View(this);
            LinearLayout.LayoutParams dlp = new LinearLayout.LayoutParams(
                    (int) (5 * getResources().getDisplayMetrics().density),
                    (int) (5 * getResources().getDisplayMetrics().density));
            dlp.topMargin = (int) (7 * getResources().getDisplayMetrics().density);
            dot.setLayoutParams(dlp);
            int c = kind == 2 ? C_RED : kind == 1 ? C_WARN : kind == 3 ? 0xFF2E6B5E : 0xFFA8A399;
            dot.setBackgroundResource(R.drawable.dot_circle);
            dot.getBackground().setColorFilter(c, PorterDuff.Mode.SRC_IN);
            row.addView(dot);

            LinearLayout col = new LinearLayout(this);
            col.setOrientation(LinearLayout.VERTICAL);
            LinearLayout.LayoutParams clp = new LinearLayout.LayoutParams(
                    0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            clp.leftMargin = (int) (11 * getResources().getDisplayMetrics().density);
            col.setLayoutParams(clp);

            TextView tv = new TextView(this);
            tv.setText(text);
            // 记下基准 px 再乘当前字号，否则改两次字号会越放越大
            float basePx = TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_SP, 12.5f, getResources().getDisplayMetrics());
            tv.setTag(R.id.tag_base_text, basePx);
            tv.setTextSize(TypedValue.COMPLEX_UNIT_PX, basePx * curFont);
            tv.setTextColor(C_TX);
            tv.setLineSpacing(0, 1.35f);
            col.addView(tv);

            TextView tm = new TextView(this);
            tm.setText(new SimpleDateFormat("HH:mm:ss", Locale.CHINA).format(new Date()));
            float timeBase = TypedValue.applyDimension(
                    TypedValue.COMPLEX_UNIT_SP, 9.5f, getResources().getDisplayMetrics());
            tm.setTag(R.id.tag_base_text, timeBase);
            tm.setTextSize(TypedValue.COMPLEX_UNIT_PX, timeBase * curFont);
            tm.setTextColor(cTx3());
            tm.setPadding(0, (int) (4 * getResources().getDisplayMetrics().density), 0, 0);
            col.addView(tm);

            row.addView(col);
            voiceFeed.addView(row, 0);
            feedCount++;

            while (feedCount > 12 && voiceFeed.getChildCount() > 12) {
                voiceFeed.removeViewAt(voiceFeed.getChildCount() - 1);
                feedCount--;
            }
        } catch (Throwable e) {
            CrashLog.save(this, "addFeed", e);
        }
    }

    /* ================= 求助 ================= */

    private void handleSos() {
        if (!sosArmed) {
            sosArmed = true;
            spk.buzz(120);
            spk.sayNow("再点一下，确认发出求助");
            toast("再点一下确认求助");
            if (shTitle != null) {
                shTitle.setText("确认求助？");
                shTitle.setTextColor(C_RED);
                shSub.setText("5 秒内再点一下「求助」就发出");
            }
            h.postDelayed(() -> {
                if (sosArmed) {
                    sosArmed = false;
                    spk.sayNow("求助已取消");
                }
            }, 5000);
            return;
        }
        sosArmed = false;
        sendSos(null);
    }

    /** 真正把求助发出去。手动点两下、跌倒倒计时结束，都走这里。 */
    private void sendSos(String reason) {
        sosArmed = false;
        fallCountdownEnd = 0;
        fallAlerted = false;
        boolean real = linkState == Source.ST_ONLINE && !(source instanceof SimSource);
        spk.pattern(new long[]{0, 400, 120, 400, 120, 400});
        if (real) {
            spk.sayNow("已发出求助，请留在原地");
            addFeed(reason == null ? "紧急求助已发出" : reason + "求助已发出", 2);
            toast("求助已发出");
        } else {
            /* 没连设备时这条求助只在本机响，家属收不到。
               必须说清楚，不能让人以为已经通知到人了。 */
            spk.sayNow("求助提示已在本机发出。当前没连设备，家属收不到");
            addFeed("本机求助提示（未连设备，家属收不到）", 2);
            toast("已在本机提示；未连设备，家属收不到");
        }
        if (source != null) {
            try {
                source.send("SOS");
            } catch (Throwable ignore) {
            }
        }
        if (shTitle != null) {
            shTitle.setText(real ? "求助已发出" : "仅本机提示");
            shTitle.setTextColor(C_RED);
            shSub.setText(real ? "请留在原地，杖会持续发出提示" : "未连设备，家属收不到这条求助");
        }
    }

    /** 用户在倒计时里点了卡片，说明人没事 */
    private void cancelFallSos() {
        if (fallCountdownEnd <= 0) return;
        fallCountdownEnd = 0;
        fallAlerted = false;
        fallSince = 0;
        spk.buzz(60);
        spk.sayNow("已取消求助");
        addFeed("已取消跌倒求助", 0);
        toast("已取消");
    }

    /* ================= 杂项 ================= */

    private boolean isReaderMode() {
        if (prefs == null) return false;
        if (prefs.getBoolean("reader", false)) return true;
        AccessibilityManager am = (AccessibilityManager) getSystemService(Context.ACCESSIBILITY_SERVICE);
        return am != null && am.isEnabled();
    }

    private boolean isTalkbackOn() {
        AccessibilityManager am = (AccessibilityManager) getSystemService(Context.ACCESSIBILITY_SERVICE);
        return am != null && am.isEnabled();
    }

    private void speakCurrent() {
        if (shTitle == null) return;
        String t = shTitle.getText().toString();
        String s = shSub == null ? "" : shSub.getText().toString();
        spk.sayNow(t + "。" + s);
        if (isTalkbackOn() && shTitle != null) {
            try {
                shTitle.sendAccessibilityEvent(AccessibilityEvent.TYPE_VIEW_FOCUSED);
            } catch (Throwable ignore) {
            }
        }
    }

    private void restoreLastSource() {
        try {
            String lastMode = prefs == null ? "sim" : prefs.getString("mode", "sim");
            switch (lastMode) {
                case "ble":
                    setSource(new BleSource(this), "ble");
                    break;
                case "wifi":
                    setSource(new WsSource(HOTSPOT_URL), "wifi");
                    break;
                case "server": {
                    String s = prefs.getString("server", "");
                    if (s != null && !s.isEmpty()) setSource(new WsSource(s), "server");
                    else setSource(new SimSource(), "sim");
                    break;
                }
                default:
                    setSource(new SimSource(), "sim");
            }
        } catch (Throwable e) {
            CrashLog.save(this, "restoreLastSource", e);
            setLinkStatus(Source.ST_ERROR, "连接失败", "点连接卡换一种方式");
        }
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        try {
            if (source != null) source.stop();
        } catch (Throwable ignore) {
        }
        spk.release();
        h.removeCallbacksAndMessages(null);
    }
}

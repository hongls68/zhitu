package com.zhitu.cane;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * 蓝牙（BLE）连接导盲杖。
 *
 * 用的是 Nordic UART Service（NUS）这组 UUID，ESP32 上最常见：
 *   Service  6e400001-b5a3-f393-e0a9-e50e24dcca9e
 *   TX       6e400003-...  设备 → 手机，notify
 *   RX       6e400002-...  手机 → 设备，write
 * 固件那边按同一组 UUID 建服务即可，手机上不用装任何库。
 */
public class BleSource extends Source {

    private static final UUID SVC = UUID.fromString("6e400001-b5a3-f393-e0a9-e50e24dcca9e");
    private static final UUID TX = UUID.fromString("6e400003-b5a3-f393-e0a9-e50e24dcca9e");
    private static final UUID RX = UUID.fromString("6e400002-b5a3-f393-e0a9-e50e24dcca9e");
    private static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final UUID[] SERVICE_FILTER = new UUID[]{SVC};

    private final Context ctx;
    private final Handler h = new Handler(Looper.getMainLooper());

    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private BluetoothGatt gatt;
    private BluetoothGattCharacteristic txChar, rxChar;

    private StringBuilder buf = new StringBuilder();
    private volatile boolean wantOpen = false;
    private int retry = 0;
    private String lastName = "";

    public BleSource(Context c) {
        this.ctx = c.getApplicationContext();
    }

    /** 权限是否齐（Android 12 前后要求不同） */
    public static boolean hasPermission(Context c) {
        /* Android 6.0 以下没有运行时权限：装完就带着，不再询问 */
        if (Build.VERSION.SDK_INT < 23) return true;
        if (Build.VERSION.SDK_INT >= 31) {
            return c.checkSelfPermission(Manifest.permission.BLUETOOTH_SCAN) == PackageManager.PERMISSION_GRANTED
                    && c.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void start(Listener l) {
        this.listener = l;
        wantOpen = true;
        retry = 0;
        relaxed = false;
        buf.setLength(0);

        BluetoothManager bm = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        adapter = bm == null ? null : bm.getAdapter();
        if (adapter == null) {
            l.onStatus(ST_ERROR, "没有蓝牙", "这台设备不支持蓝牙");
            return;
        }
        if (!adapter.isEnabled()) {
            l.onStatus(ST_ERROR, "蓝牙没开", "请先打开手机蓝牙，再回来点这里");
            return;
        }
        if (!hasPermission(ctx)) {
            l.onStatus(ST_ERROR, "缺少蓝牙权限", "请在系统设置里允许本应用使用附近的设备");
            return;
        }

        scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            l.onStatus(ST_ERROR, "蓝牙不可用", "扫描器没有就绪，试试关掉蓝牙再打开");
            return;
        }

        l.onStatus(ST_CONNECTING, "正在扫描", "请让导盲杖开机，靠近手机");
        startScan();
    }

    private void startScan() {
        if (!wantOpen) return;
        List<ScanFilter> filters = new ArrayList<>();
        // 按服务 UUID 过滤最稳：设备名可以随便改，UUID 不会
        filters.add(new ScanFilter.Builder()
                .setServiceUuid(new ParcelUuid(SVC))
                .build());
        ScanSettings settings = new ScanSettings.Builder()
                .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
                .build();
        try {
            scanner.startScan(filters, settings, scanCb);
        } catch (SecurityException e) {
            listener.onStatus(ST_ERROR, "缺少蓝牙权限", "系统拒绝了扫描请求");
            return;
        }
        // 15 秒没找到就放宽条件再扫一次（有些固件没广播服务 UUID）
        h.postDelayed(this::relaxScan, 15000);
    }

    private boolean relaxed = false;

    private void relaxScan() {
        if (!wantOpen || gatt != null || relaxed) return;
        relaxed = true;
        try { scanner.stopScan(scanCb); } catch (Exception ignored) { }
        try {
            scanner.startScan(null, new ScanSettings.Builder()
                    .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scanCb);
            listener.onStatus(ST_CONNECTING, "正在扫描（不限服务）", "还没找到，继续找 15 秒");
        } catch (Exception ignored) { }
        h.postDelayed(() -> {
            if (wantOpen && gatt == null) {
                listener.onStatus(ST_ERROR, "没找到导盲杖", "确认杖已开机、蓝牙没被别人连着，再试一次");
            }
        }, 15000);
    }

    private final ScanCallback scanCb = new ScanCallback() {
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            BluetoothDevice d = result.getDevice();
            String name = null;
            try { name = d.getName(); } catch (SecurityException ignored) { }
            boolean hit = false;
            if (name != null) {
                String n = name.toLowerCase();
                hit = n.startsWith("zhitucane") || n.startsWith("zhitu") || n.startsWith("zt-");
            }
            // 广播里带了我们的服务 UUID 也算命中
            if (result.getScanRecord() != null && result.getScanRecord().getServiceUuids() != null) {
                for (ParcelUuid p : result.getScanRecord().getServiceUuids()) {
                    if (SVC.equals(p.getUuid())) hit = true;
                }
            }
            if (!hit) return;
            lastName = name == null ? "导盲杖" : name;
            try { scanner.stopScan(this); } catch (Exception ignored) { }
            h.removeCallbacksAndMessages(null);
            connectTo(d);
        }

        @Override
        public void onScanFailed(int errorCode) {
            listener.onStatus(ST_ERROR, "扫描失败", "错误码 " + errorCode);
        }
    };

    private void connectTo(BluetoothDevice d) {
        listener.onStatus(ST_CONNECTING, "正在配对", lastName);
        try {
            gatt = d.connectGatt(ctx, false, gattCb, BluetoothDevice.TRANSPORT_LE);
        } catch (SecurityException e) {
            listener.onStatus(ST_ERROR, "缺少蓝牙权限", "系统拒绝了连接请求");
        }
    }

    private final BluetoothGattCallback gattCb = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                retry = 0;
                try { g.requestMtu(185); } catch (Exception ignored) { }
                try { g.discoverServices(); } catch (SecurityException ignored) { }
                h.post(() -> listener.onStatus(ST_CONNECTING, "正在识别服务", lastName));
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                txChar = null;
                rxChar = null;
                if (wantOpen) scheduleReconnect("连接断开");
            }
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            BluetoothGattService s = g.getService(SVC);
            if (s == null) {
                h.post(() -> listener.onStatus(ST_ERROR, "固件不匹配",
                        "设备里没有遥测服务，请确认烧的是知途固件"));
                return;
            }
            txChar = s.getCharacteristic(TX);
            rxChar = s.getCharacteristic(RX);
            if (txChar == null) {
                h.post(() -> listener.onStatus(ST_ERROR, "固件不匹配", "找不到遥测特征值"));
                return;
            }
            try {
                g.setCharacteristicNotification(txChar, true);
                BluetoothGattDescriptor d = txChar.getDescriptor(CCCD);
                if (d != null) {
                    d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
                    g.writeDescriptor(d);
                } else {
                    onReady();
                }
            } catch (SecurityException ignored) { }
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            onReady();
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            byte[] v = c.getValue();
            if (v == null) return;
            push(new String(v, StandardCharsets.UTF_8));
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
            if (value != null) push(new String(value, StandardCharsets.UTF_8));
        }
    };

    private void onReady() {
        if (listener != null) listener.onStatus(ST_ONLINE, "已连接（蓝牙）", lastName);
        try { if (gatt != null) gatt.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH); } catch (Exception ignored) { }
    }

    private void push(String text) {
        buf.append(text);
        if (buf.length() > 8192) buf.setLength(0);
        int nl;
        while ((nl = buf.indexOf("\n")) >= 0) {
            String line = buf.substring(0, nl).trim();
            buf.delete(0, nl + 1);
            if (line.isEmpty()) continue;
            Frame f = FrameParser.parse(line);
            if (f != null && listener != null) {
                final Frame ff = f;
                h.post(() -> listener.onFrame(ff));
            }
        }
    }

    private void scheduleReconnect(String why) {
        try { if (gatt != null) gatt.close(); } catch (Exception ignored) { }
        gatt = null;
        retry++;
        if (retry > 3) {
            listener.onStatus(ST_ERROR, "连接已断开", why + "，请重新连接");
            return;
        }
        listener.onStatus(ST_CONNECTING, "正在重连（第 " + retry + " 次）", why);
        h.postDelayed(() -> {
            if (wantOpen && adapter != null && adapter.isEnabled()) startScan();
        }, 2500);
    }

    @Override
    public void stop() {
        wantOpen = false;
        h.removeCallbacksAndMessages(null);
        try { if (scanner != null) scanner.stopScan(scanCb); } catch (Exception ignored) { }
        try { if (gatt != null) gatt.disconnect(); } catch (Exception ignored) { }
        try { if (gatt != null) gatt.close(); } catch (Exception ignored) { }
        gatt = null;
        txChar = null;
        rxChar = null;
    }

    @Override
    public void send(String cmd) {
        if (gatt == null || rxChar == null) return;
        try {
            rxChar.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE);
            rxChar.setValue((cmd + "\n").getBytes(StandardCharsets.UTF_8));
            gatt.writeCharacteristic(rxChar);
        } catch (SecurityException ignored) { }
    }

    @Override
    public String label() {
        return "蓝牙";
    }

    public static UUID serviceUuid() {
        return SVC;
    }
}

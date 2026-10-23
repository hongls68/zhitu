/* ============================================================
   知途 AI 引路杖 — ESP32 无线桥（WiFi + 蓝牙双通道）
   ------------------------------------------------------------
   一个固件同时开三种通道，手机用哪种都能连：

     1. BLE 蓝牙      Nordic UART Service，名字 ZhituCane-01
                      → 手机 APP 用蓝牙直连，延迟最低、最省电
     2. WiFi 热点     SSID: ZhituCane-01  密码: zhitu2026
                      → 手机连热点后访问 ws://192.168.4.1:81/
     3. WiFi 上网     连家里路由器，把数据推到服务器（可选）
                      → 家属远程看，手机不在身边也能收到

   接线（与 Uno 共地！）：
     Uno D1(TX) ──→ ESP32 GPIO13(RX2)
     Uno GND    ──→ ESP32 GND
     Uno 5V     ──→ ESP32 5V（ESP32-CAM 走 5V 脚，板载 LDO 转 3.3V）

   依赖库：
     - arduinoWebSockets（库管理器搜 "WebSockets" by Markus Sattler）
     - BLE 用 ESP32 core 自带的 BLEDevice，不用装

   注意：WiFi 和 BLE 共用同一个射频，同时开会有轻微互相干扰，
   10Hz 的小帧完全够用；要极限省电就只开其中一种。
   ============================================================ */

#include <WiFi.h>
#include <WebSocketsServer.h>
#include <WebSocketsClient.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

/* ---------------- 可改配置 ---------------- */
#define DEVICE_NAME   "ZhituCane-01"
#define AP_PASS       "zhitu2026"

#define ENABLE_BLE    0          // 先关，省内存；要手机随身再开
#define ENABLE_AP     1          // 热点通道
#define ENABLE_STA    0          // 连路由器上报服务器，改成 1 并填下面两行

const char* STA_SSID = "your-wifi";
const char* STA_PASS = "your-password";

/* 服务器中转：填你的域名和端口，路径要与服务器端一致 */
const char* RELAY_HOST = "your-server.com";
const uint16_t RELAY_PORT = 443;
const char* RELAY_PATH = "/ws";
const bool RELAY_TLS = true;
const char* RELAY_TOKEN = "change-me";   // 服务器要校验的令牌

/* ---------------- 引脚 ---------------- */
const uint8_t PIN_UNO_RX = 13;   // 接 Uno 的 TX
const uint8_t PIN_UNO_TX = 14;   // 接 Uno 的 RX（下行指令）
const uint32_t UNO_BAUD  = 9600;   // 配合 Uno 的软串口，115200 软串口不稳

/* ---------------- BLE UUID（Nordic UART） ---------------- */
#define SVC_UUID  "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID   "6e400002-b5a3-f393-e0a9-e50e24dcca9e"   // 手机 → 设备
#define TX_UUID   "6e400003-b5a3-f393-e0a9-e50e24dcca9e"   // 设备 → 手机

WebSocketsServer ws(81);
WebSocketsClient relay;
HardwareSerial UnoSerial(2);

#if ENABLE_BLE
BLEServer* bleServer = nullptr;
BLECharacteristic* txChar = nullptr;
bool bleConnected = false;
#endif

String lineBuf;
uint32_t txFrames = 0, lastFrameAt = 0;

/* ============================================================
   蓝牙
   ============================================================ */
#if ENABLE_BLE
class BleServerCb : public BLEServerCallbacks {
  void onConnect(BLEServer*) {
    bleConnected = true;
    Serial.println(F("[BLE] 已连接"));
  }
  void onDisconnect(BLEServer* s) {
    bleConnected = false;
    Serial.println(F("[BLE] 断开，重新广播"));
    // 断开后必须重新 advertise，否则手机搜不到
    delay(200);
    s->startAdvertising();
  }
};

class BleRxCb : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) {
    String v = c->getValue();
    if (v.length() == 0) return;
    // 手机下发的指令原样转给 Uno
    UnoSerial.print(v);
    if (!v.endsWith("\n")) UnoSerial.print('\n');
    Serial.print(F("[BLE<-] ")); Serial.println(v);
  }
};

void initBle() {
  BLEDevice::init(DEVICE_NAME);
  BLEDevice::setMTU(185);          // 一帧约 90 字节，默认 23 会被截断

  bleServer = BLEDevice::createServer();
  bleServer->setCallbacks(new BleServerCb());

  BLEService* svc = bleServer->createService(SVC_UUID);

  txChar = svc->createCharacteristic(
      TX_UUID,
      BLECharacteristic::PROPERTY_NOTIFY);
  txChar->addDescriptor(new BLE2902());   // CCCD，手机靠它开关通知

  BLECharacteristic* rxChar = svc->createCharacteristic(
      RX_UUID,
      BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rxChar->setCallbacks(new BleRxCb());

  svc->start();

  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SVC_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  BLEDevice::startAdvertising();

  Serial.print(F("[BLE] 广播中，名字 ")); Serial.println(DEVICE_NAME);
}
#endif

/* ============================================================
   WiFi
   ============================================================ */
void initWifi() {
#if ENABLE_AP && ENABLE_STA
  WiFi.mode(WIFI_AP_STA);
#elif ENABLE_AP
  WiFi.mode(WIFI_AP);
#elif ENABLE_STA
  WiFi.mode(WIFI_STA);
#endif

#if ENABLE_AP
  WiFi.softAP(DEVICE_NAME, AP_PASS);
  Serial.print(F("[AP] 热点已开，网关 "));
  Serial.println(WiFi.softAPIP());
#endif

#if ENABLE_STA
  WiFi.begin(STA_SSID, STA_PASS);
  Serial.print(F("[STA] 连接路由"));
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
    delay(300);
    Serial.print('.');
  }
  Serial.println();
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print(F("[STA] 已连，IP ")); Serial.println(WiFi.localIP());
  } else {
    Serial.println(F("[STA] 没连上，只保留热点"));
  }
#endif
}

/* ============================================================
   广播：把一行数据同时送到所有已连接的通道
   ============================================================ */
void broadcast(String line) {
  if (line.length() < 5 || line.indexOf('=') < 0) return;

  // 1. WiFi 热点 / 局域网
  ws.broadcastTXT(line);

  // 2. 蓝牙通知
#if ENABLE_BLE
  if (bleConnected && txChar) {
    txChar->setValue((uint8_t*)line.c_str(), line.length());
    txChar->notify();
  }
#endif

  // 3. 服务器中转
  if (relay.isConnected()) {
    relay.sendTXT(line);
  }

  txFrames++;
  lastFrameAt = millis();
}

/* ============================================================
   从 Uno 收数据
   ============================================================ */
void pollUno() {
  while (UnoSerial.available()) {
    char c = (char)UnoSerial.read();
    if (c == '\n' || c == '\r') {
      if (lineBuf.length() > 4) broadcast(lineBuf);
      lineBuf = "";
    } else if (lineBuf.length() < 220) {
      lineBuf += c;
    } else {
      lineBuf = "";   // 太长说明串口跑飞了，丢掉重来
    }
  }
}

/* ============================================================
   WebSocket 回调
   ============================================================ */
void onWsEvent(uint8_t num, WStype_t type, uint8_t* payload, size_t len) {
  switch (type) {
    case WStype_CONNECTED: {
      IPAddress ip = ws.remoteIP(num);
      Serial.printf("[WS] #%u 来自 %s\n", num, ip.toString().c_str());
      ws.sendTXT(num, "{\"sys\":\"zt-cane\",\"fw\":\"2.0\",\"name\":\"" DEVICE_NAME "\"}");
      break;
    }
    case WStype_DISCONNECTED:
      Serial.printf("[WS] #%u 断开\n", num);
      break;
    case WStype_TEXT: {
      String cmd((char*)payload);
      cmd.trim();
      if (cmd.length() == 0) break;
      UnoSerial.print(cmd);
      UnoSerial.print('\n');
      Serial.print(F("[WS<-] ")); Serial.println(cmd);
      break;
    }
    default:
      break;
  }
}

void onRelayEvent(WStype_t type, uint8_t* payload, size_t len) {
  switch (type) {
    case WStype_CONNECTED:
      Serial.println(F("[RELAY] 已连上服务器"));
      relay.sendTXT("{\"hello\":\"" DEVICE_NAME "\"}");
      break;
    case WStype_DISCONNECTED:
      Serial.println(F("[RELAY] 断开"));
      break;
    default:
      break;
  }
}

/* ============================================================
   初始化 / 主循环
   ============================================================ */
void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println(F("\n=== 知途无线桥 v2 (WiFi + BLE) ==="));

  UnoSerial.begin(UNO_BAUD, SERIAL_8N1, PIN_UNO_RX, PIN_UNO_TX);

#if ENABLE_BLE
  initBle();
#endif
  initWifi();

  ws.begin();
  ws.onEvent(onWsEvent);
  Serial.println(F("[WS] 端口 81 就绪"));

#if ENABLE_STA
  if (RELAY_TLS) {
    relay.beginSSL(RELAY_HOST, RELAY_PORT, RELAY_PATH);
  } else {
    relay.begin(RELAY_HOST, RELAY_PORT, RELAY_PATH);
  }
  relay.setReconnectInterval(5000);
  relay.onEvent(onRelayEvent);
  Serial.println(F("[RELAY] 已配置"));
#endif
}

void loop() {
  ws.loop();

#if ENABLE_STA
  relay.loop();
  // 路由掉线自动重连，别让桥变成哑巴
  static uint32_t lastWifiCheck = 0;
  if (millis() - lastWifiCheck > 10000) {
    lastWifiCheck = millis();
    if (WiFi.status() != WL_CONNECTED) {
      WiFi.reconnect();
    }
  }
#endif

  pollUno();
}

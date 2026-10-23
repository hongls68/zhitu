/* ============================================================
   知途 AI 引路杖 — BLE 透传桥（手机随身方案）
   ------------------------------------------------------------
   实现 Nordic UART Service，与网页端 assets/js/ble.js 的 UUID 完全一致：

     Service   6e400001-b5a3-f393-e0a9-e50e24dcca9e
     TX (通知) 6e400003-...   设备 → 手机
     RX (写入) 6e400002-...   手机 → 设备

   硬件选择二选一：
     A. ESP32-C3 / ESP32-S3 裸片（¥12~18）—— 推荐，只做桥，不跑视觉
     B. 复用 ESP32-CAM —— 必须先关掉 WiFi 与摄像头，否则内存不够

   接线同上：Uno D1(TX) → 本板 GPIO13，共地，5V 供电。
   ============================================================ */

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define SERVICE_UUID "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define TX_UUID      "6e400003-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID      "6e400002-b5a3-f393-e0a9-e50e24dcca9e"

const char* DEVICE_NAME = "ZhituCane-01";
const uint8_t  PIN_UNO_RX = 13;
const uint8_t  PIN_UNO_TX = 14;

HardwareSerial UnoSerial(2);

BLEServer*         pServer  = nullptr;
BLECharacteristic* pTxChar  = nullptr;
BLECharacteristic* pRxChar  = nullptr;
bool deviceConnected = false;

/* ---------------- 连接回调 ---------------- */
class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer* s) override {
    deviceConnected = true;
    Serial.println(F("BLE client connected"));
  }
  void onDisconnect(BLEServer* s) override {
    deviceConnected = false;
    Serial.println(F("BLE client disconnected"));
    // 断开后重新广播，否则手机搜不到
    s->startAdvertising();
  }
};

/* ---------------- 下行写入回调 ---------------- */
class RxCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    std::string v = c->getValue();
    if (v.empty()) return;
    UnoSerial.write((const uint8_t*)v.data(), v.length());
    UnoSerial.write('\n');
  }
};

void setup() {
  Serial.begin(115200);
  UnoSerial.begin(115200, SERIAL_8N1, PIN_UNO_RX, PIN_UNO_TX);

  BLEDevice::init(DEVICE_NAME);
  // 拉大 MTU，一帧 80 字节不用分包
  BLEDevice::setMTU(185);

  pServer = BLEDevice::createServer();
  pServer->setCallbacks(new ServerCB());

  BLEService* svc = pServer->createService(SERVICE_UUID);

  pTxChar = svc->createCharacteristic(
    TX_UUID,
    BLECharacteristic::PROPERTY_NOTIFY
  );
  pTxChar->addDescriptor(new BLE2902());

  pRxChar = svc->createCharacteristic(
    RX_UUID,
    BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR
  );
  pRxChar->setCallbacks(new RxCB());

  svc->start();

  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  adv->setMinPreferred(0x06);
  adv->start();

  Serial.println(F("BLE advertising as ZhituCane-01"));
}

void loop() {
  /* Uno → 手机：按行转发 */
  while (UnoSerial.available()) {
    String line = UnoSerial.readStringUntil('\n');
    line.trim();
    if (line.length() < 6 || line.indexOf('=') < 0) continue;
    if (!deviceConnected) continue;

    pTxChar->setValue((uint8_t*)line.c_str(), line.length());
    pTxChar->notify();
    delay(4);   // 别把 BLE 协议栈挤爆
  }
  delay(2);
}

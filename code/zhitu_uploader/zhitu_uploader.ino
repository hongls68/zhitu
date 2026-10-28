/*
 * 知途 · 拐杖数据上传（ESP32-CAM）
 *
 * 读 Uno 的串口帧，每 500ms POST 到服务器，服务器转发给网页。
 * 这是「产品和 VPS 服务器同步演示」那条链路。
 *
 * 接线：
 *   Uno D11 (TX) ──分压(330+330 串 + 1k)──→ ESP32 GPIO13 (RX)
 *   ESP32 GPIO14 (TX) ──────────────────→ Uno A3 (RX)
 *   GND 共地
 *
 * 烧录：板上的 0 接 GND 进烧录模式，烧完拔掉按 RST
 *
 * 注意：这块板不用 SD 卡（GPIO13/14 跟 SD 共用）
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>

// ==================== 要改这三行 ====================
const char* WIFI_SSID  = "YOUR_WIFI_SSID";
const char* WIFI_PASS  = "YOUR_WIFI_PASS";
const char* SERVER_URL = "https://affects-found-developing-blacks.trycloudflare.com/telemetry";
// ==================================================

#define PIN_UNO_RX   13      // 接 Uno 的 D11（经分压）
#define PIN_UNO_TX   14      // 接 Uno 的 A3
#define UNO_BAUD     9600
#define UPLOAD_MS    500     // 上传间隔
#define LED_PIN      33      // 板载红灯，低电平亮

HardwareSerial UnoSerial(2);   // 用 UART2，映射到 13/14
String buf = "";
unsigned long okCount = 0, failCount = 0;

void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH);   // 灭

  UnoSerial.begin(UNO_BAUD, SERIAL_8N1, PIN_UNO_RX, PIN_UNO_TX);
  Serial.println("\n=== 知途上传器启动 ===");
  Serial.printf("读 Uno：GPIO%d，%d bps\n", PIN_UNO_RX, UNO_BAUD);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.printf("连 WiFi %s", WIFI_SSID);

  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) {
    delay(400);
    Serial.print(".");
  }

  if (WiFi.status() == WL_CONNECTED) {
    digitalWrite(LED_PIN, LOW);   // 常亮 = 已连上
    Serial.printf("\nWiFi 已连：%s\n", WiFi.localIP().toString().c_str());
    Serial.printf("上传到：%s\n", SERVER_URL);
  } else {
    Serial.println("\nWiFi 连不上，检查名称和密码");
  }
}

void loop() {
  // 逐字符读 Uno，按行切
  while (UnoSerial.available()) {
    char c = (char)UnoSerial.read();
    if (c == '\n') {
      if (buf.length() > 12 && buf.indexOf("F=") >= 0) {
        upload(buf);
      }
      buf = "";
    } else if (c != '\r' && buf.length() < 200) {
      buf += c;
    }
  }

  // WiFi 断了自动重连
  if (WiFi.status() != WL_CONNECTED) {
    static unsigned long lastTry = 0;
    if (millis() - lastTry > 5000) {
      lastTry = millis();
      digitalWrite(LED_PIN, HIGH);
      WiFi.reconnect();
    }
  }
}

void upload(const String& frame) {
  static unsigned long last = 0;
  if (millis() - last < UPLOAD_MS) return;
  last = millis();

  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  http.setTimeout(8000);

  // https 要用 WiFiClientSecure，Cloudflare 的证书链 ESP32 验不了，跳过校验
  WiFiClientSecure secure;
  bool ok = false;
  if (SERVER_URL[4] == 's') {
    secure.setInsecure();
    ok = http.begin(secure, SERVER_URL);
  } else {
    ok = http.begin(SERVER_URL);
  }
  if (!ok) return;

  http.addHeader("Content-Type", "text/plain");
  int code = http.POST(frame);
  http.end();

  if (code == 200) {
    okCount++;
    if (okCount % 20 == 0) {
      Serial.printf("[%lu] 上传正常 %s\n", okCount, frame.substring(0, 40).c_str());
    }
  } else {
    failCount++;
    if (failCount % 10 == 0) {
      Serial.printf("上传失败 %d 次，最后状态码 %d\n", failCount, code);
    }
  }
}

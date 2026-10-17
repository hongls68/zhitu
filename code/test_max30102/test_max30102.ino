/*
 * MAX30102 心率血氧测试（软件I2C版）
 * 
 * 接线:
 *   VIN → 5V
 *   GND → GND
 *   SDA → A1（软件I2C，不是A4！）
 *   SCL → A2（软件I2C，不是A5！）
 * 
 * 需要安装库: SoftwareWire
 * Arduino IDE → 工具 → 管理库 → 搜索 "SoftwareWire" → 安装
 */

#include <SoftwareWire.h>

// 软件I2C引脚
#define MAX_SDA A1
#define MAX_SCL A2

SoftwareWire myWire(MAX_SDA, MAX_SCL);

// MAX30102 I2C 地址
#define MAX30102_ADDR 0x57

// 寄存器地址
#define REG_INTR_STATUS_1  0x00
#define REG_FIFO_DATA      0x07
#define REG_FIFO_WRITE_PTR 0x04
#define REG_FIFO_READ_PTR  0x06
#define REG_MODE_CONFIG    0x09
#define REG_LED1_PA        0x0C
#define REG_LED2_PA        0x0D
#define REG_CONFIG         0x09

void setup() {
  Serial.begin(115200);
  delay(1000);
  
  Serial.println("=== MAX30102 软件I2C测试 ===");
  Serial.println("SDA = A1, SCL = A2");
  Serial.println("把手指放在传感器上");
  Serial.println("==========================\n");
  
  // 初始化MAX30102
  if (!initMAX30102()) {
    Serial.println("MAX30102 初始化失败！检查接线！");
    while (1);
  }
  
  Serial.println("MAX30102 初始化成功！");
}

void loop() {
  uint32_t redValue = 0;
  uint32_t irValue = 0;

  // 一次读完 FIFO 里所有样本，否则 50Hz 下 1 秒就溢出（深度只有 32）
  uint8_t wr = maxRead(REG_FIFO_WRITE_PTR);
  uint8_t rd = maxRead(REG_FIFO_READ_PTR);
  int n = (wr - rd + 32) % 32;

  for (int i = 0; i < n; i++) {
    if (!readFIFO(&redValue, &irValue)) break;
  }

  if (n > 0) {
    Serial.print("红: ");
    Serial.print(redValue);
    Serial.print("  红外: ");
    Serial.print(irValue);
    Serial.print("  (本次 ");
    Serial.print(n);
    Serial.println(" 个样本)");
  }

  delay(100);
}

// 写一个字节到MAX30102
void maxWrite(uint8_t reg, uint8_t value) {
  myWire.beginTransmission(MAX30102_ADDR);
  myWire.write(reg);
  myWire.write(value);
  myWire.endTransmission();
}

// 从MAX30102读取数据
uint8_t maxRead(uint8_t reg) {
  myWire.beginTransmission(MAX30102_ADDR);
  myWire.write(reg);
  myWire.endTransmission(false);
  myWire.requestFrom(MAX30102_ADDR, 1);
  return myWire.read();
}

// 初始化MAX30102
bool initMAX30102() {
  myWire.begin();
  delay(100);
  
  // 读取 Part ID 检查芯片是否存在
  myWire.beginTransmission(MAX30102_ADDR);
  myWire.write(0xFF);  // Part ID register
  myWire.endTransmission(false);
  myWire.requestFrom(MAX30102_ADDR, 1);
  
  if (myWire.available()) {
    uint8_t partID = myWire.read();
    Serial.print("Part ID: 0x");
    Serial.println(partID, HEX);
    
    if (partID == 0x15) {
      Serial.println("确认为 MAX30102");
      
      // 配置
      maxWrite(0x09, 0x40);  // Reset
      delay(100);
      maxWrite(0x04, 0x00);  // FIFO_WR_PTR 清零
      maxWrite(0x05, 0x00);  // OVF_COUNTER 清零
      maxWrite(0x06, 0x00);  // FIFO_RD_PTR 清零
      maxWrite(0x08, 0x5F);  // 平均4 + rollover + almost full 15
      maxWrite(0x09, 0x03);  // SpO2 模式（红+红外，每样本 6 字节）
      maxWrite(0x0A, 0x27);  // 4096nA / 50Hz / 411us
      maxWrite(0x0C, 0x3F);  // LED1 电流 12.6mA
      maxWrite(0x0D, 0x3F);  // LED2 电流 12.6mA
      
      return true;
    }
  }
  return false;
}

// 读取FIFO数据
bool readFIFO(uint32_t *red, uint32_t *ir) {
  myWire.beginTransmission(MAX30102_ADDR);
  myWire.write(REG_FIFO_DATA);
  myWire.endTransmission(false);
  myWire.requestFrom(MAX30102_ADDR, 6);
  
  if (myWire.available() >= 6) {
    uint8_t buffer[6];
    for (int i = 0; i < 6; i++) {
      buffer[i] = myWire.read();
    }
    
    *red = ((uint32_t)(buffer[0] & 0x03) << 16) | ((uint32_t)buffer[1] << 8) | buffer[2];
    *ir = ((uint32_t)(buffer[3] & 0x03) << 16) | ((uint32_t)buffer[4] << 8) | buffer[5];
    
    return true;
  }
  return false;
}

#!/usr/bin/env bash
# 知途 · 现场烧录脚本（Git Bash）
#
# 用法：
#   bash tools/flash.sh check                 体检：工具链 / 配置 / 在线端口
#   bash tools/flash.sh health COM5          全模块体检（诊断用，每 4 秒重测一轮）
#   bash tools/flash.sh accept COM5          三路超声安装前验收（累计 PASS 判定）
#   bash tools/flash.sh sonar COM5           三路超声单测，验接线
#   bash tools/flash.sh uno COM5             烧 Uno 主固件 guide_cane_v9
#   bash tools/flash.sh cam COM4             烧 ESP32-CAM 摄像头识别 cam_uploader
#   bash tools/flash.sh upload COM4          烧 ESP32-CAM 数据上传 zhitu_uploader
#   bash tools/flash.sh s3 COM4              烧 ESP32-S3 主程序 guide_cane_s3
#   bash tools/flash.sh i2c COM5             I2C 扫描（排查 MPU6050）
#
# 烧录顺序建议：health/sonar -> uno -> cam。一块板一个固件，cam 和 upload 二选一。
# 注意：必须先开电池再上电/烧录。只靠 USB 供电带不动全部模块，
#       主固件会卡在 mpuInit()（只打印启动横幅就没有后续输出）。

set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLI="/d/APP/Arduino IDE/resources/app/lib/backend/resources/arduino-cli.exe"

G='\033[0;32m'; Y='\033[0;33m'; R='\033[0;31m'; N='\033[0m'
ok()   { echo -e "${G}[OK]${N}   $*"; }
warn() { echo -e "${Y}[WARN]${N} $*"; }
err()  { echo -e "${R}[ERR]${N}  $*"; }

# ---------- 体检 ----------
do_check() {
  echo "=================================================="
  echo " 知途 现场烧录体检"
  echo "=================================================="

  if [ -x "$CLI" ]; then ok "arduino-cli: $("$CLI" version | head -1)"; else err "找不到 $CLI"; return 1; fi
  "$CLI" core list | sed 's/^/       /'

  echo
  echo "-- 在线端口 --"
  "$CLI" board list | sed 's/^/       /'
  echo "       提示：只列主板自带 COM1/COM2 就是板子没插或没装驱动。"

  echo
  echo "-- 配置检查 --"
  CFG="$ROOT/code/config.h"
  if grep -q '<你的隧道域名>' "$CFG"; then
    warn "ZT_TELEMETRY_URL 还是占位符，烧 upload 固件会传不出去。"
    echo "       局域网调试改成：http://10.1.88.112:8001/telemetry"
  else ok "上报地址已填写"; fi
  echo -n "       WiFi: "; grep '^#define ZT_WIFI_SSID' "$CFG" | sed 's/.*SSID //'
  echo -n "       视觉: "; grep '^#define ZT_VISION_URL' "$CFG" | sed 's/.*URL //'
  echo -n "       遥测: "; grep '^#define ZT_TELEMETRY_URL' "$CFG" | sed 's/.*URL //'

  echo
  echo "-- 引脚真值（guide_cane_v9.ino 的 #define）--"
  grep -E '^#define (TRIG_|ECHO_|HAS_RIGHT|MOTOR_|BUZZER_PIN|PIN_R|PIN_G|PIN_B)' \
    "$ROOT/code/guide_cane_v9/guide_cane_v9.ino" | sed 's/^/       /'
  echo "=================================================="
}

[ "${1:-}" = "check" ] && { do_check; exit $?; }
if [ $# -lt 2 ]; then
  echo "用法: bash tools/flash.sh <health|accept|sonar|uno|cam|upload|s3|i2c|hr|check> <COM端口>"
  echo "先跑 bash tools/flash.sh check 看在线端口"
  exit 1
fi

TARGET="$1"; PORT="$2"
case "$TARGET" in
  health) SKETCH="$ROOT/code/test_health";          FQBN="arduino:avr:uno";          BAUD=115200; DESC="全模块体检（诊断用）" ;;
  accept) SKETCH="$ROOT/code/test_sonar_accept";    FQBN="arduino:avr:uno";          BAUD=115200; DESC="三路超声安装前验收" ;;
  sonar)  SKETCH="$ROOT/code/test_ultrasonic_all";  FQBN="arduino:avr:uno";          BAUD=115200; DESC="三路超声单测" ;;
  uno)    SKETCH="$ROOT/code/guide_cane_v9";         FQBN="arduino:avr:uno";          BAUD=115200; DESC="Uno 主固件 v9" ;;
  i2c)    SKETCH="$ROOT/code/i2c_scan";              FQBN="arduino:avr:uno";          BAUD=115200; DESC="I2C 扫描" ;;
  hr)     SKETCH="$ROOT/code/test_hr";               FQBN="arduino:avr:uno";          BAUD=115200; DESC="MAX30102 心率测试（临时）" ;;
  cam)    SKETCH="$ROOT/code/cam_uploader";          FQBN="esp32:esp32:esp32cam";     BAUD=115200; DESC="ESP32-CAM 摄像头识别" ;;
  upload) SKETCH="$ROOT/code/zhitu_uploader";        FQBN="esp32:esp32:esp32cam";     BAUD=115200; DESC="ESP32-CAM 数据上传" ;;
  s3)     SKETCH="$ROOT/code/guide_cane_s3";         FQBN="esp32:esp32:esp32s3";      BAUD=115200; DESC="ESP32-S3 主程序" ;;
  *) err "未知目标: $TARGET"; exit 1 ;;
esac

echo
echo "目标: $DESC"
echo "固件: $(basename "$SKETCH")"
echo "板型: $FQBN"
echo "端口: $PORT"
echo

# ---------- 前置检查 ----------
[ -d "$SKETCH" ] || { err "找不到固件目录 $SKETCH"; exit 1; }
if ! "$CLI" board list 2>/dev/null | grep -q "^$PORT "; then
  warn "$PORT 不在在线端口列表里 —— 检查 USB 线、驱动、或换端口重跑"
  echo "当前在线："; "$CLI" board list | sed 's/^/       /'
  echo "仍要继续请手动确认，或按 Ctrl+C 退出。"
fi

# ESP32-CAM 专用提示
if [ "$FQBN" = "esp32:esp32:esp32cam" ]; then
  echo "--------------------------------------------------"
  echo " ESP32-CAM 烧录前必做（板子没有自带 USB）："
  echo "   1. USB-TTL: 5V->5V, GND->GND, TX->U0R, RX->U0T（交叉）"
  echo "   2. GPIO0 接 GND 进下载模式"
  echo "   3. 点上传时出现 Connecting... 再按一下 RST"
  echo "   4. 烧完拔掉 GPIO0 的 GND，再按 RST 才会运行"
  echo "--------------------------------------------------"
fi

# telemetry 占位符拦截
if [ "$TARGET" = "upload" ] && grep -q '<你的隧道域名>' "$ROOT/code/config.h"; then
  err "ZT_TELEMETRY_URL 仍是占位符，烧了也传不出去。"
  echo "   改 code/config.h 后运行 python tools/sync_config.py 再重跑"
  exit 1
fi

# ---------- 编译 ----------
echo "[1/2] 编译..."
if ! "$CLI" compile --fqbn "$FQBN" "$SKETCH"; then
  err "编译失败，未烧录"; exit 1
fi
ok "编译通过"

# ---------- 烧录 ----------
echo "[2/2] 烧录到 $PORT ..."
if "$CLI" upload -p "$PORT" --fqbn "$FQBN" "$SKETCH"; then
  ok "烧录完成"
  echo
  echo "下一步：打开串口监视器 $BAUD 波特率"
  echo "  \"$CLI\" monitor -p $PORT -c baudrate=$BAUD"
  case "$TARGET" in
    health) echo "  看每轮 5 项结果；诊断完记得烧回 bash tools/flash.sh uno COM5" ;;
    accept) echo "  依次遮挡三颗探头各 3 秒，看到「三路全部通过」再装机；验完烧回 uno" ;;
    sonar)  echo "  验三路：手放每个探头前 20cm，看对应行有没有 cm 读数" ;;
    uno)    echo "  验主固件：看 MPU6050/MAX30102 是否 OK，F= L= RT= 是否随手动" ;;
    cam)    echo "  验摄像头：看 WiFi 是否连上、/see 是否收到识别结果" ;;
  esac
else
  err "烧录失败。常见原因：端口被串口监视器占用 / GPIO0 没接地 / USB 线只供电不传数据"
  exit 1
fi

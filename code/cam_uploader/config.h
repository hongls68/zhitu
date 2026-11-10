/* 自动生成，请勿直接编辑。
   改 code/config.h 后运行 python tools/sync_config.py 重新生成。 */
/* ============================================================
   知途 · 全局配置（唯一真源）
   ------------------------------------------------------------
   ★ 只改这个文件，然后运行一次：
         python tools/sync_config.py
     脚本会把内容分发到各固件目录的 config.h，Arduino IDE 才能认。

   本仓库是私有仓库，WiFi 密码按项目约定直接写在这里。
   ------------------------------------------------------------
   【演示前必改】Cloudflare Tunnel 每次重启都会换域名！
   拿到新的 https://xxxx.trycloudflare.com 后，把下面的
   ZT_TELEMETRY_URL 换成新地址，重新运行同步脚本并烧录 ESP32。
   校园网内演示可以直接用局域网地址，不用隧道：
         #define ZT_TELEMETRY_URL "http://192.168.1.100:8001/telemetry"
   ============================================================ */
#ifndef ZHITU_CONFIG_H
#define ZHITU_CONFIG_H

/* ---------- WiFi（与服务器同网，仅 2.4GHz）----------
   2026-11-10 改用现场 WiFi，让 ESP32 与 192.168.1.100 服务器互通。
   原来的手机热点 YOUR_WIFI_SSID 是独立 NAT 网段，访问不到服务器。 */
#define ZT_WIFI_SSID "YOUR_WIFI_SSID"
#define ZT_WIFI_PASS "YOUR_WIFI_PASS"

/* ---------- 拐杖遥测上报（zhitu_uploader 用）----------
   末尾是 /telemetry，不要改成 /see。
   校园网内调试用局域网地址；若 ESP32 连的是手机热点（YOUR_WIFI_SSID），
   热点是独立 NAT 网段，通常访问不到 192.168.1.100，此时改回隧道地址：
       #define ZT_TELEMETRY_URL "https://xxxx.trycloudflare.com/telemetry"
   或把 ESP32 接到与服务器同网的 WiFi。 */
#define ZT_TELEMETRY_URL "http://192.168.1.100:8001/telemetry"

/* ---------- 摄像头识别上传（cam_uploader 用）----------
   末尾是 /see，返回单字符识别结果给 Uno。 */
#define ZT_VISION_URL "http://192.168.1.100:8001/see"

#endif /* ZHITU_CONFIG_H */

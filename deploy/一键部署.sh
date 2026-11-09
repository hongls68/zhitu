#!/usr/bin/env bash
#
# 知途 AI 引路杖 —— 一键部署到自己的 Linux 服务器
#
# 用法（在服务器上，root 身份）：
#   sudo bash 一键部署.sh 你的域名 你的邮箱
# 例：
#   sudo bash 一键部署.sh zhitu.example.com me@example.com
#
# 前提：
#   1. 域名已经解析到这台服务器的公网 IP（A 记录）
#   2. 80 和 443 端口在安全组里放行
#   3. 从仓库跑：脚本会自动读同级的 ../web/；也可把 zhitu-site.zip 放同目录
#
set -euo pipefail

DOMAIN="${1:-}"
EMAIL="${2:-}"
SITE_DIR="/var/www/zhitu"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -z "$DOMAIN" ]; then
  echo "用法: sudo bash 一键部署.sh 你的域名 你的邮箱"
  echo "例:   sudo bash 一键部署.sh zhitu.example.com me@example.com"
  exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
  echo "请用 root 运行：sudo bash $0 $DOMAIN ${EMAIL:-你的邮箱}"
  exit 1
fi

# ---------- 1. 判断发行版 ----------
if command -v apt-get >/dev/null 2>&1; then
  PKG=apt
  WEB_USER=www-data
elif command -v dnf >/dev/null 2>&1; then
  PKG=dnf
  WEB_USER=nginx
elif command -v yum >/dev/null 2>&1; then
  PKG=yum
  WEB_USER=nginx
else
  echo "没识别出包管理器（apt / dnf / yum），请手动部署，见 部署到自己的服务器.md"
  exit 1
fi

echo "==> 1/6 安装 nginx / unzip / certbot（$PKG）"
if [ "$PKG" = "apt" ]; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq nginx unzip certbot python3-certbot-nginx
else
  $PKG install -y nginx unzip certbot python3-certbot-nginx || $PKG install -y nginx unzip certbot
fi

echo "==> 2/6 放置站点文件到 $SITE_DIR"
mkdir -p "$SITE_DIR"
# 优先读仓库里的 web/（zip 是打包产物，已加入 .gitignore，不作为唯一来源）
if [ -f "$SCRIPT_DIR/../web/index.html" ]; then
  cp -r "$SCRIPT_DIR/../web/." "$SITE_DIR/"
elif [ -f "$SCRIPT_DIR/zhitu-site.zip" ]; then
  TMP=$(mktemp -d)
  unzip -q "$SCRIPT_DIR/zhitu-site.zip" -d "$TMP"
  # zip 里多一层 zhitu-site/
  if [ -d "$TMP/zhitu-site" ]; then
    cp -r "$TMP/zhitu-site/." "$SITE_DIR/"
  else
    cp -r "$TMP/." "$SITE_DIR/"
  fi
  rm -rf "$TMP"
elif [ -f "$SCRIPT_DIR/index.html" ]; then
  cp -r "$SCRIPT_DIR/." "$SITE_DIR/"
elif [ -f "$SCRIPT_DIR/../index.html" ]; then
  # 本脚本在解压后的 deploy/ 里，站点在上一层
  cp -r "$SCRIPT_DIR/../." "$SITE_DIR/"
else
  echo "!! 没找到 ../web/index.html，也没找到 zhitu-site.zip 或 index.html"
  echo "   请把整个仓库（含 web/ 目录）和本脚本一起上传，或手动上传站点文件到 $SITE_DIR"
  exit 1
fi

# 完整性检查：三端页面必须都在
for f in index.html user.html dev.html guardian.html connect.html; do
  if [ ! -f "$SITE_DIR/$f" ]; then
    echo "!! 缺少 $SITE_DIR/$f ，站点不完整，已停止"
    exit 1
  fi
done

echo "==> 3/6 设置权限"
chown -R "$WEB_USER:$WEB_USER" "$SITE_DIR"
find "$SITE_DIR" -type d -exec chmod 755 {} \;
find "$SITE_DIR" -type f -exec chmod 644 {} \;

echo "==> 4/6 写入 nginx 配置"
if [ "$PKG" = "apt" ]; then
  CONF=/etc/nginx/conf.d/zhitu.conf
  # Ubuntu/Debian 的默认站点会抢 80 端口
  rm -f /etc/nginx/sites-enabled/default
else
  CONF=/etc/nginx/conf.d/zhitu.conf
fi

cat > "$CONF" <<NGINX
server {
    listen 80;
    listen [::]:80;
    server_name $DOMAIN;

    root $SITE_DIR;
    index index.html;
    charset utf-8;

    location ~ \.well-known/acme-challenge/ {
        root $SITE_DIR;
    }

    location ~* \.html$ {
        add_header Cache-Control "no-cache";
        try_files \$uri =404;
    }

    location ~* \.(css|js|svg|png|jpg|jpeg|webp|ico|woff2)$ {
        expires 1h;
        add_header Cache-Control "public, max-age=3600";
        try_files \$uri =404;
    }

    location / {
        try_files \$uri \$uri/ =404;
    }
}
NGINX

# SELinux（CentOS 系）放行 nginx 读目录
if command -v getenforce >/dev/null 2>&1 && [ "$(getenforce)" != "Disabled" ]; then
  echo "    SELinux 未关闭，设置 httpd_sys_content_t 上下文"
  chcon -R -t httpd_sys_content_t "$SITE_DIR" || true
fi

echo "==> 5/6 校验并重载 nginx"
nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl reload nginx || systemctl restart nginx

echo "==> 6/6 申请 HTTPS 证书"
if [ -n "$EMAIL" ]; then
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect
else
  echo "   没提供邮箱，跳过证书。之后手动执行："
  echo "   certbot --nginx -d $DOMAIN --redirect"
fi

echo
echo "================ 完成 ================"
echo "站点目录: $SITE_DIR"
echo "访问地址: https://$DOMAIN   （证书没申请成功则是 http://$DOMAIN）"
echo
echo "自检："
curl -s -o /dev/null -w "  首页 HTTP %{http_code}\n" "https://$DOMAIN/" || true
echo
echo "注意：浏览器只允许 HTTPS 页面调用 USB 串口。如果还是 http，"
echo "      「用 USB 线连接」按钮不会出现。"
echo "====================================="

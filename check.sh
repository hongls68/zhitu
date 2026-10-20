#!/bin/bash
# 知途项目一致性检查。收工前跑一遍，全绿再推送。
cd "$(dirname "$0")" || exit 1

G='\033[0;32m'; Y='\033[0;33m'; R='\033[0;31m'; N='\033[0m'
fail=0

echo "======================================"
echo "  知途项目检查"
echo "======================================"
echo

echo "[1/5] 未提交改动"
if [ -n "$(git status --porcelain)" ]; then
  echo -e "${Y}有未提交改动：${N}"
  git status --short
  fail=1
else
  echo -e "${G}工作区干净${N}"
fi
echo

echo "[2/5] 本地与远程一致性"
if timeout 20 git fetch origin --quiet 2>/dev/null; then
  L=$(git rev-parse HEAD)
  D=$(git rev-parse origin/dev 2>/dev/null)
  M=$(git rev-parse origin/main 2>/dev/null)
  if [ "$L" = "$D" ] && [ "$L" = "$M" ]; then
    echo -e "${G}本地 / dev / main 三者一致${N}"
  else
    echo -e "${Y}不一致：${N}"
    [ "$L" != "$D" ] && echo "  dev 与本地不同（未推送或未拉取）"
    [ "$L" != "$M" ] && echo "  main 与本地不同（未推送）"
    fail=1
  fi
else
  echo -e "${Y}无法连接远程，跳过（检查网络或代理）${N}"
fi
echo

echo "[3/5] 凭据扫描"
HITS=$(grep -rInE 'password[[:space:]]*=[[:space:]]*"[^"]{4,}"|api[_-]?key[[:space:]]*=[[:space:]]*"[^"]{8,}"|BEGIN.*PRIVATE KEY' \
  --include="*.ino" --include="*.md" --include="*.html" --include="*.py" --include="*.sh" . 2>/dev/null \
  | grep -v "你的" | grep -v "your_" | grep -v "check.sh" | grep -v "修改说明")
if [ -n "$HITS" ]; then
  echo -e "${R}发现疑似凭据：${N}"
  echo "$HITS"
  fail=1
else
  echo -e "${G}未发现真实凭据（占位符已排除）${N}"
fi
echo

echo "[4/5] 过时表述"
STALE=0
check_stale() {
  local kw="$1" why="$2"
  local out
  out=$(grep -rn "$kw" docs/ README.md 2>/dev/null \
    | grep -v "飞书文档修改说明" | grep -v "工作流.md" | grep -v "项目审查报告" \
    | grep -vE "改为|上一版|不做|拒绝|错误|已改|差异|❌|不要|v7 \||v6 \|")
  if [ -n "$out" ]; then
    echo -e "${Y}  [$kw] $why${N}"
    echo "$out" | head -3
    STALE=1
  fi
}
check_stale "3 秒内拍打" "倒计时已改为 8-12 秒"
check_stale "心率监测" "已改为握持检测"
check_stale "60cm" "阈值已改为 150/80/40cm"
if [ $STALE -eq 0 ]; then
  echo -e "${G}未发现过时表述${N}"
else
  fail=1
fi
echo

echo "[5/5] PDF 新鲜度"
PDF="材料包/知途项目材料.pdf"
HTML="材料包/知途项目材料.html"
if [ -f "$PDF" ] && [ -f "$HTML" ]; then
  if [ "$PDF" -ot "$HTML" ]; then
    echo -e "${Y}PDF 比 HTML 旧，需要重新生成：${N}"
    echo "  Edge headless 重新打印一次"
    fail=1
  else
    echo -e "${G}PDF 是最新的${N}"
  fi
else
  echo -e "${Y}缺少 PDF 或 HTML，跳过${N}"
fi
echo

echo "======================================"
if [ $fail -eq 0 ]; then
  echo -e "${G}全部通过，可以推送${N}"
else
  echo -e "${R}有未通过项，先处理再推送${N}"
fi
echo "======================================"
exit $fail

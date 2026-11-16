#!/bin/bash
# 知途项目一致性检查。收工前跑一遍，全绿再推送。
cd "$(dirname "$0")" || exit 1

G='\033[0;32m'; Y='\033[0;33m'; R='\033[0;31m'; N='\033[0m'
fail=0
line="======================================"

echo "$line"
echo "  知途项目检查"
echo "$line"
echo

echo "[1/6] 未提交改动"
if [ -n "$(git status --porcelain)" ]; then
  echo -e "${Y}有未提交改动：${N}"
  git status --short
  fail=1
else
  echo -e "${G}工作区干净${N}"
fi
echo

echo "[2/6] 本地与远程一致性"
if timeout 20 git fetch origin --quiet 2>/dev/null; then
  L=$(git rev-parse HEAD)
  D=$(git rev-parse origin/dev 2>/dev/null)
  M=$(git rev-parse origin/main 2>/dev/null)
  if [ "$L" = "$D" ] && [ "$L" = "$M" ]; then
    echo -e "${G}本地 / dev / main 三者一致${N}"
  else
    echo -e "${Y}不一致：${N}"
    [ "$L" != "$D" ] && echo "  dev 与本地不同"
    [ "$L" != "$M" ] && echo "  main 与本地不同"
    fail=1
  fi
else
  echo -e "${Y}无法连接远程，跳过${N}"
fi
echo

echo "[3/6] 凭据扫描"
HITS=$(grep -rInE 'password[[:space:]]*=[[:space:]]*"[^"]{4,}"|api[_-]?key[[:space:]]*=[[:space:]]*"[^"]{8,}"|BEGIN.*PRIVATE KEY' \
  --include="*.ino" --include="*.md" --include="*.html" --include="*.py" --include="*.sh" . 2>/dev/null \
  | grep -v "你的" | grep -v "your_" | grep -v "check.sh" | grep -v "修改说明")
if [ -n "$HITS" ]; then
  echo -e "${R}发现疑似凭据：${N}"
  echo "$HITS"
  fail=1
else
  echo -e "${G}未发现真实凭据${N}"
fi
echo

echo "[4/6] 过时表述"
STALE=0
check_stale() {
  local kw="$1" why="$2" out
  out=$(grep -rn "$kw" docs/ README.md 2>/dev/null \
    | grep -v "飞书文档修改说明" | grep -v "43_工作流" | grep -v "41_项目审查报告" \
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
[ $STALE -eq 0 ] && echo -e "${G}未发现过时表述${N}" || fail=1
echo

echo "[5/6] PDF 新鲜度"
PDF="材料包/知途项目材料.pdf"
HTML="材料包/知途项目材料.html"
if [ -f "$PDF" ] && [ -f "$HTML" ]; then
  if [ "$PDF" -ot "$HTML" ]; then
    echo -e "${Y}PDF 比 HTML 旧，需要重新生成${N}"
    fail=1
  else
    echo -e "${G}PDF 是最新的${N}"
  fi
else
  echo -e "${Y}缺少 PDF 或 HTML，跳过${N}"
fi
echo

echo "[6/6] 代码与接线图引脚一致性"
INO="code/guide_cane_v9/guide_cane_v9.ino"
DOC="docs/21_完整接线图.html"
if [ -f "$INO" ] && [ -f "$DOC" ]; then
  CODE_PINS=$(grep -E "^[[:space:]]*#define (TRIG_|ECHO_|PIN_|MOTOR_[LR][[:space:]]|BUZZER_PIN|PHOTO_PIN|CAM_RX|CAM_TX)" "$INO" \
    | awk '{ if ($3 ~ /^A[0-9]+$/) print $3; else print "D"$3 }' | sort -u)
  MISSING=""
  for pin in $CODE_PINS; do
    if ! grep -q "<td>$pin</td>" "$DOC"; then
      MISSING="$MISSING $pin"
    fi
  done
  if [ -n "$MISSING" ]; then
    echo -e "${Y}代码用了、接线图没写：${N}$MISSING"
    fail=1
  else
    echo -e "${G}代码里的引脚（$(echo $CODE_PINS | tr '\n' ' ')）接线图都覆盖了${N}"
  fi
else
  echo -e "${Y}缺少代码或接线图，跳过${N}"
fi
echo

echo "$line"
if [ $fail -eq 0 ]; then
  echo -e "${G}全部通过，可以推送${N}"
else
  echo -e "${R}有未通过项，先处理再推送${N}"
fi
echo "$line"
exit $fail

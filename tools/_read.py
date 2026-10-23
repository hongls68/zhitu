import serial, serial.tools.list_ports, time, sys

ports = list(serial.tools.list_ports.comports())
print("=== 可用端口 ===")
for p in ports:
    print(f"  {p.device} | {p.description}")
print()

target = None
for p in ports:
    d = p.description.upper()
    if 'CH340' in d or 'ARDUINO' in d or 'USB' in d:
        target = p.device; break
if not target:
    for p in ports:
        if p.device.startswith('COM') and p.device not in ('COM1','COM2'):
            target = p.device; break

if not target:
    print("❌ 没找到 Arduino 的串口（只有 COM1/COM2 是主板自带的）")
    sys.exit(1)

print(f"=== 读 {target}，8 秒 ===\n")
try:
    ser = serial.Serial(target, 115200, timeout=1)
except Exception as e:
    print(f"❌ 打不开 {target}：{e}")
    print("   可能是串口监视器还开着，先关掉")
    sys.exit(1)

time.sleep(2)
data, lines, bad = {}, 0, 0
start = time.time()
while time.time() - start < 8:
    try:
        line = ser.readline().decode('utf-8', 'replace').strip()
    except: continue
    if not line: continue
    if '=' not in line:
        bad += 1; continue
    lines += 1
    for kv in line.split(','):
        if '=' not in kv: continue
        k, v = kv.split('=', 1)
        try: val = float(v)
        except: continue
        data.setdefault(k, []).append(val)
ser.close()

print(f"收到 {lines} 帧，{bad} 行无法解析\n")
print(f"{'字段':<6}{'最小':>8}{'最大':>8}{'平均':>8}{'次数':>7}")
print("-" * 40)
for k in ['F','L','RT','RN','AX','AY','AZ','P','R','LUX']:
    if k not in data: continue
    v = data[k]
    print(f"{k:<6}{min(v):>8.1f}{max(v):>8.1f}{sum(v)/len(v):>8.1f}{len(v):>7}")

print("\n=== 判断 ===")
for k, name in [('F','前方'),('L','左侧'),('RT','右侧')]:
    if k not in data: continue
    v = data[k]
    zeros = sum(1 for x in v if x == 0)
    noecho = sum(1 for x in v if x >= 399)
    print(f"{name}({k}): 0cm {zeros} 次 | 无回波 {noecho} 次 | 有效 {len(v)-zeros-noecho} 次")

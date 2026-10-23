import serial, time, math
ser = serial.Serial('COM5', 115200, timeout=0.5)
time.sleep(1.0)
t0 = time.time()
vals, last, peak = [], 0, 0
print("时间   合加速度g   峰值")
print("-" * 30)
while time.time() - t0 < 22:
    line = ser.readline().decode('utf-8', 'replace')
    if 'AX=' not in line: continue
    d = {}
    for kv in line.split(','):
        if '=' in kv:
            k, v = kv.split('=', 1)
            try: d[k] = float(v)
            except: pass
    if not all(k in d for k in ('AX','AY','AZ')): continue
    g = math.sqrt(d['AX']**2 + d['AY']**2 + d['AZ']**2)
    vals.append(g)
    peak = max(peak, g)
    now = time.time() - t0
    if now - last >= 0.8:
        last = now
        flag = "  ← 超 2.5g！" if g > 2.5 else ""
        print(f"{now:5.1f}s {g:>8.2f} {peak:>8.2f}{flag}")
ser.close()
if vals:
    over = sum(1 for x in vals if x > 2.5)
    print(f"\n样本 {len(vals)}  峰值 {peak:.2f}g  超 2.5g 的次数 {over}")
    print("判定阈值 IMPACT_G = 2.5")

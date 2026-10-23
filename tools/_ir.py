import serial, re, time
ser = serial.Serial('COM5', 115200, timeout=0.5)
time.sleep(1.0)
t0 = time.time()
last = 0
vals = []
print("时间     IR值    握持")
print("-" * 28)
while time.time() - t0 < 16:
    line = ser.readline().decode('utf-8', 'replace')
    m = re.search(r'IR:(\d+)', line)
    if not m: continue
    ir = int(m.group(1))
    vals.append(ir)
    h = re.search(r'握持:(\d)', line)
    now = time.time() - t0
    if now - last >= 0.5:
        last = now
        print(f"{now:5.1f}s {ir:>7}    {h.group(1) if h else '?'}")
ser.close()
if vals:
    print(f"\n最低 {min(vals)}  最高 {max(vals)}  样本 {len(vals)}")

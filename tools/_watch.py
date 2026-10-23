import serial, time
ser = serial.Serial('COM5', 115200, timeout=0.5)
time.sleep(1.2)
cur = {}
t0 = time.time()
last = 0
print("时间    F(前)  L(左)  RT(右)   LUX")
print("-" * 40)
while time.time() - t0 < 20:
    line = ser.readline().decode('utf-8', 'replace').strip()
    if '=' not in line: continue
    for kv in line.split(','):
        if '=' in kv:
            k, v = kv.split('=', 1)
            try: cur[k] = float(v)
            except: pass
    now = time.time() - t0
    if now - last >= 0.6:
        last = now
        f, l, r = cur.get('F', -1), cur.get('L', -1), cur.get('RT', -1)
        mark = ""
        if f < 100: mark += " ←前"
        if l < 100: mark += " ←左"
        if r < 100: mark += " ←右"
        print(f"{now:5.1f}s {f:>5.0f} {l:>6.0f} {r:>7.0f}  {cur.get('LUX',0):>5.0f}{mark}")
ser.close()

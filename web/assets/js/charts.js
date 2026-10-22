/* ============================================================
   知途 ZHI TU — 轻量图表库（Canvas / 无依赖 / DPR 自适应）
   Stream 滚动波形 · Spark 迷你线 · Donut 环图 · Gauge 仪表 · Bars 条形
   ============================================================ */
window.ZT = window.ZT || {};
window.ZT.charts = (function () {
  const DPR = () => Math.min(window.devicePixelRatio || 1, 2.5);

  function setup(canvas) {
    const dpr = DPR();
    const w = canvas.clientWidth || canvas.parentElement.clientWidth || 300;
    const h = canvas.clientHeight || 120;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* ---------- 滚动多序列波形 ---------- */
  function Stream(canvas, opts) {
    opts = opts || {};
    const series = opts.series || [{ key: 'v', color: '#F5A524', label: 'value' }];
    const points = opts.points || 140;
    const filled = opts.filled !== false;
    const showGrid = opts.grid !== false;
    const showLast = opts.last !== false;
    const unit = opts.unit || '';
    const invert = !!opts.invert;   // 距离类：近 = 危险，画在上方

    const buf = series.map(() => new Array(points).fill(null));
    let min = opts.min !== undefined ? opts.min : 0;
    let max = opts.max !== undefined ? opts.max : 100;

    function push(frame) {
      series.forEach((s, i) => {
        const v = typeof frame === 'number' ? frame : frame[s.key];
        buf[i].push(v === undefined ? null : v);
        while (buf[i].length > points) buf[i].shift();
      });
      draw();
    }

    function draw() {
      const { ctx, w, h } = setup(canvas);
      const padL = 34, padR = 8, padT = 10, padB = 18;
      const cw = w - padL - padR, ch = h - padT - padB;

      if (showGrid) {
        ctx.strokeStyle = 'rgba(22,22,21,.06)';
        ctx.lineWidth = 1;
        ctx.font = '9.5px ui-monospace, monospace';
        ctx.fillStyle = 'rgba(22,22,21,.38)';
        ctx.textAlign = 'right';
        for (let i = 0; i <= 4; i++) {
          const y = padT + (ch * i) / 4;
          ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
          const val = max - ((max - min) * i) / 4;
          ctx.fillText(Math.round(val) + unit, padL - 6, y + 3.4);
        }
      }

      series.forEach((s, si) => {
        const arr = buf[si];
        const valid = arr.filter(v => v !== null && v !== undefined);
        if (valid.length < 2) return;
        const n = valid.length;
        const pts = [];
        for (let i = 0; i < n; i++) {
          const v = valid[i];
          // 右对齐：最新一帧永远贴右边缘，缓冲未满时左侧渐次填充
          const x = padL + (cw * (points - n + i)) / (points - 1);
          const t = (v - min) / (max - min || 1);
          const y = padT + ch * (1 - Math.max(0, Math.min(1, t)));
          pts.push([x, y]);
        }

        if (filled) {
          const g = ctx.createLinearGradient(0, padT, 0, padT + ch);
          g.addColorStop(0, hexA(s.color, .13));
          g.addColorStop(1, hexA(s.color, 0));
          ctx.beginPath();
          ctx.moveTo(pts[0][0], padT + ch);
          pts.forEach(p => ctx.lineTo(p[0], p[1]));
          ctx.lineTo(pts[pts.length - 1][0], padT + ch);
          ctx.closePath();
          ctx.fillStyle = g;
          ctx.fill();
        }

        ctx.beginPath();
        pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.stroke();

        if (showLast) {
          const last = pts[pts.length - 1];
          ctx.beginPath();
          ctx.arc(last[0], last[1], 2.4, 0, Math.PI * 2);
          ctx.fillStyle = s.color;
          ctx.fill();
        }
      });
    }

    function setRange(a, b) { min = a; max = b; draw(); }

    draw();
    return { push, draw, setRange, get range() { return [min, max]; } };
  }

  /* ---------- 迷你走势 ---------- */
  function Spark(canvas, opts) {
    opts = opts || {};
    const color = opts.color || '#3DD9C0';
    const points = opts.points || 40;
    const arr = new Array(points).fill(null);
    let min = opts.min !== undefined ? opts.min : 0;
    let max = opts.max !== undefined ? opts.max : 1;

    function push(v) {
      arr.push(v); while (arr.length > points) arr.shift();
      draw();
    }
    function draw() {
      const { ctx, w, h } = setup(canvas);
      const vals = arr.filter(v => v !== null);
      if (vals.length < 2) return;
      const lo = Math.min(min, ...vals), hi = Math.max(max, ...vals);
      const rng = hi - lo || 1;
      const step = w / (points - 1);
      const pts = [];
      arr.forEach((v, i) => {
        if (v === null) return;
        pts.push([i * step, h - 2 - ((v - lo) / rng) * (h - 4)]);
      });
      if (pts.length < 2) return;

      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, hexA(color, .3));
      g.addColorStop(1, hexA(color, 0));
      ctx.beginPath();
      ctx.moveTo(pts[0][0], h);
      pts.forEach(p => ctx.lineTo(p[0], p[1]));
      ctx.lineTo(pts[pts.length - 1][0], h);
      ctx.closePath();
      ctx.fillStyle = g; ctx.fill();

      ctx.beginPath();
      pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      ctx.strokeStyle = color; ctx.lineWidth = 1.4; ctx.lineJoin = 'round'; ctx.stroke();

      const last = pts[pts.length - 1];
      ctx.beginPath(); ctx.arc(last[0], last[1], 2.2, 0, 7); ctx.fillStyle = color; ctx.fill();
    }
    draw();
    return { push, draw };
  }

  /* ---------- 环形图 ---------- */
  function Donut(canvas, opts) {
    opts = opts || {};
    const thick = opts.thickness || 14;
    const center = opts.center || '';
    const sub = opts.sub || '';

    function draw(data, o) {
      o = o || {};
      const { ctx, w, h } = setup(canvas);
      const cx = w / 2, cy = h / 2;
      const r = Math.min(w, h) / 2 - thick / 2 - 2;
      const total = data.reduce((s, d) => s + d.value, 0) || 1;
      let a0 = -Math.PI / 2;

      ctx.lineCap = 'butt';
      data.forEach(d => {
        const a1 = a0 + (d.value / total) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r, a0 + 0.012, a1 - 0.012);
        ctx.strokeStyle = d.color;
        ctx.lineWidth = thick;
        ctx.stroke();
        a0 = a1;
      });

      const center = o.center !== undefined ? o.center : opts.center;
      const sub = o.sub !== undefined ? o.sub : opts.sub;
      if (center) {
        ctx.fillStyle = '#161615';
        ctx.textAlign = 'center';
        ctx.font = `500 ${Math.round(r * .38)}px ui-monospace, monospace`;
        ctx.fillText(center, cx, cy + 5);
        if (sub) {
          ctx.font = '10px ui-monospace, monospace';
          ctx.fillStyle = 'rgba(22,22,21,.45)';
          ctx.fillText(sub, cx, cy + 21);
        }
      }
    }
    draw(opts.data || []);
    return { draw };
  }

  /* ---------- 半圆仪表 ---------- */
  function Gauge(canvas, opts) {
    opts = opts || {};
    function draw(value, o) {
      o = o || {};
      const { ctx, w, h } = setup(canvas);
      const min = o.min !== undefined ? o.min : 0;
      const max = o.max !== undefined ? o.max : 100;
      const color = o.color || '#14130F';
      const cx = w / 2;
      const cy = h - 22;
      const r = Math.max(24, Math.min(w / 2 - 16, h - 62));
      const t = Math.max(0, Math.min(1, (value - min) / (max - min || 1)));
      const A0 = Math.PI, A1 = Math.PI * 2;

      // 刻度：每 1/10 一格，两端与中点加深
      ctx.lineCap = 'butt';
      for (let i = 0; i <= 10; i++) {
        const a = A0 + (A1 - A0) * (i / 10);
        const major = i === 0 || i === 5 || i === 10;
        const inner = r - (major ? 9 : 5);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.strokeStyle = major ? 'rgba(20,19,15,.30)' : 'rgba(20,19,15,.12)';
        ctx.lineWidth = major ? 1.3 : 1;
        ctx.stroke();
      }

      // 底弧
      ctx.beginPath();
      ctx.arc(cx, cy, r - 18, A0, A1);
      ctx.strokeStyle = 'rgba(20,19,15,.09)';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // 值弧
      if (t > 0.004) {
        ctx.beginPath();
        ctx.arc(cx, cy, r - 18, A0, A0 + (A1 - A0) * t);
        ctx.strokeStyle = color;
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // 数值：悬在圆心上方，避开弧线
      const ly = cy - r * 0.36;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#14130F';
      ctx.font = "500 " + Math.round(Math.min(r * 0.46, 34)) + "px ui-monospace, monospace";
      ctx.fillText(o.label !== undefined ? o.label : Math.round(value), cx, ly);
      if (o.unit) {
        ctx.font = '9px ui-monospace, monospace';
        ctx.fillStyle = 'rgba(20,19,15,.42)';
        ctx.fillText(o.unit, cx, ly + 14);
      }
    }
    return { draw };
  }

  /* ---------- 横向条 ---------- */
  function Bars(canvas, opts) {
    opts = opts || {};
    function draw(data) {
      const { ctx, w, h } = setup(canvas);
      const n = data.length;
      const gap = 6;
      const bh = (h - gap * (n - 1)) / n;
      data.forEach((d, i) => {
        const y = i * (bh + gap);
        roundRect(ctx, 0, y, w, bh, 3);
        ctx.fillStyle = 'rgba(22,22,21,.06)'; ctx.fill();
        const bw = Math.max(3, w * Math.max(0, Math.min(1, d.value / (opts.max || 1))));
        roundRect(ctx, 0, y, bw, bh, 3);
        ctx.fillStyle = d.color || '#161615';
        ctx.globalAlpha = .9; ctx.fill(); ctx.globalAlpha = 1;
      });
    }
    draw(opts.data || []);
    return { draw };
  }

  /* ---------- 工具 ---------- */
  function hexA(hex, a) {
    if (hex.startsWith('rgb')) return hex.replace('rgb(', 'rgba(').replace(')', `,${a})`);
    let h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  return { Stream, Spark, Donut, Gauge, Bars, hexA };
})();

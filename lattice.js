/* Lattice landscape: a triangular lattice seen in perspective, with travelling waves and ripples under the pointer.
 * No dependencies. Works on any <canvas>; it fills the canvas's CSS box and follows its size.
 *
 *   <canvas id="bg"></canvas>
 *   <script src="lattice.js"></script>
 *   <script>const fx = LatticeFX(document.getElementById('bg'));</script>
 *
 * Options (all optional):
 *   dot      [r,g,b]  colour of points and lines            default [245,245,246]
 *   accent   [r,g,b]  colour of the sweeping band and glow  default [255,80,0]
 *   gain     number   overall strength, 0 to 1.5            default 1
 *   glow     number   strength of the glow at the horizon   default 0.2
 *   cx       number   vanishing point, 0 (left) to 1 (right) default 0.61, eased to 0.5 on narrow screens
 *   horizon  number   horizon height, 0 (top) to 1 (bottom)  default 0.28
 *   speed    number   time multiplier                        default 1
 *   fps      number   most frames drawn per second           default 60
 *   listen   target   where to listen for the pointer        default the canvas
 *                     (pass the section that holds your text, or window, when the canvas sits behind it)
 * Returns { start(), stop(), ripple(clientX, clientY, strength), destroy() }.
 */
(function (root) {
  'use strict';
  function LatticeFX(canvas, options) {
    const o = Object.assign({ dot: [245, 245, 246], accent: [255, 80, 0], gain: 1, glow: 0.2, cx: 0.61, horizon: 0.28, speed: 1, fps: 60, listen: canvas }, options);
    const ctx = canvas.getContext('2d');
    const rows = 46, sp = 64, hz = sp * 0.866;   // 0.866 = sin 60¡, the row spacing of a triangular lattice
    const f = 820, D = 380;                      // focal length, distance to the first row
    const ripples = [];
    const reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let scale = 1, W = 0, H = 0, cx = 0, hor = 0, camH = 300;
    let raf = 0, t = 2, last = 0, lastMove = 0, running = false, visible = true;

    function resize() {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(2, root.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * dpr)); canvas.height = Math.max(1, Math.round(r.height * dpr));
      // Units are those of a 1920x1080 design scaled to cover the canvas; W and H are how much of it shows.
      scale = Math.max(canvas.width / 1920, canvas.height / 1080);
      const narrow = Math.min(1, Math.max(0, (1300 - canvas.width / scale) / 700));   // 0 on a landscape screen, 1 on a phone held upright
      scale *= 1 - 0.35 * narrow;                                                     // step back, so a phone shows more than a few cells
      W = canvas.width / scale; H = canvas.height / scale;
      cx = (o.cx + (0.5 - o.cx) * narrow) * W; hor = o.horizon * H;
      camH = Math.max(300, (H - hor + 80) * D / f);                                   // high enough that the first row is below the bottom edge
      draw();                                                                         // resizing cleared the canvas
    }

    // Height of the surface at a lattice point: two travelling sine waves plus any ripples in flight.
    function heightAt(X, Z) {
      let y = 22 * Math.sin(0.0052 * X + 0.8 * t) * Math.cos(0.0038 * Z - 0.55 * t) + 12 * Math.sin(0.009 * (X + Z) + 1.2 * t);
      for (const r of ripples) {
        const age = t - r.t, front = Math.hypot(X - r.x, Z - r.z) - 520 * age;   // distance from the expanding ring
        y += r.a * Math.exp(-(front * front) / 16000) * Math.exp(-age * 0.9) * Math.cos(front * 0.035);
      }
      return y;
    }

    function draw() {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      const [ar, ag, ab] = o.accent, [dr, dg, db] = o.dot;
      if (o.glow > 0) {
        const g = ctx.createRadialGradient(cx, hor + 30, 0, cx, hor + 30, 980);
        g.addColorStop(0, `rgba(${ar},${ag},${ab},${o.glow * o.gain})`); g.addColorStop(1, `rgba(${ar},${ag},${ab},0)`);
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      }
      // 1. project the lattice points on screen: screen = vanishing point + world * focal / depth
      const band = ((t * 240) % (rows * hz + 900)) - 450, pts = new Array(rows);
      for (let j = 0; j < rows; j++) {
        const Z = j * hz, k = f / (Z + D), shift = j % 2 ? 0.5 : 0;                             // odd rows are shifted half a step
        const i0 = Math.floor(-cx / k / sp - shift) - 1, i1 = Math.ceil((W - cx) / k / sp - shift) + 1;   // the columns that show, and one more each side
        const row = new Float32Array((i1 - i0 + 1) * 3);
        for (let i = i0, n = 0; i <= i1; i++) {
          const X = (i + shift) * sp, Y = heightAt(X, Z);
          row[n++] = cx + X * k; row[n++] = hor + (camH - Y) * k; row[n++] = Y;
        }
        pts[j] = { i0, i1, row };
      }
      // 2. draw far rows first; each row is one path for its lines and one for its dots
      ctx.lineWidth = 1;
      for (let j = rows - 1; j >= 0; j--) {
        const Z = j * hz, k = f / (Z + D), far = j / (rows - 1), a = (0.05 + 0.3 * Math.pow(1 - far, 1.5)) * o.gain;
        const hot = Math.exp(-Math.pow((Z - band) / 170, 2)), { i0, i1, row } = pts[j], next = pts[j + 1];   // hot: how close this row is to the sweeping band
        const rgb = `${Math.round(dr + (ar - dr) * hot)},${Math.round(dg + (ag - dg) * hot)},${Math.round(db + (ab - db) * hot)}`;
        ctx.beginPath();
        for (let n = 0; n < row.length; n += 3) { if (n) ctx.lineTo(row[n], row[n + 1]); else ctx.moveTo(row[n], row[n + 1]); }
        if (next) for (let i = i0; i <= i1; i++) {
          const n = (i - i0) * 3;
          for (const i2 of [i, j % 2 ? i + 1 : i - 1]) {                                        // the two neighbours in the next row
            if (i2 < next.i0 || i2 > next.i1) continue;
            const m = (i2 - next.i0) * 3; ctx.moveTo(row[n], row[n + 1]); ctx.lineTo(next.row[m], next.row[m + 1]);
          }
        }
        ctx.strokeStyle = `rgba(${rgb},${(a * (0.5 + 0.9 * hot)).toFixed(3)})`; ctx.stroke();
        const r = Math.max(0.9, 2.5 * k);
        ctx.fillStyle = `rgba(${rgb},${Math.min(1, a * (2.6 + 2 * hot)).toFixed(3)})`;
        ctx.beginPath();
        for (let n = 0; n < row.length; n += 3) {
          const x = row[n], y = row[n + 1], rr = r * (1 + Math.max(0, row[n + 2]) / 55); ctx.moveTo(x + rr, y); ctx.arc(x, y, rr, 0, 6.2832);   // crests draw larger
        }
        ctx.fill();
      }
    }

    function frame(now) {
      raf = root.requestAnimationFrame(frame);
      if (now - last < 1000 / o.fps - 4) return;   // 4 ms of slack, so a display running at exactly this rate does not skip
      const dt = Math.min(0.05, Math.max(0, now - last) / 1000); last = now; t += dt * o.speed;
      while (ripples.length && t - ripples[0].t > 6) ripples.shift();
      draw();
    }
    // A pointer position becomes a point on the ground plane by running the projection backwards.
    function ripple(clientX, clientY, amp) {
      if (reduce) return;
      const r = canvas.getBoundingClientRect();
      const sx = (clientX - r.left) * (canvas.width / r.width) / scale, sy = (clientY - r.top) * (canvas.height / r.height) / scale;
      if (sy < hor + 30) return;
      const d = camH * f / (sy - hor);
      ripples.push({ x: (sx - cx) * d / f, z: d - D, t, a: amp == null ? 44 : amp }); if (ripples.length > 14) ripples.shift();
    }
    // A finger ripples on release: the browser cancels the pointer when a touch becomes a scroll, so only taps count.
    const onMove = (e) => { if (e.pointerType === 'touch') return; const n = performance.now(); if (n - lastMove > 150) { lastMove = n; ripple(e.clientX, e.clientY, 9); } };
    const onDown = (e) => { if (e.pointerType !== 'touch') ripple(e.clientX, e.clientY, 44); };
    const onUp = (e) => { if (e.pointerType === 'touch') ripple(e.clientX, e.clientY, 44); };

    function play() { if (raf || !running || !visible || reduce) return; last = performance.now(); raf = root.requestAnimationFrame(frame); }
    function pause() { root.cancelAnimationFrame(raf); raf = 0; }
    function start() { running = true; play(); }
    function stop() { running = false; pause(); }

    const ro = 'ResizeObserver' in root ? new ResizeObserver(resize) : null; if (ro) ro.observe(canvas); else root.addEventListener('resize', resize);
    const io = 'IntersectionObserver' in root ? new IntersectionObserver((es) => { visible = es[es.length - 1].isIntersecting; if (visible) play(); else pause(); }) : null; if (io) io.observe(canvas);
    const onVis = () => { if (document.hidden) pause(); else play(); };
    document.addEventListener('visibilitychange', onVis);
    o.listen.addEventListener('pointermove', onMove, { passive: true }); o.listen.addEventListener('pointerdown', onDown); o.listen.addEventListener('pointerup', onUp);
    resize(); start();
    return { start, stop, ripple, destroy() { stop(); if (ro) ro.disconnect(); else root.removeEventListener('resize', resize); if (io) io.disconnect(); document.removeEventListener('visibilitychange', onVis); o.listen.removeEventListener('pointermove', onMove); o.listen.removeEventListener('pointerdown', onDown); o.listen.removeEventListener('pointerup', onUp); } };
  }
  root.LatticeFX = LatticeFX;
})(window);

// Without WebGL2: the cloud once, as a still picture, on a plain 2D canvas.
export function drawFlat(canvas) {
  const x = canvas.getContext("2d");
  if (!x) return;
  const puffs = [[0, .1, .42], [-.4, .24, .3], [.42, .22, .32], [-.17, -.16, .28], [.2, -.12, .27], [-.7, .33, .19], [.73, .32, .2]];
  const draw = () => {
    const d = Math.min(2, devicePixelRatio || 1), w = canvas.width = canvas.clientWidth * d, h = canvas.height = canvas.clientHeight * d;
    x.fillStyle = "#05030f"; x.fillRect(0, 0, w, h);
    const wide = w > h, r = wide ? Math.min(w * .24, h * .5) : w * .5, cx = wide ? w * .74 : w * .5, cy = wide ? h * .48 : h * .8, cell = 11 * d;
    x.font = `700 ${cell}px "Martian Mono", monospace`;
    for (let py = 0; py < h; py += cell * 1.25) for (let px = 0; px < w; px += cell * .8) {
      const u = (px - cx) / r, v = (py - cy) / r;
      let lit = 0;
      for (const [a, b, s] of puffs) { const k = 1 - Math.hypot(u - a, v - b) / s; if (k > 0 && v < .46) lit = Math.max(lit, .25 + Math.min(.75, k + (b - v) * .9 - (u - a) * .5)); }
      if (lit <= 0) continue;
      x.fillStyle = lit > .8 ? "#fff" : lit > .55 ? "#9fe8ff" : lit > .35 ? "#4a7dff" : "#8a2be2";
      x.globalAlpha = wide ? .9 : .6;
      x.fillText(" .:-=+x$#@"[Math.min(9, Math.round(lit * 9))], px, py);
    }
    x.globalAlpha = 1;
  };
  draw(); addEventListener("resize", draw); document.fonts?.ready.then(draw);
}

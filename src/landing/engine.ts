import { FOLDS, FRONTS } from "@/shell/brand";
import { clamp, scene, type Body } from "./scene";
import { FRAG, MAX_BLOBS, MAX_BODIES, MAX_COOL, VERT } from "./shader";

/** Where markets rest, as fractions of the screen: wide screens, then phones. */
const HOMES = [
  [[0.68, 0.25], [0.88, 0.22], [0.58, 0.58], [0.77, 0.52], [0.93, 0.6], [0.41, 0.72]],
  [[0.74, 0.52], [0.24, 0.56], [0.84, 0.64], [0.47, 0.66], [0.2, 0.78], [0.7, 0.83]],
] as const;
const MARK_PX = 128;

/** The logo as a soft heat map: hot in the middle of each column, cooler outside. */
function markTexture() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = MARK_PX;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(MARK_PX / 160, 0, 0, MARK_PX / 160, (30 * MARK_PX) / 160, (30 * MARK_PX) / 160);
  ctx.fillStyle = "#fff";
  ctx.fill(new Path2D(FRONTS.join("")));
  ctx.globalAlpha = 0.62;
  ctx.fill(new Path2D(FOLDS.join("")));
  const alpha = ctx.getImageData(0, 0, MARK_PX, MARK_PX).data;
  let a = Float32Array.from({ length: MARK_PX ** 2 }, (_, i) => alpha[i * 4 + 3]);
  const blur = (src: Float32Array, step: number) => {
    const out = new Float32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += src[i + k * step] ?? 0;
      out[i] = sum / 5;
    }
    return out;
  };
  for (let i = 0; i < 2; i++) a = blur(blur(a, 1), MARK_PX);
  return Uint8Array.from(a);
}

/** Starts the heat field on a canvas. Returns a function that stops it. Without WebGL 2 only the windows move. */
export function startHeat(canvas: HTMLCanvasElement): () => void {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let uniform: (name: string) => WebGLUniformLocation | null = () => null;
  if (gl) {
    const program = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      console.warn("[heat]", gl.getProgramInfoLog(program), ...(gl.getAttachedShaders(program) ?? []).map((s) => gl.getShaderInfoLog(s)));
    }
    gl.useProgram(program);
    const places = new Map<string, WebGLUniformLocation | null>();
    uniform = (name) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
      return places.get(name)!;
    };
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.bindAttribLocation(program, 0, "p");
    const at = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (const unit of [0, 1]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, MARK_PX, MARK_PX, 0, gl.RED, gl.UNSIGNED_BYTE, markTexture());
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(uniform("uTrail"), 0);
    gl.uniform1i(uniform("uMark"), 1);
  }

  let vw = 0, vh = 0, dpr = 1, quality = 1.5;
  // The cursor's heat lives on a coarse grid that spreads out and cools.
  let cell = 8, cols = 0, rows = 0, warm = false;
  let trail = new Float32Array(0), next = trail, bytes = new Uint8Array(0);
  const resize = () => {
    vw = canvas.clientWidth;
    vh = canvas.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, quality);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    cell = Math.max(8, vw / 240);
    cols = Math.ceil(vw / cell) || 1;
    rows = Math.ceil(vh / cell) || 1;
    trail = new Float32Array(cols * rows);
    next = new Float32Array(cols * rows);
    bytes = new Uint8Array(cols * rows);
    if (!gl) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, cols, rows, 0, gl.RED, gl.UNSIGNED_BYTE, bytes);
  };
  resize();
  const sized = new ResizeObserver(resize);
  sized.observe(canvas);

  /** Warm the grid along a stroke. */
  const stroke = (x0: number, y0: number, x1: number, y1: number, radius: number, amount: number) => {
    const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1, reach = radius * 2.2;
    const i0 = Math.max(0, Math.floor((Math.min(x0, x1) - reach) / cell)), i1 = Math.min(cols - 1, Math.ceil((Math.max(x0, x1) + reach) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(y0, y1) - reach) / cell)), j1 = Math.min(rows - 1, Math.ceil((Math.max(y0, y1) + reach) / cell));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = (i + 0.5) * cell - x0, py = (j + 0.5) * cell - y0;
        const t = clamp((px * dx + py * dy) / len2);
        const d2 = ((px - t * dx) ** 2 + (py - t * dy) ** 2) / (radius * radius);
        const k = j * cols + i;
        trail[k] = Math.min(1, trail[k] + amount * Math.exp(-d2 * 1.6));
      }
    warm = true;
  };
  const cool = (dt: number) => {
    if (!warm) return;
    const keep = Math.exp(-dt / 0.95), spread = Math.min(0.2, dt * 7);
    let top = 0;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i, v = trail[k];
        const around = (i ? trail[k - 1] : v) + (i < cols - 1 ? trail[k + 1] : v) + (j ? trail[k - cols] : v) + (j < rows - 1 ? trail[k + cols] : v);
        const c = (v + (around - 4 * v) * spread) * keep;
        next[k] = c;
        bytes[k] = c * 255;
        if (c > top) top = c;
      }
    [trail, next] = [next, trail];
    warm = top > 0.002;
    gl?.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RED, gl.UNSIGNED_BYTE, bytes);
  };

  const pointer = { x: -1e4, y: -1e4, px: -1e4, py: -1e4, seen: false };
  const move = (x: number, y: number) => {
    if (!pointer.seen) [pointer.px, pointer.py] = [x, y];
    Object.assign(pointer, { x, y, seen: true });
  };
  const onPointer = (e: PointerEvent) => e.pointerType !== "touch" && move(e.clientX, e.clientY);
  const onTouch = (e: TouchEvent) => move(e.touches[0].clientX, e.touches[0].clientY);
  const onLeave = () => { pointer.seen = false; };
  window.addEventListener("pointermove", onPointer, { passive: true });
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("touchmove", onTouch, { passive: true });
  window.addEventListener("touchend", onLeave);
  document.documentElement.addEventListener("pointerleave", onLeave);

  const blobs = HOMES[0].map(() => ({ x: 0, y: 0, vx: 0, vy: 0, heat: 0.75, placed: false }));
  const shown = new WeakMap<Body, string>();
  const blobData = new Float32Array(MAX_BLOBS * 4), bodyData = new Float32Array(MAX_BODIES * 4);
  const turnData = new Float32Array(MAX_BODIES * 3), coolData = new Float32Array(MAX_COOL * 4);

  let frame = 0, last = 0, time = 0, slow = 0, frames = 0;
  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const gap = last ? now - last : 16;
    last = now;
    const dt = Math.min(gap / 1000, 0.05);
    if (!still.matches) time += dt;
    // Draw fewer pixels on machines that cannot keep up.
    slow = gap < 200 && gap > 24 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 45 && quality > 0.6) {
      quality = quality > 1 ? 1 : 0.6;
      slow = 0;
      resize();
    }

    // Read the page first, then write to it.
    const places = [...scene.bodies].map((b) => [b, b.slot.getBoundingClientRect()] as const);
    const texts = [...scene.cool].map((el) => el.getBoundingClientRect()).filter((r) => r.bottom > -90 && r.top < vh + 90);
    const mark = scene.mark?.getBoundingClientRect();
    const track = scene.track?.getBoundingClientRect();
    if (track) {
      // The last part of the section holds the finished terminal in place.
      const at = clamp(-track.top / ((track.height - vh) * 0.74));
      scene.open = still.matches || !frames ? at : scene.open + (at - scene.open) * (1 - Math.exp(-dt * 11));
      if (Math.abs(at - scene.open) < 0.0005) scene.open = at;
      frames++;
    }
    if (scene.title) {
      const t = clamp(scene.open * 3.2);
      scene.title.style.transform = t ? `translate3d(0,${(-t * 120).toFixed(1)}px,0)` : "";
      scene.title.style.opacity = (1 - t).toFixed(3);
      scene.title.style.visibility = t === 1 ? "hidden" : "";
    }

    bodyData.fill(0);
    turnData.fill(0);
    let n = 0;
    for (const [b, r] of places) {
      if (!r.width) continue;
      const p = b.pose(r, vw, vh);
      const turn = still.matches ? 0 : p.rot, scale = still.matches ? 1 : p.scale;
      const css = turn || p.x || p.y || scale !== 1 ? `translate3d(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px,0) rotate(${turn.toFixed(2)}deg) scale(${scale.toFixed(4)})` : "none";
      if (shown.get(b) !== css) {
        b.win.style.transform = css;
        shown.set(b, css);
      }
      const x = r.left + r.width / 2 + p.x, y = r.top + r.height / 2 + p.y, w = (r.width / 2) * scale, h = (r.height / 2) * scale;
      if (n >= MAX_BODIES || y + h < -250 || y - h > vh + 250) continue;
      bodyData.set([x, y, w, h], n * 4);
      turnData.set([Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180), p.glow], n * 3);
      n++;
    }
    coolData.fill(0);
    texts.slice(0, MAX_COOL).forEach((r, i) => coolData.set([r.left + r.width / 2, r.top + r.height / 2, r.width / 2, r.height / 2], i * 4));

    // Markets drift around home and lean towards the cursor.
    const fade = 1 - clamp(scene.open * 2.6), phone = vw < 768;
    const size = (heat: number) => (phone ? 40 : 66) + (phone ? 22 : 40) * heat;
    let wires = "";
    blobs.forEach((b, i) => {
      const [hx, hy] = HOMES[phone ? 1 : 0][i];
      let tx = hx * vw + Math.sin(time * 0.31 + i * 2.1) * 26, ty = hy * vh + Math.cos(time * 0.27 + i * 1.7) * 22;
      const dx = pointer.x - tx, dy = pointer.y - ty, near = pointer.seen ? Math.exp(-(dx * dx + dy * dy) / 42_000) : 0;
      tx += dx * near * 0.45;
      ty += dy * near * 0.45;
      if (!b.placed) Object.assign(b, { x: tx, y: ty, placed: true });
      b.vx = (b.vx + (tx - b.x) * 26 * dt) * Math.exp(-dt * 6.5);
      b.vy = (b.vy + (ty - b.y) * 26 * dt) * Math.exp(-dt * 6.5);
      b.x += b.vx * dt * 5;
      b.y += b.vy * dt * 5;
      const m = scene.markets[i];
      // 10% in a day is as hot as it gets.
      const target = m ? 0.5 + 0.95 * Math.sqrt(clamp(Math.abs(m.change) / 0.1)) : 0.5;
      b.heat += (target + near * 0.15 - b.heat) * Math.min(1, dt * 2.5);
      const radius = size(b.heat);
      const y = b.y - scene.open * vh * 0.5;
      blobData.set([b.x, y, radius, b.heat * fade], i * 4);
      if (!m) return;
      const half = radius * 0.62;
      m.box.style.transform = `translate3d(${(b.x - half).toFixed(1)}px,${(y - half).toFixed(1)}px,0)`;
      m.box.style.width = m.box.style.height = `${(half * 2).toFixed(1)}px`;
      m.box.style.opacity = fade.toFixed(3);
      const to = scene.markets[i + 1] && blobs[i + 1];
      if (!to) return;
      const ex = to.x - b.x, ey = to.y - b.y, reach = Math.max(Math.abs(ex), Math.abs(ey)) || 1;
      const out = half / reach, back = (size(to.heat) * 0.62) / reach;
      if (out + back < 1) wires += `M${(b.x + ex * out).toFixed(1)} ${(y + ey * out).toFixed(1)}L${(to.x - ex * back).toFixed(1)} ${(to.y - ey * back - scene.open * vh * 0.5).toFixed(1)}`;
    });
    if (scene.wires) {
      scene.wires.setAttribute("d", wires);
      scene.wires.style.opacity = fade.toFixed(3);
    }

    if (pointer.seen) {
      const speed = Math.hypot(pointer.x - pointer.px, pointer.y - pointer.py);
      if (speed > 0.5) stroke(pointer.px, pointer.py, pointer.x, pointer.y, 30 + Math.min(26, speed * 0.35), 0.5);
      else stroke(pointer.x, pointer.y, pointer.x, pointer.y, 30, dt * 1.1);
      [pointer.px, pointer.py] = [pointer.x, pointer.y];
    }
    cool(dt);

    if (!gl) return;
    gl.uniform2f(uniform("uSize"), vw, vh);
    gl.uniform1f(uniform("uDpr"), dpr);
    gl.uniform1f(uniform("uTime"), time);
    gl.uniform4fv(uniform("uBlob"), blobData);
    gl.uniform4fv(uniform("uBody"), bodyData);
    gl.uniform3fv(uniform("uBodyTurn"), turnData);
    gl.uniform4fv(uniform("uCool"), coolData);
    const on = mark && mark.top < vh && mark.bottom > 0;
    gl.uniform1f(uniform("uMarkOn"), on ? clamp((vh - mark.top) / (vh * 0.55)) : 0);
    if (on) gl.uniform4f(uniform("uMarkBox"), mark.left, mark.top, mark.width, mark.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  frame = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(frame);
    sized.disconnect();
    window.removeEventListener("pointermove", onPointer);
    window.removeEventListener("touchstart", onTouch);
    window.removeEventListener("touchmove", onTouch);
    window.removeEventListener("touchend", onLeave);
    document.documentElement.removeEventListener("pointerleave", onLeave);
  };
}

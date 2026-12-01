// Pinch, drag, double-tap and wheel zoom for the board, inside its own box, so the page
// itself never zooms and the bar on top stays put. Taps that don't move go to onTap.

export class View {
  constructor(viewport, world, { onTap, onDoubleTap = () => {}, maxScale = 6 }) {
    this.vp = viewport;
    this.world = world;
    this.onTap = onTap;
    this.onDoubleTap = onDoubleTap;
    this.maxScale = maxScale;
    this.s = 1;
    this.x = 0;
    this.y = 0;
    this.aspect = 1.5;
    this.pts = new Map(); // pointerId -> {x, y}
    this.gesture = null;
    this.lastTap = 0;

    viewport.addEventListener("pointerdown", (e) => this.down(e));
    viewport.addEventListener("pointermove", (e) => this.move(e));
    viewport.addEventListener("pointerup", (e) => this.up(e));
    viewport.addEventListener("pointercancel", (e) => this.up(e, true));
    viewport.addEventListener("wheel", (e) => this.wheel(e), { passive: false });
    new ResizeObserver(() => this.clamp(true)).observe(viewport);
  }

  // The world is laid out at the viewport's width; s scales it from there.
  get vw() {
    return this.vp.clientWidth;
  }
  get vh() {
    return this.vp.clientHeight;
  }
  get minScale() {
    return Math.min(1, this.vh / (this.vw * this.aspect));
  }

  reset(aspect) {
    this.aspect = aspect;
    this.world.style.width = `${this.vw}px`;
    this.world.style.height = `${this.vw * aspect}px`;
    // A tall joined board starts at the screen's width, at its top; others start whole.
    this.s = aspect > 2.2 ? 1 : this.minScale;
    this.x = this.y = 0;
    this.clamp(false);
  }

  apply(animate) {
    this.world.style.transition = animate ? "transform 0.3s ease" : "none";
    this.world.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.s})`;
  }

  clamp(animate = false) {
    if (!this.vw) return;
    this.world.style.width = `${this.vw}px`;
    this.world.style.height = `${this.vw * this.aspect}px`;
    this.s = Math.min(this.maxScale, Math.max(this.minScale, this.s));
    const W = this.vw * this.s;
    const H = this.vw * this.aspect * this.s;
    this.x = W <= this.vw ? (this.vw - W) / 2 : Math.min(0, Math.max(this.vw - W, this.x));
    this.y = H <= this.vh ? (this.vh - H) / 2 : Math.min(0, Math.max(this.vh - H, this.y));
    this.apply(animate);
  }

  // Zoom to scale s keeping the viewport point (px, py) still.
  zoomAt(s, px, py, animate = false) {
    s = Math.min(this.maxScale, Math.max(this.minScale, s));
    this.x = px - ((px - this.x) * s) / this.s;
    this.y = py - ((py - this.y) * s) / this.s;
    this.s = s;
    this.clamp(animate);
  }

  zoomBy(f) {
    this.zoomAt(this.s * f, this.vw / 2, this.vh / 2, true);
  }

  // Centre the view on a point given as fractions of the world (0 to 1), at scale s.
  focus(fx, fy, s) {
    this.s = Math.min(this.maxScale, Math.max(this.minScale, s));
    this.x = this.vw / 2 - fx * this.vw * this.s;
    this.y = this.vh / 2 - fy * this.vw * this.aspect * this.s;
    this.clamp(true);
  }

  local(e) {
    const r = this.vp.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  down(e) {
    this.vp.setPointerCapture(e.pointerId);
    this.pts.set(e.pointerId, this.local(e));
    if (this.pts.size === 1) {
      const p = this.local(e);
      this.gesture = { kind: "pan", sx: p.x, sy: p.y, ox: this.x, oy: this.y, moved: false, t: performance.now() };
    } else if (this.pts.size === 2) {
      const [a, b] = [...this.pts.values()];
      this.gesture = {
        kind: "pinch",
        d: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        mx: (a.x + b.x) / 2,
        my: (a.y + b.y) / 2,
        s: this.s,
        ox: this.x,
        oy: this.y,
        moved: true,
      };
    }
  }

  move(e) {
    if (!this.pts.has(e.pointerId)) return;
    this.pts.set(e.pointerId, this.local(e));
    const g = this.gesture;
    if (!g) return;
    if (g.kind === "pan") {
      const p = this.local(e);
      const dx = p.x - g.sx;
      const dy = p.y - g.sy;
      if (!g.moved && Math.hypot(dx, dy) < 8) return;
      g.moved = true;
      this.x = g.ox + dx;
      this.y = g.oy + dy;
      this.clamp(false);
    } else if (g.kind === "pinch" && this.pts.size >= 2) {
      const [a, b] = [...this.pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const s = Math.min(this.maxScale, Math.max(this.minScale, (g.s * d) / g.d));
      // The world point that was under the first midpoint stays under the fingers.
      this.x = mx - ((g.mx - g.ox) * s) / g.s;
      this.y = my - ((g.my - g.oy) * s) / g.s;
      this.s = s;
      this.clamp(false);
    }
  }

  up(e, cancelled = false) {
    if (!this.pts.has(e.pointerId)) return;
    this.pts.delete(e.pointerId);
    const g = this.gesture;
    if (this.pts.size === 1 && g?.kind === "pinch") {
      // One finger left after a pinch: carry on as a drag from where it is, never a tap.
      const p = [...this.pts.values()][0];
      this.gesture = { kind: "pan", sx: p.x, sy: p.y, ox: this.x, oy: this.y, moved: true };
      return;
    }
    if (this.pts.size) return;
    this.gesture = null;
    if (cancelled || !g || g.moved || g.kind !== "pan") return;
    const now = performance.now();
    const p = this.local(e);
    if (now - this.lastTap < 300 && Math.hypot(p.x - this.lastX, p.y - this.lastY) < 30) {
      // Double tap: zoom in, or back out to the whole board when already close.
      this.lastTap = 0;
      this.onDoubleTap(e);
      this.zoomAt(this.s > this.minScale * 2.2 ? this.minScale : this.s * 2.5, p.x, p.y, true);
      return;
    }
    this.lastTap = now;
    this.lastX = p.x;
    this.lastY = p.y;
    this.onTap(e);
  }

  wheel(e) {
    e.preventDefault();
    const p = this.local(e);
    this.zoomAt(this.s * Math.exp(-e.deltaY * 0.0015), p.x, p.y);
  }
}

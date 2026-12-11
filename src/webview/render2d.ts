import { DxfDoc, Primitive, aciColor } from './dxf';

export interface ViewInfo {
  scale: number;
  units: string;
  cursor: { x: number; y: number } | null;
}

const HIGHLIGHT = '#ffd54f';
const PICK_RADIUS = 6;

function isDark(): boolean {
  const cl = document.body.classList;
  if (cl.contains('vscode-light') || cl.contains('vscode-high-contrast-light')) {
    return false;
  }
  return true;
}

function niceStep(raw: number): number {
  const exponent = Math.floor(Math.log10(Math.max(raw, 1e-9)));
  const base = Math.pow(10, exponent);
  const norm = raw / base;
  const factor = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  return factor * base;
}

export class View2D {
  public readonly el: HTMLDivElement;
  public onPick?: (prim: Primitive | null) => void;
  public onViewChange?: (info: ViewInfo) => void;

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly empty: HTMLDivElement;
  private readonly resizeObserver: ResizeObserver;

  private doc: DxfDoc | null = null;
  private hiddenLayers = new Set<string>();
  private selectedId: number | null = null;
  private selectedLayer: string | null = null;
  private showGrid = true;

  private cx = 0;
  private cy = 0;
  private scale = 1;
  private cursor: { x: number; y: number } | null = null;

  private dragging = false;
  private dragMoved = false;
  private lastX = 0;
  private lastY = 0;
  private frame = 0;

  public constructor() {
    this.el = document.createElement('div');
    this.el.className = 'view view-2d';

    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d')!;
    this.el.appendChild(this.canvas);

    this.empty = document.createElement('div');
    this.empty.className = 'view-empty';
    this.empty.textContent = 'No drawable entities in this DXF file.';
    this.empty.hidden = true;
    this.el.appendChild(this.empty);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.el);

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointerleave', this.onPointerLeave);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('dblclick', () => this.fit());

    this.resize();
  }

  /* ----------------------------------------------------------- public API */

  public setModel(doc: DxfDoc | null): void {
    this.doc = doc;
    this.selectedId = null;
    this.selectedLayer = null;
    this.hiddenLayers.clear();

    if (!doc || doc.prims.length === 0) {
      this.empty.hidden = false;
      this.render();
      return;
    }
    this.empty.hidden = true;
    this.fit();
  }

  public setGrid(visible: boolean): void {
    this.showGrid = visible;
    this.render();
  }

  public isGridVisible(): boolean {
    return this.showGrid;
  }

  public setLayerVisible(name: string, visible: boolean): void {
    if (visible) {
      this.hiddenLayers.delete(name);
    } else {
      this.hiddenLayers.add(name);
    }
    this.render();
  }

  public setLayerSelection(name: string | null): void {
    this.selectedLayer = name;
    this.selectedId = null;
    this.render();
  }

  public setSelection(id: number | null): void {
    this.selectedId = id;
    this.selectedLayer = null;
    this.render();
  }

  public focusOn(prim: Primitive): void {
    const rect = this.el.getBoundingClientRect();
    if (prim.pts.length === 0) {
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of prim.pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (prim.kind === 'text') {
      const height = prim.height ?? 2.5;
      maxX = minX + height * 0.62 * Math.max(prim.text?.length ?? 1, 1);
      minY = Math.max(minY - height, minY);
    }

    const spanX = Math.max(maxX - minX, 1e-9);
    const spanY = Math.max(maxY - minY, 1e-9);
    const currentScale = this.scale;
    const targetScale = Math.min((rect.width * 0.6) / spanX, (rect.height * 0.6) / spanY);
    this.scale = Math.min(Math.max(targetScale, currentScale), currentScale * 25);
    this.cx = (minX + maxX) / 2;
    this.cy = (minY + maxY) / 2;
    this.render();
    this.emitViewInfo();
  }

  public fit(): void {
    if (!this.doc || this.doc.prims.length === 0) {
      this.render();
      return;
    }
    const { minX, minY, maxX, maxY } = this.doc.bounds;
    const rect = this.el.getBoundingClientRect();
    const width = Math.max(maxX - minX, 1e-6);
    const height = Math.max(maxY - minY, 1e-6);
    const pad = 0.92;
    const sx = (rect.width * pad) / width;
    const sy = (rect.height * pad) / height;
    this.scale = Math.max(Math.min(sx, sy), 1e-9);
    this.cx = (minX + maxX) / 2;
    this.cy = (minY + maxY) / 2;
    this.render();
  }

  public refresh(): void {
    this.resize();
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  }

  /* ------------------------------------------------------------ transform */

  private toScreen(x: number, y: number): { x: number; y: number } {
    const rect = this.el.getBoundingClientRect();
    return {
      x: (x - this.cx) * this.scale + rect.width / 2,
      y: rect.height / 2 - (y - this.cy) * this.scale,
    };
  }

  private toWorld(sx: number, sy: number): { x: number; y: number } {
    const rect = this.el.getBoundingClientRect();
    return {
      x: (sx - rect.width / 2) / this.scale + this.cx,
      y: -(sy - rect.height / 2) / this.scale + this.cy,
    };
  }

  /* --------------------------------------------------------------- events */

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }
    this.dragging = true;
    this.dragMoved = false;
    this.lastX = event.clientX;
    this.lastY = event.clientY;
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.style.cursor = 'grabbing';
  };

  private onPointerMove = (event: PointerEvent): void => {
    const rect = this.el.getBoundingClientRect();
    this.cursor = this.toWorld(event.clientX - rect.left, event.clientY - rect.top);

    if (this.dragging) {
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 2) {
        this.dragMoved = true;
      }
      this.lastX = event.clientX;
      this.lastY = event.clientY;
      this.cx -= dx / this.scale;
      this.cy += dy / this.scale;
      this.render();
    }

    this.emitViewInfo();
  };

  private onPointerUp = (event: PointerEvent): void => {
    this.dragging = false;
    this.canvas.style.cursor = 'grab';
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (!this.dragMoved && this.doc) {
      const rect = this.el.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      this.onPick?.(this.pick(sx, sy));
    }
  };

  private onPointerLeave = (): void => {
    this.cursor = null;
    this.emitViewInfo();
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const rect = this.el.getBoundingClientRect();
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    const before = this.toWorld(sx, sy);
    const factor = Math.exp(-event.deltaY * 0.0015);
    this.scale = Math.min(Math.max(this.scale * factor, 1e-12), 1e9);
    const after = this.toWorld(sx, sy);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
    this.render();
    this.emitViewInfo();
  };

  private emitViewInfo(): void {
    this.onViewChange?.({
      scale: this.scale,
      units: this.doc?.units ?? '',
      cursor: this.cursor,
    });
  }

  /* ------------------------------------------------------------- picking */

  private pick(sx: number, sy: number): Primitive | null {
    if (!this.doc) {
      return null;
    }
    const threshold = PICK_RADIUS;
    for (let i = this.doc.prims.length - 1; i >= 0; i--) {
      const prim = this.doc.prims[i];
      if (this.hiddenLayers.has(prim.layer)) {
        continue;
      }
      if (this.hit(prim, sx, sy, threshold)) {
        return prim;
      }
    }
    return null;
  }

  private hit(prim: Primitive, sx: number, sy: number, threshold: number): boolean {
    if (prim.kind === 'text') {
      const p = prim.pts[0];
      if (!p || !prim.text) {
        return false;
      }
      const origin = this.toScreen(p.x, p.y);
      const size = Math.max((prim.height ?? 2.5) * this.scale, 6);
      const width = size * 0.62 * prim.text.length;
      const left = Math.min(origin.x, origin.x + width);
      const right = Math.max(origin.x, origin.x + width);
      const top = Math.min(origin.y, origin.y - size);
      const bottom = Math.max(origin.y, origin.y - size);
      return sx >= left - 3 && sx <= right + 3 && sy >= top - 3 && sy <= bottom + 3;
    }

    const screen = prim.pts.map((p) => this.toScreen(p.x, p.y));
    const count = prim.closed ? screen.length : screen.length - 1;
    for (let i = 0; i < count; i++) {
      const a = screen[i];
      const b = screen[(i + 1) % screen.length];
      if (distanceToSegment(sx, sy, a.x, a.y, b.x, b.y) <= threshold) {
        return true;
      }
    }
    return false;
  }

  /* ------------------------------------------------------------- rendering */

  private resize(): void {
    const rect = this.el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) {
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.canvas.style.width = `${rect.width}px`;
    this.canvas.style.height = `${rect.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  private render(): void {
    if (this.frame) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const rect = this.el.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const dark = isDark();
    const ctx = this.ctx;

    ctx.clearRect(0, 0, width, height);
    if (!this.doc || this.doc.prims.length === 0) {
      return;
    }

    if (this.showGrid) {
      this.drawGrid(ctx, width, height, dark);
    }

    const strokePaths = new Map<string, Path2D>();
    const fillJobs: Array<{ prim: Primitive; path: Path2D; color: string }> = [];
    const textJobs: Array<{ prim: Primitive; x: number; y: number; size: number; color: string }> = [];

    for (const prim of this.doc.prims) {
      if (this.hiddenLayers.has(prim.layer)) {
        continue;
      }
      const layer = this.doc.layers.find((l) => l.name === prim.layer);
      const aci = prim.color && prim.color !== 0 ? Math.abs(prim.color) : layer?.color ?? 7;
      const color = aciColor(aci, dark);

      if (prim.kind === 'text') {
        const p = prim.pts[0];
        if (!p || !prim.text) {
          continue;
        }
        const size = (prim.height ?? 2.5) * this.scale;
        if (size < 4) {
          continue;
        }
        const screen = this.toScreen(p.x, p.y);
        textJobs.push({ prim, x: screen.x, y: screen.y, size, color });
        continue;
      }

      if (prim.kind === 'point') {
        const p = prim.pts[0];
        if (!p) {
          continue;
        }
        const s = this.toScreen(p.x, p.y);
        const path = this.pathFor(strokePaths, color);
        const arm = 2.5;
        path.moveTo(s.x - arm, s.y);
        path.lineTo(s.x + arm, s.y);
        path.moveTo(s.x, s.y - arm);
        path.lineTo(s.x, s.y + arm);
        continue;
      }

      if (prim.pts.length < 2) {
        continue;
      }

      const path = new Path2D();
      for (let i = 0; i < prim.pts.length; i++) {
        const s = this.toScreen(prim.pts[i].x, prim.pts[i].y);
        if (i === 0) {
          path.moveTo(s.x, s.y);
        } else {
          path.lineTo(s.x, s.y);
        }
      }
      if (prim.closed) {
        path.closePath();
      }

      if (prim.fill && prim.pts.length >= 3) {
        fillJobs.push({ prim, path, color });
      } else {
        this.pathFor(strokePaths, color).addPath(path);
      }
    }

    // Fills first so outlines stay crisp.
    for (const job of fillJobs) {
      ctx.save();
      ctx.globalAlpha = job.prim.kind === 'hatch' ? 0.22 : 0.75;
      ctx.fillStyle = job.color;
      ctx.fill(job.path, 'evenodd');
      ctx.restore();
    }

    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, path] of strokePaths) {
      ctx.strokeStyle = color;
      ctx.stroke(path);
    }

    // Text.
    for (const job of textJobs) {
      const rotation = job.prim.rotation ?? 0;
      ctx.save();
      ctx.translate(job.x, job.y);
      if (rotation) {
        ctx.rotate(-rotation);
      }
      ctx.fillStyle = job.color;
      ctx.font = `${job.size.toFixed(1)}px "Segoe UI", system-ui, sans-serif`;
      ctx.textBaseline = 'alphabetic';
      const lines = (job.prim.text ?? '').split('\n');
      lines.forEach((line, index) => {
        ctx.fillText(line, 0, -index * job.size * 1.2);
      });
      ctx.restore();
    }

    this.drawSelection(ctx);
    this.drawScaleBar(ctx, width, height, dark);
  }

  private pathFor(paths: Map<string, Path2D>, color: string): Path2D {
    let path = paths.get(color);
    if (!path) {
      path = new Path2D();
      paths.set(color, path);
    }
    return path;
  }

  private drawSelection(ctx: CanvasRenderingContext2D): void {
    if (!this.doc) {
      return;
    }
    ctx.save();
    ctx.strokeStyle = HIGHLIGHT;
    ctx.fillStyle = HIGHLIGHT;
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.95;

    const drawPrim = (prim: Primitive, alpha: number): void => {
      ctx.globalAlpha = alpha;
      if (prim.kind === 'text') {
        const p = prim.pts[0];
        if (p) {
          const s = this.toScreen(p.x, p.y);
          const size = Math.max((prim.height ?? 2.5) * this.scale, 6);
          ctx.fillRect(s.x - 1, s.y - size, Math.max(size * 0.62, 8), size * 1.1);
        }
        return;
      }
      ctx.beginPath();
      for (let i = 0; i < prim.pts.length; i++) {
        const s = this.toScreen(prim.pts[i].x, prim.pts[i].y);
        if (i === 0) {
          ctx.moveTo(s.x, s.y);
        } else {
          ctx.lineTo(s.x, s.y);
        }
      }
      if (prim.closed) {
        ctx.closePath();
      }
      ctx.stroke();
      if (prim.fill) {
        ctx.globalAlpha = 0.18;
        ctx.fill();
      }
    };

    if (this.selectedId !== null) {
      const prim = this.doc.prims.find((p) => p.id === this.selectedId);
      if (prim) {
        drawPrim(prim, 0.95);
      }
    } else if (this.selectedLayer) {
      const layer = this.selectedLayer;
      for (const prim of this.doc.prims) {
        if (prim.layer === layer && !this.hiddenLayers.has(layer)) {
          drawPrim(prim, 0.75);
        }
      }
    }
    ctx.restore();
  }

  private drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, dark: boolean): void {
    const step = niceStep(70 / this.scale);
    if (!Number.isFinite(step) || step <= 0) {
      return;
    }
    const topLeft = this.toWorld(0, 0);
    const bottomRight = this.toWorld(width, height);
    const minX = Math.min(topLeft.x, bottomRight.x);
    const maxX = Math.max(topLeft.x, bottomRight.x);
    const minY = Math.min(topLeft.y, bottomRight.y);
    const maxY = Math.max(topLeft.y, bottomRight.y);

    const startX = Math.floor(minX / step) * step;
    const startY = Math.floor(minY / step) * step;
    const columns = Math.ceil((maxX - startX) / step) + 1;
    const rows = Math.ceil((maxY - startY) / step) + 1;
    if (columns > 400 || rows > 400) {
      return;
    }

    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)';
    ctx.beginPath();
    for (let i = 0; i < columns; i++) {
      const x = startX + i * step;
      const s = this.toScreen(x, 0).x;
      ctx.moveTo(s, 0);
      ctx.lineTo(s, height);
    }
    for (let j = 0; j < rows; j++) {
      const y = startY + j * step;
      const s = this.toScreen(0, y).y;
      ctx.moveTo(0, s);
      ctx.lineTo(width, s);
    }
    ctx.stroke();

    // Axes.
    const origin = this.toScreen(0, 0);
    ctx.strokeStyle = dark ? 'rgba(120,200,255,0.35)' : 'rgba(10,110,190,0.35)';
    ctx.beginPath();
    if (origin.x >= 0 && origin.x <= width) {
      ctx.moveTo(origin.x, 0);
      ctx.lineTo(origin.x, height);
    }
    if (origin.y >= 0 && origin.y <= height) {
      ctx.moveTo(0, origin.y);
      ctx.lineTo(width, origin.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawScaleBar(ctx: CanvasRenderingContext2D, width: number, height: number, dark: boolean): void {
    const targetPx = 120;
    const world = targetPx / this.scale;
    const step = niceStep(world);
    const px = step * this.scale;
    if (!Number.isFinite(px) || px < 20 || px > width - 60) {
      return;
    }

    const x = 16;
    const y = height - 22;
    ctx.save();
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.55)';
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + px, y);
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y + 4);
    ctx.moveTo(x + px, y - 4);
    ctx.lineTo(x + px, y + 4);
    ctx.stroke();
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    const label = `${formatLength(step)}${this.doc?.units ? ` ${shortUnit(this.doc.units)}` : ''}`;
    ctx.fillText(label, x, y - 8);
    ctx.restore();
  }
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lengthSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function formatLength(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  if (abs >= 1) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function shortUnit(units: string): string {
  const map: Record<string, string> = {
    millimetres: 'mm',
    centimetres: 'cm',
    metres: 'm',
    kilometres: 'km',
    inches: 'in',
    feet: 'ft',
    miles: 'mi',
    yards: 'yd',
  };
  return map[units] ?? '';
}

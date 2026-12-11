/**
 * Minimal ASCII DXF reader.
 *
 * DXF is a tagged format: every record is a pair of lines — an integer group
 * code and a value. Entities live inside sections (`HEADER`, `TABLES`,
 * `BLOCKS`, `ENTITIES`). This module flattens the file into drawable
 * polylines (arcs, circles and ellipses are tessellated) so the renderer only
 * has to transform points.
 *
 * Binary DXF is not supported (AutoCAD and every CAD tool can export ASCII).
 */

export interface Pt {
  x: number;
  y: number;
  z: number;
}

export type PrimKind =
  | 'line'
  | 'polyline'
  | 'circle'
  | 'arc'
  | 'ellipse'
  | 'spline'
  | 'text'
  | 'point'
  | 'solid'
  | 'face3d'
  | 'hatch';

export interface Primitive {
  id: number;
  kind: PrimKind;
  layer: string;
  /** ACI colour override; 0 means "use the layer colour". */
  color: number;
  pts: Pt[];
  closed: boolean;
  fill: boolean;
  text?: string;
  height?: number;
  rotation?: number;
  /** Block name for entities that came from a block (dimensions, symbols). */
  source?: string;
}

export interface DxfLayer {
  name: string;
  color: number;
  off: boolean;
  frozen: boolean;
  lineType: string;
  count: number;
}

export interface DxfBlock {
  name: string;
  count: number;
}

export interface DxfDoc {
  fileName: string;
  version: string;
  units: string;
  layers: DxfLayer[];
  blocks: DxfBlock[];
  prims: Primitive[];
  counts: Record<string, number>;
  unsupported: Record<string, number>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  warnings: string[];
  /** Number of raw entities in the ENTITIES section. */
  entityCount: number;
}

type Group = [number, string];

interface Raw {
  section: string;
  type: string;
  groups: Group[];
}

const MAX_BLOCK_DEPTH = 8;
const MAX_PRIMS = 400000;

/* --------------------------------------------------------------- colours */

const FIXED_ACI: Record<number, string> = {
  1: '#ff3b30',
  2: '#ffd60a',
  3: '#32d74b',
  4: '#40e0d0',
  5: '#3d7bff',
  6: '#ff4fd8',
  7: '#e6edf3',
  8: '#8b949e',
  9: '#c9d1d9',
  250: '#2b2b2b',
  251: '#4d4d4d',
  252: '#6f6f6f',
  253: '#999999',
  254: '#c4c4c4',
  255: '#ffffff',
};

/**
 * Approximate the AutoCAD Color Index palette. Indices 10–249 follow 24 hues
 * with 10 brightness steps, which is how AutoCAD arranges its palette.
 */
export function aciColor(index: number, dark: boolean): string {
  if (index === 7) {
    return dark ? '#e6edf3' : '#1f2328';
  }
  const fixed = FIXED_ACI[index];
  if (fixed) {
    return fixed;
  }
  if (index >= 10 && index <= 249) {
    const hue = ((index - 10) % 24) * 15;
    const level = Math.floor((index - 10) / 24);
    const light = dark ? 72 - level * 4 : 42 + level * 4;
    const sat = 78 - Math.abs(level - 4) * 6;
    return `hsl(${hue} ${sat}% ${Math.max(24, Math.min(88, light))}%)`;
  }
  return dark ? '#8b949e' : '#57606a';
}

/* ---------------------------------------------------------------- parsing */

function toGroups(text: string): Group[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Group[] = [];
  let i = 0;
  while (i + 1 < lines.length) {
    const codeText = lines[i].trim();
    const code = Number(codeText);
    if (codeText === '') {
      i++;
      continue;
    }
    if (!Number.isFinite(code)) {
      i++;
      continue;
    }
    out.push([code, lines[i + 1]]);
    i += 2;
  }
  return out;
}

function toRaws(groups: Group[]): Raw[] {
  const raws: Raw[] = [];
  let section = '';
  let current: Raw | null = null;

  const flush = () => {
    if (!current) {
      return;
    }
    if (current.type === 'SECTION') {
      const name = current.groups.find(([code]) => code === 2)?.[1] ?? '';
      section = name.trim().toUpperCase();
    } else if (current.type === 'ENDSEC') {
      section = '';
    } else {
      raws.push({ ...current, section });
    }
    current = null;
  };

  for (const group of groups) {
    if (group[0] === 0) {
      flush();
      current = { section, type: group[1].trim().toUpperCase(), groups: [] };
    } else if (current) {
      current.groups.push(group);
    }
  }
  flush();
  return raws;
}

function gv(raw: Raw, code: number): string | undefined {
  for (const [c, v] of raw.groups) {
    if (c === code) {
      return v;
    }
  }
  return undefined;
}

function gvs(raw: Raw, code: number): string[] {
  return raw.groups.filter(([c]) => c === code).map(([, v]) => v);
}

function gnum(raw: Raw, code: number, fallback = 0): number {
  const value = gv(raw, code);
  if (value === undefined) {
    return fallback;
  }
  const n = Number(value.trim());
  return Number.isFinite(n) ? n : fallback;
}

function gflag(raw: Raw, code: number): number {
  return Math.trunc(gnum(raw, code, 0));
}

/* -------------------------------------------------------------- geometry */

function pt(x: number, y: number, z = 0): Pt {
  return { x, y, z };
}

function tessCircle(cx: number, cy: number, r: number, z: number, segments = 64): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    out.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a), z));
  }
  return out;
}

function tessArc(cx: number, cy: number, r: number, a0: number, a1: number, z: number): Pt[] {
  let start = a0;
  let end = a1;
  while (end < start) {
    end += Math.PI * 2;
  }
  const sweep = Math.min(end - start, Math.PI * 2);
  const segments = Math.max(6, Math.ceil((sweep / (Math.PI * 2)) * 64));
  const out: Pt[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = start + (sweep * i) / segments;
    out.push(pt(cx + r * Math.cos(a), cy + r * Math.sin(a), z));
  }
  return out;
}

/** Convert a polyline bulge (tan of a quarter of the arc angle) to points. */
function bulgePoints(a: Pt, b: Pt, bulge: number): Pt[] {
  if (!bulge || Math.abs(bulge) < 1e-9) {
    return [b];
  }
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) {
    return [b];
  }

  const theta = 4 * Math.atan(bulge);
  const radius = Math.abs(chord / (2 * Math.sin(theta / 2)));
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  const offset = (chord * (1 - bulge * bulge)) / (4 * bulge);
  const cx = midX + (-dy / chord) * offset;
  const cy = midY + (dx / chord) * offset;

  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const steps = Math.max(6, Math.ceil(Math.abs(theta) / (Math.PI / 32)));
  const out: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    const ang = a0 + (theta * i) / steps;
    out.push(pt(cx + radius * Math.cos(ang), cy + radius * Math.sin(ang), a.z + ((b.z - a.z) * i) / steps));
  }
  out[out.length - 1] = b;
  return out;
}

/** Catmull–Rom through the given points; used for splines without fit data. */
function smoothThrough(points: Pt[], segmentsPerSpan = 8): Pt[] {
  if (points.length < 3) {
    return points;
  }
  const out: Pt[] = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    for (let s = 1; s <= segmentsPerSpan; s++) {
      const t = s / segmentsPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push(
        pt(
          0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
          0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
        ),
      );
    }
  }
  return out;
}

/* -------------------------------------------------------------- transform */

interface Xform {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
  tz: number;
  sz: number;
}

const IDENTITY: Xform = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0, tz: 0, sz: 1 };

function applyXf(xf: Xform, p: Pt): Pt {
  return {
    x: xf.a * p.x + xf.c * p.y + xf.tx,
    y: xf.b * p.x + xf.d * p.y + xf.ty,
    z: p.z * xf.sz + xf.tz,
  };
}

/** Compose: result = parent ∘ child. */
function compose(parent: Xform, child: Xform): Xform {
  return {
    a: parent.a * child.a + parent.c * child.b,
    b: parent.b * child.a + parent.d * child.b,
    c: parent.a * child.c + parent.c * child.d,
    d: parent.b * child.c + parent.d * child.d,
    tx: parent.a * child.tx + parent.c * child.ty + parent.tx,
    ty: parent.b * child.tx + parent.d * child.ty + parent.ty,
    tz: child.tz * parent.sz + parent.tz,
    sz: parent.sz * child.sz,
  };
}

function insertXform(raw: Raw): Xform {
  const sx = gnum(raw, 41, 1) || 1;
  const sy = gnum(raw, 42, 1) || 1;
  const rotation = (gnum(raw, 50, 0) * Math.PI) / 180;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  return {
    a: cos * sx,
    b: sin * sx,
    c: -sin * sy,
    d: cos * sy,
    tx: gnum(raw, 10, 0),
    ty: gnum(raw, 20, 0),
    tz: gnum(raw, 30, 0),
    sz: gnum(raw, 43, 1) || 1,
  };
}

/* ------------------------------------------------------------ conversion */

function stripMtext(value: string): string {
  return value
    .replace(/\\P/gi, '\n')
    .replace(/\\[AaCcFfHhQqTtWw][^;\\]*;/g, '')
    .replace(/\\S([^;]*);/g, (_m, frac: string) => frac.replace(/[\^#]/g, '/'))
    .replace(/[{}]/g, '')
    .replace(/\\\\/g, '\\');
}

function polylineFromRaw(raw: Raw, id: number): Primitive | null {
  const pts: Pt[] = [];
  const bulges: Array<[number, number]> = [];
  let current: Pt | null = null;

  for (const [code, value] of raw.groups) {
    if (code === 10) {
      current = pt(Number(value) || 0, 0, 0);
      pts.push(current);
    } else if (code === 20 && current) {
      current.y = Number(value) || 0;
    } else if (code === 30 && current) {
      current.z = Number(value) || 0;
    } else if (code === 42 && current) {
      bulges.push([pts.length - 1, Number(value) || 0]);
    }
  }
  if (pts.length < 2) {
    return null;
  }
  const flag = gflag(raw, 70);

  // Expand bulges into arc segments.
  const expanded: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const bulge = bulges.find(([index]) => index === i - 1)?.[1] ?? 0;
    expanded.push(...bulgePoints(pts[i - 1], pts[i], bulge));
  }
  if (flag & 1) {
    const lastBulge = bulges.find(([index]) => index === pts.length - 1)?.[1] ?? 0;
    if (lastBulge) {
      expanded.push(...bulgePoints(pts[pts.length - 1], pts[0], lastBulge));
    }
  }
  return {
    id,
    kind: 'polyline',
    layer: (gv(raw, 8) ?? '0').trim(),
    color: gflag(raw, 62),
    pts: expanded,
    closed: (flag & 1) !== 0,
    fill: false,
  };
}

function ellipsePoints(raw: Raw): Pt[] {
  const cx = gnum(raw, 10);
  const cy = gnum(raw, 20);
  const cz = gnum(raw, 30);
  const mx = gnum(raw, 11, 1);
  const my = gnum(raw, 21, 0);
  const ratio = gnum(raw, 40, 1) || 1;
  let t0 = gnum(raw, 41, 0);
  let t1 = gnum(raw, 42, Math.PI * 2);
  while (t1 <= t0) {
    t1 += Math.PI * 2;
  }
  const nx = -my * ratio;
  const ny = mx * ratio;
  const steps = Math.max(16, Math.ceil(((t1 - t0) / (Math.PI * 2)) * 96));
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = t0 + ((t1 - t0) * i) / steps;
    out.push(pt(cx + mx * Math.cos(t) + nx * Math.sin(t), cy + my * Math.cos(t) + ny * Math.sin(t), cz));
  }
  return out;
}

function splinePoints(raw: Raw): Pt[] {
  const fit = collectPairs(raw, 11, 21, 31);
  if (fit.length >= 2) {
    return smoothThrough(fit, 6);
  }
  const control = collectPairs(raw, 10, 20, 30);
  if (control.length >= 2) {
    return smoothThrough(control, 6);
  }
  return [];
}

function collectPairs(raw: Raw, xCode: number, yCode: number, zCode: number): Pt[] {
  const out: Pt[] = [];
  let pending: Pt | null = null;
  for (const [code, value] of raw.groups) {
    if (code === xCode) {
      if (pending) {
        out.push(pending);
      }
      pending = pt(Number(value) || 0, 0, 0);
    } else if (code === yCode && pending) {
      pending.y = Number(value) || 0;
    } else if (code === zCode && pending) {
      pending.z = Number(value) || 0;
    }
  }
  if (pending) {
    out.push(pending);
  }
  return out;
}

function fillQuadPoints(raw: Raw): Pt[] {
  const p: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const x = gnum(raw, 10 + i);
    const y = gnum(raw, 20 + i);
    const z = gnum(raw, 30 + i);
    p.push(pt(x, y, z));
  }
  return p;
}

function solidsPoints(raw: Raw): Pt[] {
  const p = fillQuadPoints(raw);
  // DXF SOLID stores corners 3 and 4 swapped.
  if (p[2].x === p[3].x && p[2].y === p[3].y) {
    return [p[0], p[1], p[3]];
  }
  return [p[0], p[1], p[3], p[2]];
}

function hatchPoints(raw: Raw): Pt[] {
  const pts = collectPairs(raw, 10, 20, 30);
  return pts.length >= 3 ? pts : [];
}

function textValue(raw: Raw): string {
  const chunks = [...gvs(raw, 1), ...gvs(raw, 3)];
  return chunks.join('');
}

/* ----------------------------------------------------------------- public */

export function parseDxf(text: string, fileName = ''): DxfDoc {
  const warnings: string[] = [];
  const doc: DxfDoc = {
    fileName,
    version: '',
    units: '',
    layers: [],
    blocks: [],
    prims: [],
    counts: {},
    unsupported: {},
    bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
    warnings,
    entityCount: 0,
  };

  if (text.startsWith('AutoCAD Binary DXF')) {
    warnings.push('This is a binary DXF file. Re-save it as "ASCII DXF" in your CAD application.');
    return doc;
  }

  const groups = toGroups(text);
  if (groups.length === 0) {
    warnings.push('The file does not contain any DXF records.');
    return doc;
  }

  // Header values.
  let headerVar = '';
  for (const [code, value] of groups) {
    if (code === 9) {
      headerVar = value.trim().toUpperCase();
    } else if (code === 1 && headerVar === '$ACADVER') {
      doc.version = value.trim();
    } else if (code === 70 && headerVar === '$INSUNITS') {
      const units = Number(value);
      doc.units = unitName(units);
    }
  }

  const raws = toRaws(groups);
  const layerMap = new Map<string, DxfLayer>();
  const blockMap = new Map<string, Raw[]>();
  const blockBase = new Map<string, Pt>();
  const entityRaws: Raw[] = [];

  let currentBlock: string | null = null;

  const ensureLayer = (name: string): DxfLayer => {
    const key = name || '0';
    let layer = layerMap.get(key);
    if (!layer) {
      layer = { name: key, color: 7, off: false, frozen: false, lineType: '', count: 0 };
      layerMap.set(key, layer);
    }
    return layer;
  };

  for (const raw of raws) {
    if (raw.section === 'TABLES' && raw.type === 'LAYER') {
      const name = (gv(raw, 2) ?? '0').trim();
      const layer = ensureLayer(name);
      const color = gflag(raw, 62);
      layer.off = color < 0;
      layer.color = Math.abs(color) || 7;
      const flags = gflag(raw, 70);
      layer.frozen = (flags & 1) !== 0;
      layer.lineType = (gv(raw, 6) ?? '').trim();
      continue;
    }

    if (raw.section === 'BLOCKS') {
      if (raw.type === 'BLOCK') {
        currentBlock = (gv(raw, 2) ?? gv(raw, 3) ?? '').trim();
        if (currentBlock) {
          blockMap.set(currentBlock, []);
          blockBase.set(currentBlock, pt(gnum(raw, 10), gnum(raw, 20), gnum(raw, 30)));
        }
      } else if (raw.type === 'ENDBLK') {
        currentBlock = null;
      } else if (currentBlock) {
        blockMap.get(currentBlock)?.push(raw);
      }
      continue;
    }

    if (raw.section === 'ENTITIES') {
      entityRaws.push(raw);
    }
  }

  doc.entityCount = entityRaws.length;

  // Expand entities (and blocks) into primitives.
  let nextId = 1;

  const pushPrim = (prim: Primitive | null, xf: Xform, source?: string) => {
    if (!prim || doc.prims.length >= MAX_PRIMS) {
      return;
    }
    prim.id = nextId++;
    if (xf !== IDENTITY) {
      prim.pts = prim.pts.map((p) => applyXf(xf, p));
      const scale = Math.hypot(xf.a, xf.b);
      if (prim.height) {
        prim.height *= scale;
      }
    }
    if (source) {
      prim.source = source;
    }
    ensureLayer(prim.layer).count++;
    doc.prims.push(prim);
  };

  const expand = (list: Raw[], xf: Xform, depth: number, source?: string) => {
    for (let i = 0; i < list.length; i++) {
      const raw = list[i];

      if (raw.type === 'INSERT') {
        const name = (gv(raw, 2) ?? '').trim();
        const children = blockMap.get(name);
        if (children && depth < MAX_BLOCK_DEPTH) {
          expand(children, compose(xf, insertXform(raw)), depth + 1, source ? `${source}/${name}` : name);
        }
        continue;
      }

      if (raw.type === 'DIMENSION') {
        const name = (gv(raw, 2) ?? '').trim();
        const children = name ? blockMap.get(name) : undefined;
        if (children && depth < MAX_BLOCK_DEPTH) {
          // Dimension block geometry is normally already in world coordinates.
          expand(children, xf, depth + 1, source ? `${source}/${name}` : name);
        }
        continue;
      }

      if (raw.type === 'POLYLINE') {
        const flags = gflag(raw, 70);
        const vertices: Pt[] = [];
        const bulges: Array<[number, number]> = [];
        let j = i + 1;
        for (; j < list.length && list[j].type !== 'SEQEND'; j++) {
          if (list[j].type !== 'VERTEX') {
            continue;
          }
          const vx = gnum(list[j], 10);
          const vy = gnum(list[j], 20);
          const vz = gnum(list[j], 30);
          bulges.push([vertices.length, gnum(list[j], 42)]);
          vertices.push(pt(vx, vy, vz));
        }
        if (vertices.length >= 2) {
          const expanded: Pt[] = [vertices[0]];
          for (let v = 1; v < vertices.length; v++) {
            const bulge = bulges.find(([index]) => index === v - 1)?.[1] ?? 0;
            expanded.push(...bulgePoints(vertices[v - 1], vertices[v], bulge));
          }
          pushPrim(
            {
              id: 0,
              kind: 'polyline',
              layer: (gv(raw, 8) ?? '0').trim(),
              color: gflag(raw, 62),
              pts: expanded,
              closed: (flags & 1) !== 0,
              fill: false,
            },
            xf,
            source,
          );
        }
        i = j;
        continue;
      }

      const prim = toPrimitive(raw);
      if (prim === 'unsupported') {
        const type = raw.type;
        doc.unsupported[type] = (doc.unsupported[type] ?? 0) + 1;
        continue;
      }
      pushPrim(prim, xf, source);
    }
  };

  expand(entityRaws, IDENTITY, 0);

  // Fill in layers that only appear on entities.
  for (const prim of doc.prims) {
    ensureLayer(prim.layer);
  }

  doc.layers = [...layerMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  doc.blocks = [...blockMap.entries()]
    .map(([name, list]) => ({ name, count: list.length }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));

  // Bounds and type counts.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const prim of doc.prims) {
    doc.counts[prim.kind] = (doc.counts[prim.kind] ?? 0) + 1;
    for (const p of prim.pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    if (prim.kind === 'text' && prim.text && prim.pts[0]) {
      const width = (prim.height ?? 2.5) * 0.6 * prim.text.length;
      maxX = Math.max(maxX, prim.pts[0].x + width);
      minY = Math.min(minY, prim.pts[0].y - (prim.height ?? 2.5));
    }
  }
  if (Number.isFinite(minX)) {
    doc.bounds = { minX, minY, maxX, maxY };
  }

  if (doc.prims.length === 0) {
    warnings.push('No drawable entities were found in the ENTITIES section.');
  }
  if (doc.prims.length >= MAX_PRIMS) {
    warnings.push(`Drawing truncated at ${MAX_PRIMS.toLocaleString('en-US')} entities.`);
  }
  const unsupportedTypes = Object.keys(doc.unsupported);
  if (unsupportedTypes.length > 0) {
    warnings.push(
      `Skipped unsupported entities: ${unsupportedTypes
        .map((type) => `${type} (${doc.unsupported[type]})`)
        .join(', ')}.`,
    );
  }

  return doc;
}

function unitName(code: number): string {
  const names: Record<number, string> = {
    0: 'unitless',
    1: 'inches',
    2: 'feet',
    3: 'miles',
    4: 'millimetres',
    5: 'centimetres',
    6: 'metres',
    7: 'kilometres',
    8: 'microinches',
    9: 'mils',
    10: 'yards',
    11: 'ångström',
    12: 'nanometres',
    13: 'microns',
    14: 'decimetres',
    15: 'decametres',
    16: 'hectometres',
    17: 'gigametres',
    18: 'astronomical units',
    19: 'light years',
    20: 'parsecs',
  };
  return names[code] ?? '';
}

function toPrimitive(raw: Raw): Primitive | 'unsupported' {
  const layer = (gv(raw, 8) ?? '0').trim();
  const color = gflag(raw, 62);
  const base = { id: 0, layer, color, closed: false, fill: false, pts: [] as Pt[] };

  switch (raw.type) {
    case 'LINE':
      return {
        ...base,
        kind: 'line',
        pts: [pt(gnum(raw, 10), gnum(raw, 20), gnum(raw, 30)), pt(gnum(raw, 11), gnum(raw, 21), gnum(raw, 31))],
      };

    case 'LWPOLYLINE':
      return polylineFromRaw(raw, 0) ?? 'unsupported';

    case 'CIRCLE':
      return {
        ...base,
        kind: 'circle',
        pts: tessCircle(gnum(raw, 10), gnum(raw, 20), Math.abs(gnum(raw, 40)), gnum(raw, 30)),
        closed: true,
      };

    case 'ARC': {
      const start = (gnum(raw, 50) * Math.PI) / 180;
      const end = (gnum(raw, 51) * Math.PI) / 180;
      return {
        ...base,
        kind: 'arc',
        pts: tessArc(gnum(raw, 10), gnum(raw, 20), Math.abs(gnum(raw, 40)), start, end, gnum(raw, 30)),
      };
    }

    case 'ELLIPSE':
      return { ...base, kind: 'ellipse', pts: ellipsePoints(raw), closed: true };

    case 'SPLINE': {
      const pts = splinePoints(raw);
      if (pts.length < 2) {
        return 'unsupported';
      }
      return { ...base, kind: 'spline', pts, closed: (gflag(raw, 70) & 1) !== 0 };
    }

    case 'TEXT':
    case 'ATTDEF': {
      const value = textValue(raw);
      if (!value) {
        return 'unsupported';
      }
      const align = gflag(raw, 72) || gflag(raw, 74);
      const x = align ? gnum(raw, 11, gnum(raw, 10)) : gnum(raw, 10);
      const y = align ? gnum(raw, 21, gnum(raw, 20)) : gnum(raw, 20);
      return {
        ...base,
        kind: 'text',
        pts: [pt(x, y, gnum(raw, 30))],
        text: value,
        height: Math.abs(gnum(raw, 40, 2.5)) || 2.5,
        rotation: (gnum(raw, 50) * Math.PI) / 180,
      };
    }

    case 'MTEXT': {
      const rawText = textValue(raw);
      const value = stripMtext(rawText);
      if (!value.trim()) {
        return 'unsupported';
      }
      return {
        ...base,
        kind: 'text',
        pts: [pt(gnum(raw, 10), gnum(raw, 20), gnum(raw, 30))],
        text: value,
        height: Math.abs(gnum(raw, 40, 2.5)) || 2.5,
        rotation: (gnum(raw, 50) * Math.PI) / 180,
      };
    }

    case 'POINT':
      return { ...base, kind: 'point', pts: [pt(gnum(raw, 10), gnum(raw, 20), gnum(raw, 30))] };

    case 'SOLID':
      return { ...base, kind: 'solid', pts: solidsPoints(raw), closed: true, fill: true };

    case '3DFACE':
      return { ...base, kind: 'face3d', pts: fillQuadPoints(raw), closed: true, fill: true };

    case 'HATCH': {
      const pts = hatchPoints(raw);
      if (pts.length < 3) {
        return 'unsupported';
      }
      return { ...base, kind: 'hatch', pts, closed: true, fill: true };
    }

    case 'VERTEX':
    case 'SEQEND':
    case 'BLOCK':
    case 'ENDBLK':
      return 'unsupported';

    default:
      return 'unsupported';
  }
}

export function drawingStats(doc: DxfDoc): string {
  const parts = Object.entries(doc.counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([kind, count]) => `${count} ${kind}`);
  return parts.join(' · ');
}

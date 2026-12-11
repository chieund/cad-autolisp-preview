import { DxfDoc, Primitive, aciColor } from './dxf';

export interface CadTreeCallbacks {
  onRevealSource: () => void;
  onSelectEntity: (prim: Primitive) => void;
  onSelectLayer: (name: string) => void;
  onToggleLayer: (name: string, visible: boolean) => void;
}

const MAX_ITEMS = 300;

const KIND_COLOR: Record<string, string> = {
  line: '#4fc3f7',
  polyline: '#4fc3f7',
  circle: '#81c784',
  arc: '#81c784',
  ellipse: '#81c784',
  spline: '#ba68c8',
  text: '#ffb74d',
  point: '#ffd54f',
  solid: '#9575cd',
  face3d: '#9575cd',
  hatch: '#4db6ac',
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function infoRow(label: string, value: string): HTMLElement {
  const row = el('div', 'info-row');
  row.append(el('span', 'info-label', label), el('span', 'info-value', value || '—'));
  return row;
}

function section(title: string, count: number | null, open: boolean, color: string) {
  const root = el('details', 'tree-section');
  root.open = open;
  const summary = el('summary', 'tree-summary');
  const dot = el('span', 'tree-dot');
  dot.style.background = color;
  summary.append(dot, el('span', 'tree-title', title));
  if (count !== null) {
    summary.append(el('span', 'tree-count', String(count)));
  }
  root.append(summary);
  const body = el('div', 'tree-body');
  root.append(body);
  return { root, body };
}

function formatNumber(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e6) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  if (abs >= 1000) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  if (abs >= 1) {
    return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  return value.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

export function renderCadTree(host: HTMLElement, doc: DxfDoc, cb: CadTreeCallbacks): void {
  host.replaceChildren();

  const header = el('div', 'tree-header');
  header.append(el('div', 'tree-file', doc.fileName || 'CAD drawing'));
  const reveal = el('button', 'link-button', 'Open DXF source');
  reveal.type = 'button';
  reveal.addEventListener('click', cb.onRevealSource);
  header.append(reveal);
  host.append(header);

  if (doc.warnings.length > 0) {
    const warn = el('div', 'tree-warning');
    warn.textContent = doc.warnings.join(' · ');
    host.append(warn);
  }

  const { minX, minY, maxX, maxY } = doc.bounds;
  const info = section('Drawing', null, true, '#7e8a97');
  info.body.append(
    infoRow('DXF version', doc.version),
    infoRow('Units', doc.units),
    infoRow('Entities', String(doc.entityCount)),
    infoRow('Drawable', String(doc.prims.length)),
    infoRow('Layers', String(doc.layers.length)),
    infoRow('Blocks', String(doc.blocks.length)),
    infoRow(
      'Extents',
      `${formatNumber(maxX - minX)} × ${formatNumber(maxY - minY)}`,
    ),
    infoRow('Origin', `${formatNumber(minX)}, ${formatNumber(minY)}`),
  );
  host.append(info.root);

  const layers = section('Layers', doc.layers.length, true, '#4fc3f7');
  for (const layer of doc.layers) {
    const row = el('div', 'layer-row');

    const check = document.createElement('input');
    check.type = 'checkbox';
    check.className = 'layer-check';
    check.checked = !layer.off && !layer.frozen;
    check.title = 'Show / hide layer';
    check.addEventListener('change', () => cb.onToggleLayer(layer.name, check.checked));

    const swatch = el('span', 'layer-swatch');
    swatch.style.background = aciColor(layer.color, true);

    const name = el('button', 'layer-name', layer.name);
    name.type = 'button';
    name.title = 'Highlight this layer';
    name.addEventListener('click', () => cb.onSelectLayer(layer.name));

    row.append(check, swatch, name, el('span', 'tree-meta', String(layer.count)));
    layers.body.append(row);
  }
  host.append(layers.root);

  const entityTypes = Object.entries(doc.counts).sort((a, b) => b[1] - a[1]);
  const entities = section('Entities', doc.prims.length, false, '#ffb74d');
  if (entityTypes.length > 0) {
    entities.body.append(
      infoRow('By type', entityTypes.map(([kind, count]) => `${count} ${kind}`).join(' · ')),
    );
  }
  for (const prim of doc.prims.slice(0, MAX_ITEMS)) {
    const button = el('button', 'tree-item');
    button.type = 'button';
    const dot = el('span', 'tree-dot');
    dot.style.background = KIND_COLOR[prim.kind] ?? '#b0bec5';
    const label = el('span', 'tree-text', `#${prim.id} ${prim.kind}${prim.text ? ` “${trim(prim.text, 24)}”` : ''}`);
    button.append(dot, label, el('span', 'tree-meta', prim.layer));
    button.addEventListener('click', () => cb.onSelectEntity(prim));
    entities.body.append(button);
  }
  if (doc.prims.length > MAX_ITEMS) {
    entities.body.append(
      el('div', 'tree-more', `… and ${doc.prims.length - MAX_ITEMS} more (hidden to keep things fast)`),
    );
  }
  host.append(entities.root);

  if (doc.blocks.length > 0) {
    const blocks = section('Blocks', doc.blocks.length, false, '#ba68c8');
    for (const block of doc.blocks.slice(0, MAX_ITEMS)) {
      const row = el('div', 'info-row');
      row.append(
        el('span', 'info-label', block.name),
        el('span', 'info-value', `${block.count} entities`),
      );
      blocks.body.append(row);
    }
    host.append(blocks.root);
  }
}

function trim(text: string, max: number): string {
  const single = text.replace(/\s+/g, ' ').trim();
  return single.length > max ? `${single.slice(0, max)}…` : single;
}

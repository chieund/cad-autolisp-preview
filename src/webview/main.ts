import { DxfDoc, Primitive, parseDxf } from './dxf';
import { View2D } from './render2d';
import { renderCadTree } from './tree';

const vscode = acquireVsCodeApi();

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

function button(label: string, className: string): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  return node;
}

function formatNumber(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 0 : abs >= 1 ? 2 : 3;
  return value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

const app = document.getElementById('app');
if (!app) {
  throw new Error('Could not find the #app element in the webview.');
}
app.replaceChildren();

let doc: DxfDoc | null = null;

/* ----------------------------------------------------------------- Layout */

const toolbar = el('div', 'toolbar');
const brand = el('div', 'brand');
const titleEl = el('div', 'file-title', 'CAD & AutoLISP Preview');
const subtitleEl = el('div', 'file-subtitle', 'Waiting for a DXF drawing…');
brand.append(titleEl, subtitleEl);

const actions = el('div', 'toolbar-actions');
const fitBtn = button('Fit', 'tool-btn');
const gridBtn = button('Grid', 'tool-btn');
gridBtn.classList.add('active');
const sidebarBtn = button('Hide tree', 'tool-btn');
actions.append(fitBtn, gridBtn, sidebarBtn);
toolbar.append(brand, actions);

const workspace = el('div', 'workspace');
const sidebar = el('aside', 'sidebar');
const stage = el('section', 'stage');

const statusbar = el('div', 'statusbar');
const statusLeft = el('div', 'status-left', 'Ready');
const statusRight = el('div', 'status-right', '');
statusbar.append(statusLeft, statusRight);

const view = new View2D();
stage.append(view.el);

const errorBox = el('div', 'error-overlay');
errorBox.hidden = true;
stage.append(errorBox);

workspace.append(sidebar, stage);
app.append(toolbar, workspace, statusbar);

/* -------------------------------------------------------------- Behaviour */

function describe(prim: Primitive): string {
  const parts = [`#${prim.id} ${prim.kind}`, `layer ${prim.layer}`];
  if (prim.text) {
    parts.push(`“${prim.text.replace(/\s+/g, ' ').slice(0, 40)}”`);
  } else if (prim.pts.length > 0) {
    parts.push(`${prim.pts.length} points`);
  }
  if (prim.closed) {
    parts.push('closed');
  }
  return parts.join(' · ');
}

function selectEntity(prim: Primitive): void {
  view.setSelection(prim.id);
  view.focusOn(prim);
  statusLeft.textContent = describe(prim);
}

function selectLayer(name: string): void {
  view.setLayerSelection(name);
  const layer = doc?.layers.find((l) => l.name === name);
  statusLeft.textContent = `Layer ${name} · ${layer?.count ?? 0} entities · colour ${layer?.color ?? 7}`;
}

function toggleLayer(name: string, visible: boolean): void {
  view.setLayerVisible(name, visible);
  statusLeft.textContent = `${visible ? 'Shown' : 'Hidden'} layer ${name}`;
}

function showError(message: string): void {
  errorBox.replaceChildren();
  errorBox.append(el('div', 'error-title', 'Could not read the DXF file'), el('pre', 'error-message', message));
  errorBox.hidden = false;
}

function hideError(): void {
  errorBox.hidden = true;
  errorBox.replaceChildren();
}

function updateSubtitle(d: DxfDoc): void {
  const parts: string[] = [];
  if (d.version) {
    parts.push(d.version);
  }
  if (d.units) {
    parts.push(d.units);
  }
  if (d.prims.length) {
    parts.push(`${d.prims.length} entities`);
  }
  if (d.layers.length) {
    parts.push(`${d.layers.length} layers`);
  }
  subtitleEl.textContent = parts.join('  ·  ') || 'CAD drawing';
}

function updateStatus(d: DxfDoc): void {
  statusRight.textContent = [
    `${d.prims.length} entities`,
    `${d.layers.length} layers`,
    d.blocks.length ? `${d.blocks.length} blocks` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function load(text: string, fileName?: string, showGrid?: boolean): void {
  try {
    if (!text.trim()) {
      throw new Error('The file is empty.');
    }

    const parsed = parseDxf(text, fileName ?? '');
    doc = parsed;

    titleEl.textContent = parsed.fileName || 'CAD drawing';
    updateSubtitle(parsed);
    hideError();

    renderCadTree(sidebar, parsed, {
      onRevealSource: () => vscode.postMessage({ type: 'reveal' }),
      onSelectEntity: selectEntity,
      onSelectLayer: selectLayer,
      onToggleLayer: toggleLayer,
    });

    view.setModel(parsed);
    if (showGrid !== undefined) {
      view.setGrid(showGrid);
      gridBtn.classList.toggle('active', showGrid);
    }

    updateStatus(parsed);
    statusLeft.textContent = parsed.warnings[0] ?? `Loaded ${parsed.prims.length} entities`;
  } catch (error) {
    doc = null;
    const message = error instanceof Error ? error.message : String(error);
    showError(message);
    titleEl.textContent = fileName || 'CAD drawing';
    subtitleEl.textContent = 'Parse error';
    statusLeft.textContent = 'Could not parse the file';
    statusRight.textContent = '';

    sidebar.replaceChildren();
    const header = el('div', 'tree-header');
    header.append(el('div', 'tree-file', fileName || 'CAD drawing'), el('div', 'file-subtitle', 'Could not parse'));
    sidebar.append(header, el('div', 'tree-warning', message));

    view.setModel(null);
  }
}

/* --------------------------------------------------------------- Controls */

fitBtn.addEventListener('click', () => view.fit());

gridBtn.addEventListener('click', () => {
  const visible = !view.isGridVisible();
  view.setGrid(visible);
  gridBtn.classList.toggle('active', visible);
});

sidebarBtn.addEventListener('click', () => {
  const hidden = app.classList.toggle('sidebar-hidden');
  sidebarBtn.textContent = hidden ? 'Show tree' : 'Hide tree';
  requestAnimationFrame(() => view.refresh());
});

window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
    return;
  }
  if (event.key === 'f' || event.key === 'F') {
    view.fit();
  } else if (event.key === 'g' || event.key === 'G') {
    gridBtn.click();
  } else if (event.key === 't' || event.key === 'T') {
    sidebarBtn.click();
  }
});

view.onViewChange = (info) => {
  if (!doc) {
    return;
  }
  const cursor = info.cursor
    ? `${formatNumber(info.cursor.x)}, ${formatNumber(info.cursor.y)}`
    : '';
  statusRight.textContent = [
    `${doc.prims.length} entities`,
    `${doc.layers.length} layers`,
    cursor,
  ]
    .filter(Boolean)
    .join(' · ');
};

view.onPick = (prim) => {
  if (!prim) {
    view.setSelection(null);
    statusLeft.textContent = doc?.warnings[0] ?? 'Nothing selected';
    return;
  }
  view.focusOn(prim);
  statusLeft.textContent = describe(prim);
  vscode.postMessage({ type: 'picked', id: prim.id, layer: prim.layer, kind: prim.kind });
};

window.addEventListener('message', (event: MessageEvent) => {
  const data = event.data as
    | { type?: string; text?: string; fileName?: string; showGrid?: boolean; message?: string }
    | undefined;
  if (!data) {
    return;
  }
  if (data.type === 'error') {
    doc = null;
    showError(data.message ?? 'Unknown error.');
    titleEl.textContent = data.fileName ?? 'CAD drawing';
    subtitleEl.textContent = 'File not previewed';
    statusLeft.textContent = 'File is too large to preview';
    statusRight.textContent = '';
    sidebar.replaceChildren();
    view.setModel(null);
    return;
  }
  if (data.type !== 'update' || typeof data.text !== 'string') {
    return;
  }
  load(data.text, data.fileName, data.showGrid);
});

vscode.postMessage({ type: 'ready' });

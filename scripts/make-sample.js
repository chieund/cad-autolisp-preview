const fs = require('fs');
const path = require('path');

/**
 * Builds a realistic DXF sample: ground-floor plan of a small apartment.
 * Demonstrates layers, blocks, hatch fills, door swings (arcs), dimensions,
 * text and a title. Units: millimetres (INSUNITS = 4).
 */

const out = [];
const g = (code, value) => {
  out.push(String(code));
  out.push(value === '' || value === undefined ? '' : String(value));
};

/* ------------------------------------------------------------------ header */

g(0, 'SECTION');
g(2, 'HEADER');
g(9, '$ACADVER');
g(1, 'AC1015');
g(9, '$INSUNITS');
g(70, 4);
g(9, '$EXTMIN');
g(10, -900);
g(20, -1900);
g(30, 0);
g(9, '$EXTMAX');
g(10, 13800);
g(20, 9500);
g(30, 0);
g(0, 'ENDSEC');

/* ------------------------------------------------------------------ tables */

const layers = [
  ['0', 7, 'CONTINUOUS'],
  ['WALL', 7, 'CONTINUOUS'],
  ['WALL-FILL', 8, 'CONTINUOUS'],
  ['DOOR', 4, 'CONTINUOUS'],
  ['WINDOW', 4, 'CONTINUOUS'],
  ['COLUMN', 1, 'CONTINUOUS'],
  ['DIM', 3, 'CONTINUOUS'],
  ['TEXT', 2, 'CONTINUOUS'],
  ['TITLE', 2, 'CONTINUOUS'],
  ['CENTER', 6, 'CENTER'],
  ['GRID', 250, 'DASHED'],
];

g(0, 'SECTION');
g(2, 'TABLES');

g(0, 'TABLE');
g(2, 'LTYPE');
g(70, 3);
for (const [name, desc, dashes] of [
  ['CONTINUOUS', 'Solid line', []],
  ['CENTER', 'Center ____ _ ____', [1200, -300, 300, -300]],
  ['DASHED', 'Dashed __ __ __', [600, -300]],
]) {
  g(0, 'LTYPE');
  g(2, name);
  g(70, 0);
  g(3, desc);
  g(72, 65);
  g(73, dashes.length);
  g(40, dashes.reduce((sum, value) => sum + Math.abs(value), 0));
  for (const dash of dashes) {
    g(49, dash);
  }
}
g(0, 'ENDTAB');

g(0, 'TABLE');
g(2, 'LAYER');
g(70, layers.length);
for (const [name, color, ltype] of layers) {
  g(0, 'LAYER');
  g(2, name);
  g(70, 0);
  g(62, color);
  g(6, ltype);
}
g(0, 'ENDTAB');
g(0, 'ENDSEC');

/* ------------------------------------------------------------------ blocks */

g(0, 'SECTION');
g(2, 'BLOCKS');

// Structural column: 300 x 300 with diagonals.
g(0, 'BLOCK');
g(8, '0');
g(2, 'COL300');
g(70, 0);
g(10, 0);
g(20, 0);
g(30, 0);
g(3, 'COL300');
g(1, '');
g(0, 'LWPOLYLINE');
g(8, 'COLUMN');
g(90, 4);
g(70, 1);
for (const [x, y] of [[-150, -150], [150, -150], [150, 150], [-150, 150]]) {
  g(10, x);
  g(20, y);
}
g(0, 'LINE');
g(8, 'COLUMN');
g(10, -150);
g(20, -150);
g(11, 150);
g(21, 150);
g(0, 'LINE');
g(8, 'COLUMN');
g(10, -150);
g(20, 150);
g(11, 150);
g(21, -150);
g(0, 'ENDBLK');

// North arrow.
g(0, 'BLOCK');
g(8, '0');
g(2, 'NORTH');
g(70, 0);
g(10, 0);
g(20, 0);
g(30, 0);
g(3, 'NORTH');
g(1, '');
g(0, 'CIRCLE');
g(8, 'TITLE');
g(10, 0);
g(20, 0);
g(40, 320);
g(0, 'SOLID');
g(8, 'TITLE');
g(10, 0);
g(20, 300);
g(11, -110);
g(21, -160);
g(12, 110);
g(22, -160);
g(13, 0);
g(23, 40);
g(0, 'TEXT');
g(8, 'TITLE');
g(10, 0);
g(20, 420);
g(40, 160);
g(1, 'N');
g(72, 1);
g(11, 0);
g(21, 420);
g(0, 'ENDBLK');

// Anonymous dimension block for the overall width.
g(0, 'BLOCK');
g(8, '0');
g(2, '*D1');
g(70, 0);
g(10, 0);
g(20, 0);
g(30, 0);
g(3, '*D1');
g(1, '');
g(0, 'LINE');
g(8, 'DIM');
g(10, 0);
g(20, -1300);
g(11, 12000);
g(21, -1300);
g(0, 'LINE');
g(8, 'DIM');
g(10, 0);
g(20, -1150);
g(11, 0);
g(21, -1450);
g(0, 'LINE');
g(8, 'DIM');
g(10, 12000);
g(20, -1150);
g(11, 12000);
g(21, -1450);
g(0, 'SOLID');
g(8, 'DIM');
g(10, 0);
g(20, -1300);
g(11, 150);
g(21, -1240);
g(12, 150);
g(22, -1360);
g(13, 150);
g(23, -1360);
g(0, 'SOLID');
g(8, 'DIM');
g(10, 12000);
g(20, -1300);
g(11, 11850);
g(21, -1240);
g(12, 11850);
g(22, -1360);
g(13, 11850);
g(23, -1360);
g(0, 'TEXT');
g(8, 'DIM');
g(10, 6000);
g(20, -1560);
g(40, 130);
g(1, '12000');
g(72, 1);
g(11, 6000);
g(21, -1560);
g(0, 'ENDBLK');

g(0, 'ENDSEC');

/* ---------------------------------------------------------------- helpers */

const line = (layer, x1, y1, x2, y2) => {
  g(0, 'LINE');
  g(8, layer);
  g(10, x1);
  g(20, y1);
  g(11, x2);
  g(21, y2);
};

const rect = (layer, x1, y1, x2, y2) => {
  g(0, 'LWPOLYLINE');
  g(8, layer);
  g(90, 4);
  g(70, 1);
  for (const [x, y] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) {
    g(10, x);
    g(20, y);
  }
};

const hatchRect = (layer, x1, y1, x2, y2) => {
  g(0, 'HATCH');
  g(8, layer);
  g(2, 'SOLID');
  g(70, 1);
  g(71, 0);
  g(91, 1);
  g(92, 1);
  g(93, 4);
  for (const [x, y] of [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]) {
    g(10, x);
    g(20, y);
  }
  g(97, 0);
  g(75, 0);
};

const text = (layer, x, y, height, value, rotation = 0, center = false) => {
  g(0, 'TEXT');
  g(8, layer);
  g(10, x);
  g(20, y);
  g(40, height);
  g(1, value);
  if (rotation) {
    g(50, rotation);
  }
  if (center) {
    g(72, 1);
    g(11, x);
    g(21, y);
  }
};

const arc = (layer, x, y, r, a0, a1) => {
  g(0, 'ARC');
  g(8, layer);
  g(10, x);
  g(20, y);
  g(40, r);
  g(50, a0);
  g(51, a1);
};

const insert = (layer, name, x, y, scale = 1, rotation = 0) => {
  g(0, 'INSERT');
  g(8, layer);
  g(2, name);
  g(10, x);
  g(20, y);
  g(41, scale);
  g(42, scale);
  g(50, rotation);
};

/** A wall segment as a filled 200 mm thick strip. */
const wallH = (x1, x2, y, thickness = 200) => {
  rect('WALL', x1, y - thickness / 2, x2, y + thickness / 2);
  hatchRect('WALL-FILL', x1, y - thickness / 2, x2, y + thickness / 2);
};

const wallV = (x, y1, y2, thickness = 200) => {
  rect('WALL', x - thickness / 2, y1, x + thickness / 2, y2);
  hatchRect('WALL-FILL', x - thickness / 2, y1, x + thickness / 2, y2);
};

/** Door: opening in a wall + leaf + 90° swing arc. */
const doorH = (x, y, width, hingeRight, swingUp) => {
  if (hingeRight) {
    arc('DOOR', x + width, y, width, swingUp ? 90 : 270, swingUp ? 180 : 360);
    line('DOOR', x + width, y, x + width, y + (swingUp ? width : -width));
  } else {
    arc('DOOR', x, y, width, swingUp ? 0 : 180, swingUp ? 90 : 270);
    line('DOOR', x, y, x, y + (swingUp ? width : -width));
  }
};

const doorV = (x, y, width, hingeTop, swingRight) => {
  if (hingeTop) {
    arc('DOOR', x, y + width, width, swingRight ? 270 : 180, swingRight ? 360 : 270);
    line('DOOR', x, y + width, x + (swingRight ? width : -width), y + width);
  } else {
    arc('DOOR', x, y, width, swingRight ? 0 : 90, swingRight ? 90 : 180);
    line('DOOR', x, y, x + (swingRight ? width : -width), y);
  }
};

/* ---------------------------------------------------------------- entities */

g(0, 'SECTION');
g(2, 'ENTITIES');

// Exterior walls, with an opening for the entrance door (2500–3500).
wallH(0, 2500, 100);
wallH(3500, 12000, 100);
wallH(0, 12000, 7900);
wallV(100, 200, 7800);
wallV(11900, 200, 7800);

// Interior walls.
wallV(6000, 200, 2000);
wallV(6000, 2900, 6300);
wallV(6000, 7200, 7800);
wallH(6100, 12000, 4900);
wallV(9700, 5000, 6800);
wallV(9700, 7600, 7800);
wallH(9800, 12000, 6200);

// Entrance door and interior doors.
doorH(2500, 100, 1000, false, true);
doorV(6000, 2000, 900, true, true);
doorV(6000, 6300, 900, false, true);
doorV(9700, 6800, 800, false, true);

// Windows: three parallel lines across the wall thickness.
const windowH = (x1, x2, y) => {
  for (const dy of [-100, 0, 100]) {
    line('WINDOW', x1, y + dy, x2, y + dy);
  }
  line('WINDOW', x1, y - 100, x1, y + 100);
  line('WINDOW', x2, y - 100, x2, y + 100);
};
const windowV = (x, y1, y2) => {
  for (const dx of [-100, 0, 100]) {
    line('WINDOW', x + dx, y1, x + dx, y2);
  }
  line('WINDOW', x - 100, y1, x + 100, y1);
  line('WINDOW', x - 100, y2, x + 100, y2);
};
windowH(1400, 3800, 7900);
windowH(7600, 9400, 7900);
windowV(100, 3000, 5200);
windowV(11900, 1200, 2800);

// Columns.
insert('COLUMN', 'COL300', 400, 400);
insert('COLUMN', 'COL300', 11600, 400);
insert('COLUMN', 'COL300', 400, 7600);
insert('COLUMN', 'COL300', 11600, 7600);
insert('COLUMN', 'COL300', 6000, 4900);

// Room labels.
text('TEXT', 3000, 4700, 180, 'PHÒNG KHÁCH', 0, true);
text('TEXT', 3000, 4420, 120, '39.5 m²', 0, true);
text('TEXT', 8000, 7000, 180, 'PHÒNG NGỦ', 0, true);
text('TEXT', 8000, 6720, 120, '24.0 m²', 0, true);
text('TEXT', 8000, 2900, 180, 'BẾP + ĂN', 0, true);
text('TEXT', 8000, 2620, 120, '24.0 m²', 0, true);
text('TEXT', 10850, 7250, 140, 'WC', 0, true);
text('TEXT', 10850, 7020, 100, '3.4 m²', 0, true);

// Dimension chain along the bottom.
line('DIM', -200, -600, 12200, -600);
for (const x of [0, 6000, 12000]) {
  line('DIM', x, -750, x, -450);
}
text('DIM', 3000, -820, 120, '6000', 0, true);
text('DIM', 9000, -820, 120, '6000', 0, true);
text('DIM', -350, -820, 90, '0', 0, true);

// Overall width dimension (anonymous block).
g(0, 'DIMENSION');
g(8, 'DIM');
g(2, '*D1');
g(10, 0);
g(20, -1300);
g(11, 0);
g(21, -1500);
g(70, 0);
g(1, '');
g(3, '');

// Overall height dimension on the left.
line('DIM', -500, 0, -500, 8000);
for (const y of [0, 8000]) {
  line('DIM', -620, y, -380, y);
}
text('DIM', -700, 4000, 120, '8000', 90, true);

// Centre lines of the structural grid.
line('CENTER', 6000, -400, 6000, 8400);
line('CENTER', -400, 4900, 12400, 4900);

// North arrow, title and scale note.
insert('TITLE', 'NORTH', 13200, 8600);
text('TITLE', 0, 9300, 220, 'MẶT BẰNG TẦNG 1  —  TỶ LỆ 1:100', 0);
text('TITLE', 0, 8950, 110, 'CAD & AutoLISP Preview — sample drawing (units: mm)', 0);

g(0, 'ENDSEC');
g(0, 'EOF');

const outDir = path.resolve(__dirname, '..', 'samples');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'sample.dxf');
const body = out.join('\r\n') + '\r\n';
fs.writeFileSync(outFile, body, 'utf8');
console.log('wrote', outFile, body.length, 'bytes');

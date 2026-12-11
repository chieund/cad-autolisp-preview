# CAD & AutoLISP Preview — DXF viewer and AutoLISP tooling for VS Code

<p align="center">
  <img src="media/icon.png" width="128" height="128" alt="CAD & AutoLISP Preview logo — floor plan inside LISP parentheses" />
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-0.1.0-blue" />
  <img alt="MIT License" src="https://img.shields.io/badge/license-MIT-green" />
  <img alt="VS Code 1.95+" src="https://img.shields.io/badge/VS%20Code-%5E1.95-007ACC" />
  <img alt="100% offline" src="https://img.shields.io/badge/offline-100%25-success" />
</p>

**CAD & AutoLISP Preview** opens **DXF drawings** inside VS Code as a fast, theme-aware 2D viewer — layers, blocks, hatch, doors, dimensions and text — and adds **first-class AutoLISP support** for `.lsp` / `.mnl` files: syntax highlighting, function outline, hover documentation, snippets and parenthesis diagnostics.

Built for **CAD drafters, structural engineers and automation developers** who keep drawings and LISP routines in a repository and want to inspect them without launching AutoCAD. Everything runs **offline**; the viewer is plain canvas, no external libraries.

> Open a DXF, see the plan, toggle layers, click a wall to read its properties — then jump to the LISP routine that generated it.

---

## Screenshot

![A floor plan opened in the preview: layers tree, walls, doors, windows, columns, dimensions and title](media/screenshots/drawing-dark.png)

---

## Key features

### DXF viewer

- **Custom editor for `*.dxf`** — double-click a drawing and it opens as a preview; *Reopen with Text Editor* still works.
- **Layers** — every layer is listed with its ACI colour; tick the checkbox to show/hide it, click the name to highlight the whole layer.
- **Blocks and inserts** — block references are expanded with translation, scale and rotation (nested blocks up to 8 levels).
- **Dimensions** — DIMENSION entities are drawn through their anonymous `*D` blocks, arrowheads included.
- **Smart entity list** — counts by type, click an entity to highlight and zoom to it.
- **Navigation** — wheel to zoom at the cursor, drag to pan, `F` to fit, `G` for the grid, `T` to hide the tree.
- **Coordinates and scale bar** — the status bar shows the cursor position in drawing units; a scale bar follows the zoom.
- **Hatch fills, arcs, circles, ellipses, splines and text** are all rendered.
- **Theme-aware** — colours follow the VS Code light/dark theme (ACI 7 maps to the editor foreground).
- **Large-file guard** — files above `cad.preview.maxFileSizeMB` are refused with a clear message instead of freezing the editor.

### AutoLISP

- **Syntax highlighting** for `.lsp` and `.mnl` (comments, strings, numbers, `defun`/`defun-q` names, built-in functions, globals, quote/comma).
- **Outline** — every `defun`, with `c:` commands shown as commands.
- **Hover docs** — signature and description for ~70 common functions (`ssget`, `entget`, `entmod`, `mapcar`, `vl-sort`, …).
- **Snippets** — command skeleton with error handler, selection loop, `entmod`, `cond`, `foreach`, DCL dialog, VLA object and more.
- **Diagnostics** — unbalanced parentheses and unterminated strings are reported as you type.
- **Folding** — function bodies fold as regions.

---

## Quick start

### Run from source

```bash
npm install
npm run compile     # or: npm run watch
```

Open the folder in VS Code, press **F5**, then open `samples/sample.dxf` or `samples/sample.lsp`.

### Install a packaged `.vsix`

```bash
npm run vsix
code --install-extension cad-autolisp-preview-0.1.0.vsix
```

---

## Commands

| Command | Description |
| --- | --- |
| `CAD: Open Drawing Preview` | Open the current `.dxf` file in the viewer |
| `CAD: Open Drawing Preview to the Side` | Open the preview beside the source text |
| Editor title button | One-click preview for the active `.dxf` |

Preview shortcuts: `F` fit · `G` grid · `T` tree.

---

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `cad.preview.showGrid` | `true` | Show the coordinate grid. |
| `cad.preview.maxFileSizeMB` | `25` | Refuse to preview DXF files larger than this. |
| `autolisp.diagnostics.enabled` | `true` | Report unbalanced parentheses / strings. |

---

## Supported DXF content

| Entity / table | Status |
| --- | --- |
| `LINE`, `LWPOLYLINE` (bulges → arcs), `POLYLINE`/`VERTEX` | ✅ |
| `CIRCLE`, `ARC`, `ELLIPSE` | ✅ tessellated |
| `SPLINE` | ✅ through fit or control points |
| `TEXT`, `MTEXT`, `ATTDEF` | ✅ (simplified MTEXT formatting) |
| `SOLID`, `3DFACE`, `HATCH` | ✅ filled |
| `INSERT` / `BLOCK` | ✅ nested, with scale and rotation |
| `DIMENSION` | ✅ drawn from its anonymous block |
| `LAYER` table, ACI colours, on/off, frozen | ✅ |
| `POINT` | ✅ |
| `MLINE`, `LEADER`, `TABLE`, `XREF` | ❌ skipped (counted in a warning) |
| Binary DXF | ❌ re-save as ASCII DXF |
| **DWG** | ❌ proprietary binary — export to DXF first |

---

## FAQ

### Can it open DWG files?

No. DWG is a closed binary format with no public specification. Every CAD application can export **ASCII DXF**, which is what this extension reads. `File → Save As → DXF (*.dxf)` in AutoCAD, BricsCAD, ZWCAD, GstarCAD or NanoCAD.

### Does it modify my drawing?

No. The preview is read-only. Editing happens in the text editor or in your CAD application; the preview re-reads the file when it changes on disk (with a short debounce).

### Why does the drawing look different from AutoCAD?

Line weights, plot styles (CTB/STB), annotation scales and some complex objects (`MLINE`, `TABLE`, `LEADER`, proxies) are not rendered. Geometry, layers, colours and text are.

### Which units are used?

Whatever the drawing declares (`$INSUNITS`). The header panel shows the unit and the scale bar follows it.

### Is my data sent anywhere?

No. Parsing and rendering happen locally; the webview has a strict Content-Security-Policy and loads no remote resources.

### Does it run AutoLISP inside AutoCAD?

Not yet. The extension reads and analyses `.lsp` files; executing them requires AutoCAD (planned as an optional Windows-only feature).

---

## Technical notes

- ASCII DXF is parsed as group-code/value pairs; arcs, circles, ellipses and splines are tessellated at parse time so the renderer only transforms points.
- Entity colours use the ACI palette: 1–9 and 250–255 exactly, 10–249 approximated by hue/brightness.
- Blocks are flattened at parse time with a 2D affine transform, so pan/zoom stays fast.
- The webview bundle has no third-party runtime dependency (≤ 200 KB).
- The preview is a **Custom Text Editor**, so `.dxf` files stay plain text in Git and diffs.

---

## Roadmap

1. 3D view for `3DFACE`, extrusions and `Z` elevation.
2. Paper-space / layout tabs and viewport clipping.
3. Named plot styles and line-weight display.
4. Layer filters, isolate and "show only selected".
5. PNG/SVG export of the current view.
6. AutoLISP: go-to-definition, workspace symbols, formatter.
7. Optional Windows integration to load a routine into a running AutoCAD (`accoreconsole` / COM).

---

## Contributing

Issues and pull requests are welcome. When reporting a bug, attach a minimal `.dxf` that reproduces it (remove anything confidential) plus a screenshot.

---

## License

[MIT](LICENSE) © 2026 chieund.

**Keywords:** DXF viewer, DWG, AutoCAD, BricsCAD, ZWCAD, GstarCAD, CAD preview, floor plan, layer, block, hatch, dimension, AutoLISP, LISP, VLISP, DCL, VS Code extension, offline.

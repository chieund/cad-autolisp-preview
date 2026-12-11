# Changelog

All notable changes to the **CAD & AutoLISP Preview** extension are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project adheres to [Semantic Versioning](https://semver.org/).

## [0.1.0] — 2026-12-12

### Added

- Custom editor for `*.dxf` with a canvas-based 2D viewer (pan, zoom, fit, grid, scale bar).
- ASCII DXF parser: `HEADER` (`$ACADVER`, `$INSUNITS`), `TABLES/LAYER`, `BLOCKS`, `ENTITIES`.
- Entities: `LINE`, `LWPOLYLINE` (bulges), `POLYLINE`/`VERTEX`, `CIRCLE`, `ARC`, `ELLIPSE`, `SPLINE`, `TEXT`, `MTEXT`, `ATTDEF`, `POINT`, `SOLID`, `3DFACE`, `HATCH`, `INSERT` (nested), `DIMENSION`.
- Layer tree with ACI colours, show/hide checkboxes and highlight-on-click.
- Block list, entity list with type counts, click to highlight and zoom.
- AutoLISP language support: TextMate grammar for `.lsp` / `.mnl`, DCL grammar.
- AutoLISP outline (`defun`, `defun-q`, `c:` commands), folding and hover documentation for ~70 functions.
- AutoLISP diagnostics for unbalanced parentheses and unterminated strings.
- 16 AutoLISP / DCL snippets.
- Settings: `cad.preview.showGrid`, `cad.preview.maxFileSizeMB`, `autolisp.diagnostics.enabled`.
- Large-file guard and friendly warnings for unsupported entities, binary DXF and empty drawings.

### Notes

- DWG is not supported — export to ASCII DXF.
- 3D faces are currently drawn in plan projection.
- AutoLISP execution inside AutoCAD is not included.

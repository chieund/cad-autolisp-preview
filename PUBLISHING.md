# Publishing to the VS Code Marketplace

Maintainer guide. This file is excluded from the packaged `.vsix`.

## 1. Account

1. Publisher ID: **`bumkom`** — <https://marketplace.visualstudio.com/manage>.
2. Create a **Personal Access Token** on Azure DevOps with scope **Marketplace → Manage**.
3. Keep the token out of the repository.

## 2. Metadata check

- `publisher` must be `bumkom`.
- `repository.url` → <https://github.com/chieund/cad-autolisp-preview>. Create that repo **before** publishing, otherwise README images 404.
- `version` follows SemVer; update `CHANGELOG.md` in the same commit.
- `engines.vscode` is the minimum supported version.
- `icon` points to `media/icon.png` (256×256, transparent PNG).

Build and verify:

```bash
npm run typecheck
npm run vsix
```

Open the `.vsix` (it is a zip) and confirm it contains `dist/`, `media/`, `syntaxes/`, `snippets/`, `language/`, `readme.md`, `changelog.md`, `LICENSE.txt`.

## 3. Publish

```bash
npx @vscode/vsce login bumkom
npx @vscode/vsce publish
# or a release bump
npx @vscode/vsce publish patch
npx @vscode/vsce publish minor
```

Manual upload: Marketplace → *New extension → Visual Studio Code* → drop the `.vsix`.

## 4. Checklist

- [ ] `version` bumped, `CHANGELOG.md` updated.
- [ ] Repository exists and is public.
- [ ] `npm run typecheck` passes.
- [ ] `.vsix` installed locally and a `.dxf` opened.
- [ ] A `.lsp` file shows highlighting, outline, hover and diagnostics.
- [ ] README images resolve (`media/screenshots/…`).
- [ ] `LICENSE` matches the `license` field.
- [ ] No confidential drawing in `samples/`.

## 5. README images

The README uses relative paths; vsce rewrites them to
`https://raw.githubusercontent.com/chieund/cad-autolisp-preview/main/media/screenshots/...`
when `repository` is set. Without GitHub, pass base URLs:

```bash
npx @vscode/vsce package \
  --baseContentUrl https://your-host/cad-autolisp-preview/ \
  --baseImagesUrl https://your-host/cad-autolisp-preview/
```

## 6. Open VSX (optional)

```bash
npx ovsx publish cad-autolisp-preview-0.1.0.vsix -p <token>
```

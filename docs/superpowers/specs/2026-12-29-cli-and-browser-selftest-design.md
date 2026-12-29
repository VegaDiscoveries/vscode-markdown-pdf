# CLI conversion and browser self-test

Status: design and Markdown-to-PDF scope approved 2026-12-29. The "Proposed decisions" and
"Implementation order" sections await approval.

## Intent

Report scripts create PDFs from their Markdown output without manual steps in VS Code, and a
PDF with missing diagrams is never reported as success.

## Goals

- A command-line entry that converts a `.md` file to PDF, prints the PDF path, and exits non-zero
  on failure.
- One renderer used by both the extension and the CLI.
- A browser chosen by a self-test that reads the produced PDF.
- Mermaid blocks inside Markdown are part of the document and must render.

Non-goals: CLI output other than PDF; converting `.mermaid` files (the separate Mermaid PDF
extension does that); converting through a running VS Code instance; upgrading `puppeteer-core`.
The extension's HTML, PNG, JPEG and Mermaid features are unchanged.

## Structure

- `core/convert.js`: `convert({ file, type, options, log })` returns the output path and throws on failure.
- `extension.js`: VS Code settings and notifications around `convert()`.
- `cli.js`: settings files and exit code around `convert()`.

The CLI reads defaults from `package.json`, then user and workspace `settings.json`. The extension
writes a launcher to a location that does not contain the version number.

The core closes the browser in a `finally` block, applies a real timeout, and finishes writing the
temporary HTML before loading it.

A document that contains a Mermaid block is checked on the rendered page before printing. A diagram
that does not render fails the conversion.

## Browser self-test

State file: `~/.vegadiscoveries/markdown-pdf/browser-check.json`.

```json
{
  "settings": { "retestDays": 7, "retryFailedHours": 24 },
  "selected": {
    "name": "", "path": "", "version": "", "exeModified": "",
    "extensionVersion": "", "mermaidServer": "", "testedAt": ""
  },
  "failed": [ {
    "name": "", "path": "", "version": "", "exeModified": "",
    "extensionVersion": "", "mermaidServer": "", "testedAt": "", "reason": ""
  } ]
}
```

`settings` belongs to the user and is preserved on every write; the code maintains the rest.

1. Use `selected` without testing if it passed within `retestDays` and nothing has changed.
2. Otherwise convert the known file in `selftest/`, which includes one small diagram, and read the
   PDF text: expected words and diagram labels are present, raw Mermaid source is absent.
3. On failure, record the reason and try the next browser: configured `executablePath`, Edge,
   Chrome, bundled Chromium. A failing `executablePath` falls back with a warning.
4. If none passes, list each browser and reason, and exit non-zero.

Retest early when the browser, extension version or Mermaid URL changes, or a real conversion fails.
Failed browsers are retried after `retryFailedHours`, or immediately with `--retest`. A Mermaid
download failure is reported as such and records no browser failure.

## Dependencies

- `pdfjs-dist` 4.10.38, loaded with `import()`, reads the PDF text.
- `jsonc-parser` reads `settings.json`.

## Proposed decisions

| Topic | Decision |
|---|---|
| CLI usage | `cli.js <file.md>... [--retest]` |
| Output | PDF paths on stdout, messages on stderr |
| Exit codes | 0 success, 1 conversion failed, 2 no usable browser, 3 bad usage |
| Workspace settings | Nearest folder above the `.md` file with `.vscode/settings.json`; `.code-workspace` files are not read |
| Launcher | `~/.vegadiscoveries/markdown-pdf/mdpdf.cmd`, using `node` from `PATH` |
| Self-test in the extension | Applies to PDF, PNG and JPEG; HTML needs no browser |

## Implementation order

Work happens on a branch off `main`.

1. Confirm that diagram labels can be read from a generated PDF.
2. Save the extracted text of sample conversions made by the existing code, as a baseline.
3. Move the renderer into `core/convert.js` and compare against the baseline.
4. Add the browser self-test.
5. Add the CLI and launcher.
6. Check the packaged `.vsix` in VS Code, including convert-on-save and instruction files.

## Approaches

| Approach | Trade-off | Decision |
|---|---|---|
| Command-line entry in the extension | Refactor of the renderer | Chosen |
| File watcher in the extension | Needs VS Code open; no result to the script | Rejected |
| Stand-in `vscode` module in the report project | Depends on extension internals | Rejected |

## To verify during implementation

- `pdfjs-dist` loads in the VS Code extension host.
- `pdfjs-dist` optional canvas package stays out of the `.vsix`.

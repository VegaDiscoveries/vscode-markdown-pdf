# CLI work: progress notes

Paused 2026-12-29. Design: [specs/2026-12-29-cli-and-browser-selftest-design.md](specs/2026-12-29-cli-and-browser-selftest-design.md).

## Resume here

```bash
node --test "test/unit/*.spec.js"     # 23 pass, 0 fail at the pause; needs Chrome or Edge and network access
```

Next task: the self-test (`core/selftest.js`, `selftest/`), test first. The `selftest/` folder exists
only if it was left behind empty; git does not track it.

## User instructions for this work

- Work on `main`.
- Build from the design doc, without a separate plan document.
- `npm install` is blocked for the agent; the user runs it.

## State of the code

`extension.js` is unchanged, so the extension behaves as version 1.8.5. The new code is not wired
into it, and the renderer exists in both `extension.js` and `core/render.js` until it is.

| File | Contents |
|---|---|
| `core/options.js` | Settings object built from the defaults in `package.json` |
| `core/render.js` | Markdown to HTML page |
| `core/convert.js` | `convert()`, output paths, diagram check, error classes |
| `core/pdfText.js` | Text of a PDF, through `pdfjs-dist` |
| `core/browser.js`, `core/browsers.json` | Browser candidates, selection rules, state file |
| `test/unit/` | Tests; `golden/` holds pages rendered by the `extension.js` of commit `375e256` |
| `package.json` | New setting `markdown-pdf.timeout` (default 60000) |

Unit tests are named `*.spec.js` because the VS Code test runner collects `*.test.js`.

## Remaining

1. **Self-test:** `selftest/selftest.md` (text and one small diagram), expected and forbidden words
   in an editable JSON file, `core/selftest.js` returning `{ version }` (`convert()` reports it
   through `onBrowser`).
2. **Orchestrator:** select a browser, convert, and on `BrowserError` call `invalidate()` and try
   once more. HTML output needs no browser. State directory `~/.vegadiscoveries/markdown-pdf`, with
   an environment variable override so tests stay out of the real one.
3. **CLI:** `cli.js` and settings loading with `jsonc-parser`, as in the design's Decisions table.
4. **Extension:** switch `extension.js` to the core and write the launcher on activation. Keep the
   setup wizard, Chromium download, macOS Chrome detection, timestamped export and
   instruction-file conversion (`convert()` accepts `text`, so no temporary `.md` copy is needed).
   Do not write the launcher from a development host.
5. **Packaging:** exclude `docs/**` and `node_modules/@napi-rs/**` in `.vscodeignore`; update
   README, CHANGELOG and version; add a `test:unit` script.
6. **Check the `.vsix` in VS Code:** manual export, convert-on-save, instruction files, and that
   `pdfjs-dist` loads in the extension host.

## Differences from the 1.8.5 renderer in `core/`

- Output names replace the file extension, not the first occurrence of `.md` in the path.
- Stylesheet paths become URLs through `url.pathToFileURL`; the golden pages have no user stylesheets.
- A diagram that does not render, a browser failure or a timeout throws.

## Findings

- The default `markdown-pdf.mermaidServer` is unpinned and served Mermaid 13.0.0 on 2026-12-29.
  Mermaid 13 puts `class="mermaid"` on the drawn SVG as well as on the source block.
- The bundled Chromium 80 cannot run current Mermaid; Chrome 159 and Edge 159 can
  (`node test/puppeteer-probe.js`).

## Not covered by tests

PNG, JPEG and HTML output, the timeout paths, and macOS or Linux.

## Open for the user

Whether to pin `mermaidServer` to a version, so that a new Mermaid release cannot change the result.

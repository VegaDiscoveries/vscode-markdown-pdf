# CLI work: progress notes

Updated 2026-12-29. Design: [specs/2026-12-29-cli-and-browser-selftest-design.md](specs/2026-12-29-cli-and-browser-selftest-design.md).

## State

The design is implemented as version 1.9.2: the extension and `cli.js` share `core/`.

```bash
npm run test:unit     # 47 pass; needs Chrome or Edge and network access
```

## 1.9.1

1.9.0 failed every export inside VS Code, because `pdfjs-dist` did not find its worker in the
extension host. `test/unit/pdfText.spec.js` covers this. Tests run under plain Node, so behaviour
that differs in the extension host needs its own simulation or a check in VS Code.

The `.vsix` leaves out `@napi-rs/canvas`, which the project folder has. `test/unit/preload-installed.js`
hides it, so that CLI tests see what an installed copy sees.

## Remaining

Check the packaged `.vsix` in VS Code. None of this has been run inside VS Code:

1. `npx vsce package`, then install the `.vsix`.
2. Manual export, timestamped export, convert-on-save and an instruction file.
3. `pdfjs-dist` loads in the extension host (the first export runs the self-test).
4. `%USERPROFILE%\.vegadiscoveries\markdown-pdf\mdpdf.cmd` exists and converts a report.

## Open problem: `Page crashed!` under parallel load

With the test files run in parallel, browsers crashed in 2 of 3 runs, in varying tests. Two serial
runs passed. `test:unit` therefore runs serially. The cause is unknown.

Effect outside tests: conversions started at the same time may fail. A crash during the self-test
also records that browser as failed for `retryFailedHours`.

## Known limits

- Offline, with no earlier passing self-test, a conversion fails even for a document without
  diagrams, because the self-test document has one.
- The default `markdown-pdf.mermaidServer` is unpinned (Mermaid 13.0.0 on 2026-12-29). Pinning it
  is the user's decision.
- PNG, JPEG, timeout paths, macOS and Linux have no tests.
- `npm audit` reports vulnerabilities in dependencies that predate this work.

## User instructions for this work

- Work on `main`.
- Build from the design doc, without a separate plan document.
- `npm install` is blocked for the agent; the user runs it.

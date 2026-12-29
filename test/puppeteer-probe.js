'use strict';
/*
 * Diagnostic: can this project's puppeteer-core drive a browser under standalone Node?
 *
 *   node test/puppeteer-probe.js [--browser=<path>]... [--mermaid=<url>]... [--keep]
 *
 * Runs outside VS Code. Each browser / Mermaid combination runs in its own child process
 * with a hard timeout, so a hang is reported as a failure instead of blocking the run.
 * PDFs are written to a temporary directory, deleted afterwards unless --keep is given.
 *
 * Exit code: 0 if at least one browser passes every render iteration, otherwise 1.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const url = require('url');
const childProcess = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const manifest = require(path.join(ROOT, 'package.json'));

// --- editable settings -------------------------------------------------------
const ITERATIONS = 3;           // launch/render/close cycles per combination
const STEP_TIMEOUT_MS = 30000;  // per puppeteer operation
const CHILD_TIMEOUT_MS = 180000;

const DEFAULT_MERMAID = manifest.contributes.configuration.properties['markdown-pdf.mermaidServer'].default;
const ALTERNATE_MERMAID = [
  'https://unpkg.com/mermaid@10/dist/mermaid.min.js',
  'https://unpkg.com/mermaid@9/dist/mermaid.min.js'
];

const SYSTEM_BROWSERS = [
  [process.env['ProgramFiles'], 'Google/Chrome/Application/chrome.exe'],
  [process.env['ProgramFiles(x86)'], 'Google/Chrome/Application/chrome.exe'],
  [process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'],
  [process.env['ProgramFiles'], 'Microsoft/Edge/Application/msedge.exe'],
  ['/Applications', 'Google Chrome.app/Contents/MacOS/Google Chrome'],
  ['/usr/bin', 'google-chrome'],
  ['/usr/bin', 'chromium']
];
// -----------------------------------------------------------------------------

function argValues(name) {
  const prefix = '--' + name + '=';
  return process.argv.filter(a => a.startsWith(prefix)).map(a => a.slice(prefix.length));
}

/* Chromium downloaded by puppeteer, in this project or in an installed copy of the extension. */
function bundledBrowsers() {
  const roots = [{ label: 'project bundled', dir: ROOT }];
  const extensions = path.join(os.homedir(), '.vscode', 'extensions');
  const idPrefix = (manifest.publisher + '.' + manifest.name + '-').toLowerCase();
  if (fs.existsSync(extensions)) {
    fs.readdirSync(extensions)
      .filter(n => n.toLowerCase().startsWith(idPrefix))
      .forEach(n => roots.push({ label: 'bundled with ' + n, dir: path.join(extensions, n) }));
  }

  const layouts = ['chrome-win/chrome.exe', 'chrome-linux/chrome',
    'chrome-mac/Chromium.app/Contents/MacOS/Chromium'];
  const found = [];
  roots.forEach(root => {
    const store = path.join(root.dir, 'node_modules', 'puppeteer-core', '.local-chromium');
    if (!fs.existsSync(store)) return;
    fs.readdirSync(store).forEach(revision => {
      layouts.map(l => path.join(store, revision, l))
        .filter(p => fs.existsSync(p))
        .forEach(p => found.push({ label: root.label, path: p }));
    });
  });
  return found;
}

function findBrowsers() {
  const requested = argValues('browser');
  if (requested.length) {
    return requested.map(p => ({ label: 'requested', path: p }));
  }
  const system = SYSTEM_BROWSERS
    .filter(([base]) => base)
    .map(([base, rel]) => ({ label: 'system', path: path.join(base, rel) }))
    .filter(b => fs.existsSync(b.path));
  return bundledBrowsers().concat(system);
}

/* Same template and page structure the extension renders. */
function sampleHtml(mermaidUrl) {
  const mustache = require(path.join(ROOT, 'node_modules', 'mustache'));
  const template = fs.readFileSync(path.join(ROOT, 'template', 'template.html'), 'utf-8');
  const content = '<h1>Probe</h1><table><tr><th>a</th><th>b</th></tr><tr><td>1</td><td>2</td></tr></table>'
    + '<pre><code>const x = 1;</code></pre>'
    + '<div class="mermaid">graph TD\n  A[Start] --> B{Check}\n  B -->|ok| C[Done]</div>';
  return mustache.render(template, {
    title: 'probe',
    style: '',
    content: content,
    mermaid: '<script src="' + mermaidUrl + '"></script>'
  });
}

function report(event) {
  process.stdout.write(JSON.stringify(event) + '\n');
}

/* Child process: one browser, one Mermaid URL, ITERATIONS cycles. */
async function runChild(job) {
  report({ stage: 'require puppeteer-core' });
  const puppeteer = require(path.join(ROOT, 'node_modules', 'puppeteer-core'));
  const htmlFile = path.join(job.outDir, 'probe.html');
  fs.writeFileSync(htmlFile, sampleHtml(job.mermaid), 'utf-8');

  for (let i = 1; i <= ITERATIONS; i++) {
    let browser;
    const started = Date.now();
    try {
      report({ stage: 'launch' });
      browser = await puppeteer.launch({
        executablePath: job.browser,
        args: ['--lang=en-US', '--no-sandbox', '--disable-setuid-sandbox'],
        timeout: STEP_TIMEOUT_MS
      });
      const version = await browser.version();
      const page = await browser.newPage();
      page.setDefaultTimeout(STEP_TIMEOUT_MS);
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(String(e.message || e).split('\n')[0]));

      report({ stage: 'load page' });
      await page.goto(url.pathToFileURL(htmlFile).href, { waitUntil: 'networkidle0' });

      report({ stage: 'check mermaid' });
      const diagram = await page.evaluate(() => {
        const svg = document.querySelector('.mermaid svg');
        if (!svg) return 'not rendered';
        return /syntax error/i.test(svg.textContent) ? 'error diagram' : 'rendered';
      });

      report({ stage: 'print pdf' });
      const pdfFile = path.join(job.outDir, 'probe-' + i + '.pdf');
      await page.pdf({
        path: pdfFile,
        format: 'A4',
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        footerTemplate: '<div style="font-size:9px;margin:0 auto"><span class="pageNumber"></span></div>',
        margin: { top: '1.5cm', bottom: '1cm', left: '1cm', right: '1cm' },
        timeout: STEP_TIMEOUT_MS
      });
      const bytes = fs.readFileSync(pdfFile);
      if (bytes.slice(0, 5).toString() !== '%PDF-') {
        throw new Error('output is not a PDF');
      }

      report({ stage: 'close' });
      await browser.close();
      browser = null;
      report({ result: 'pass', version, diagram, pageErrors, bytes: bytes.length, ms: Date.now() - started });
    } catch (error) {
      report({ result: 'fail', error: String(error.message || error).split('\n')[0] });
    } finally {
      if (browser) await browser.close().catch(() => {});
    }
  }
  report({ stage: 'waiting for node to exit' });
}

function killTree(child) {
  if (process.platform === 'win32') {
    childProcess.spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  } else {
    process.kill(-child.pid, 'SIGKILL');
  }
}

function runCombination(browser, mermaid, outDir) {
  return new Promise(resolve => {
    fs.mkdirSync(outDir, { recursive: true });
    const job = JSON.stringify({ browser: browser.path, mermaid, outDir });
    const child = childProcess.spawn(process.execPath, [__filename, '--child', job],
      { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let errors = '';
    let timedOut = false;
    child.stdout.on('data', d => { output += d; });
    child.stderr.on('data', d => { errors += d; });
    const timer = setTimeout(() => { timedOut = true; killTree(child); }, CHILD_TIMEOUT_MS);

    child.on('close', code => {
      clearTimeout(timer);
      const events = output.split('\n').filter(Boolean).map(l => JSON.parse(l));
      const runs = events.filter(e => e.result);
      const stages = events.filter(e => e.stage);
      const lastStage = stages.length ? stages[stages.length - 1].stage : 'startup';
      let problem = null;
      if (timedOut) problem = 'hung at "' + lastStage + '"';
      else if (code !== 0) problem = 'node exited ' + code + ' at "' + lastStage + '": ' + errors.trim().split('\n')[0];
      resolve({ runs, problem, warnings: errors.trim() });
    });
  });
}

async function main() {
  const browsers = findBrowsers();
  const mermaidUrls = argValues('mermaid').length
    ? argValues('mermaid')
    : [DEFAULT_MERMAID].concat(ALTERNATE_MERMAID);
  const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mdpdf-probe-'));

  console.log('node ' + process.version + ', puppeteer-core '
    + require(path.join(ROOT, 'node_modules', 'puppeteer-core', 'package.json')).version);
  if (!browsers.length) console.log('No browser found. Pass --browser=<path>.');

  let anyBrowserPassed = false;
  let n = 0;
  for (const browser of browsers) {
    console.log('\n' + browser.label + ': ' + browser.path);
    for (const mermaid of mermaidUrls) {
      const r = await runCombination(browser, mermaid, path.join(outRoot, String(++n)));
      const passed = r.runs.filter(x => x.result === 'pass');
      const ok = passed.length === ITERATIONS && !r.problem;
      anyBrowserPassed = anyBrowserPassed || ok;

      console.log('  mermaid ' + mermaid);
      console.log('    pdf: ' + (ok ? 'PASS' : 'FAIL') + ' ' + passed.length + '/' + ITERATIONS
        + (passed.length ? ' (' + passed[0].version + ', ' + passed.map(x => x.ms + 'ms').join(' ') + ')' : ''));
      if (passed.length) {
        console.log('    diagram: ' + Array.from(new Set(passed.map(x => x.diagram))).join(', '));
        passed[0].pageErrors.forEach(e => console.log('    page error: ' + e));
      }
      r.runs.filter(x => x.result === 'fail').forEach(x => console.log('    error: ' + x.error));
      if (r.problem) console.log('    ' + r.problem);
      if (r.warnings && !r.problem) console.log('    stderr: ' + r.warnings.split('\n')[0]);
    }
  }

  if (process.argv.includes('--keep')) console.log('\nPDFs kept in ' + outRoot);
  else fs.rmSync(outRoot, { recursive: true, force: true, maxRetries: 5 });
  process.exitCode = anyBrowserPassed ? 0 : 1;
}

if (process.argv[2] === '--child') {
  runChild(JSON.parse(process.argv[3])).catch(e => { console.error(e.message); process.exitCode = 1; });
} else {
  main().catch(e => { console.error(e); process.exitCode = 1; });
}

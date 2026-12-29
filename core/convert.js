'use strict';
// Markdown -> html / pdf / png / jpeg. No dependency on VS Code. Throws on every failure.
const fs = require('fs');
const os = require('os');
const path = require('path');
const url = require('url');
const { renderHtml } = require('./render');

class BrowserError extends Error {}
class DiagramError extends BrowserError {}
class ScriptUnavailableError extends Error {}
for (const type of [BrowserError, DiagramError, ScriptUnavailableError]) type.prototype.name = type.name;

const TYPES = ['html', 'pdf', 'png', 'jpeg'];
let tempCount = 0;

/*
 * env: { outputDirectory?, workspaceRoot?, markdownStyles?, language?, warn? }
 */
function resolveOutputPath(file, type, env, relativeToFile, suffix) {
  const parsed = path.parse(file);
  const name = parsed.name + (suffix || '') + '.' + type;
  const directory = env.outputDirectory || '';
  if (!directory) {
    return path.join(parsed.dir, name);
  }

  let target;
  if (directory.indexOf('~') === 0) {
    target = directory.replace(/^~/, os.homedir());
  } else if (path.isAbsolute(directory)) {
    if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
      throw new Error('The markdown-pdf.outputDirectory directory does not exist: ' + directory);
    }
    target = directory;
  } else if (relativeToFile === false && env.workspaceRoot) {
    target = path.join(env.workspaceRoot, directory);
  } else {
    target = path.join(parsed.dir, directory);
  }
  fs.mkdirSync(target, { recursive: true });
  return path.join(target, name);
}

/*
 * request: { file, text?, type, options, env, browserPath?, suffix?, onBrowser? }
 * Returns the path of the written file.
 */
async function convert(request) {
  const { file, type, options } = request;
  const env = request.env || {};
  if (TYPES.indexOf(type) < 0) {
    throw new Error('Supported formats: ' + TYPES.join(', ') + '. Got: ' + type);
  }
  const text = request.text === undefined ? fs.readFileSync(file, 'utf-8') : request.text;
  const html = renderHtml({ file, text, type, options, env });
  const output = resolveOutputPath(file, type, env, options.outputDirectoryRelativePathFile, request.suffix);

  if (type === 'html') {
    fs.writeFileSync(output, html, 'utf-8');
    return output;
  }

  const source = path.parse(file);
  const temporary = path.join(source.dir, source.name + '_' + process.pid + '_' + (++tempCount) + '_tmp.html');
  fs.writeFileSync(temporary, html, 'utf-8');
  try {
    await print(temporary, output, request, env);
  } finally {
    if (!options.debug) fs.rmSync(temporary, { force: true });
  }
  return output;
}

async function print(htmlFile, output, request, env) {
  const { type, options, browserPath } = request;
  const puppeteer = require('puppeteer-core');
  const timeout = options.timeout;
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: browserPath || options.executablePath || puppeteer.executablePath(),
      args: ['--lang=' + (env.language || 'en'), '--no-sandbox', '--disable-setuid-sandbox'],
      timeout: timeout
    });
    if (request.onBrowser) request.onBrowser(await browser.version());
    const page = await browser.newPage();
    page.setDefaultTimeout(timeout);

    let scriptFailed = false;
    const isScript = r => r.url() === options.mermaidServer || r.resourceType() === 'script';
    page.on('requestfailed', r => { if (isScript(r)) scriptFailed = true; });
    page.on('response', r => { if (isScript(r.request()) && r.status() >= 400) scriptFailed = true; });

    await page.goto(url.pathToFileURL(htmlFile).href, { waitUntil: 'networkidle0', timeout: timeout });
    await checkDiagrams(page, () => scriptFailed, timeout);

    if (type === 'pdf') {
      await page.pdf(pdfOptions(output, options, timeout));
    } else {
      await page.screenshot(screenshotOptions(output, type, options));
    }
  } catch (error) {
    if (error instanceof ScriptUnavailableError || error instanceof BrowserError) throw error;
    throw new BrowserError(error.message);
  } finally {
    if (browser) await close(browser);
  }
}

/*
 * A document with mermaid blocks must have every one of them drawn.
 * ":not(svg)" because mermaid 13 also gives the drawn svg the class "mermaid".
 */
async function checkDiagrams(page, scriptFailed, timeout) {
  const count = await page.evaluate(() => document.querySelectorAll('.mermaid:not(svg)').length);
  if (!count) return;

  if (!await page.evaluate(() => typeof window.mermaid !== 'undefined')) {
    if (scriptFailed()) {
      throw new ScriptUnavailableError('The mermaid script could not be downloaded (markdown-pdf.mermaidServer).');
    }
    throw new DiagramError('Diagram not rendered: this browser cannot run the mermaid script.');
  }
  try {
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('.mermaid:not(svg)')).every(e => e.querySelector('svg')),
      { timeout: timeout });
  } catch (error) {
    throw new DiagramError('Diagram not rendered within ' + timeout + ' ms.');
  }
  const broken = await page.evaluate(() =>
    document.querySelectorAll('.mermaid svg[aria-roledescription="error"], .mermaid svg .error-icon').length);
  if (broken) {
    throw new DiagramError('Diagram not rendered: mermaid reported an error in the diagram source.');
  }
}

/* close() can hang on a wedged browser, so the process is killed if it does. */
async function close(browser) {
  let timer;
  const gaveUp = new Promise(resolve => { timer = setTimeout(resolve, 5000, true); });
  const stuck = await Promise.race([browser.close().then(() => false, () => true), gaveUp]);
  clearTimeout(timer);
  if (stuck && browser.process()) browser.process().kill();
}

function pdfOptions(output, options, timeout) {
  const useFormat = !options.width && !options.height;
  return {
    path: output,
    scale: options.scale,
    displayHeaderFooter: options.displayHeaderFooter,
    headerTemplate: transformTemplate(options.headerTemplate || ''),
    footerTemplate: transformTemplate(options.footerTemplate || ''),
    printBackground: options.printBackground,
    landscape: options.orientation === 'landscape',
    pageRanges: options.pageRanges || '',
    format: useFormat ? options.format || 'A4' : '',
    width: options.width || '',
    height: options.height || '',
    margin: {
      top: options.margin.top || '',
      right: options.margin.right || '',
      bottom: options.margin.bottom || '',
      left: options.margin.left || ''
    },
    timeout: timeout
  };
}

function screenshotOptions(output, type, options) {
  const clip = options.clip;
  const values = [clip.x, clip.y, clip.width, clip.height].map(v => v || null);
  const result = {
    path: output,
    quality: type === 'jpeg' ? options.quality || 100 : undefined,
    fullPage: values.some(v => v === null),
    omitBackground: options.omitBackground
  };
  if (!result.fullPage) {
    result.clip = { x: values[0], y: values[1], width: values[2], height: values[3] };
  }
  return result;
}

/* Replaces %%ISO-DATETIME%%, %%ISO-DATE%% and %%ISO-TIME%% in a header or footer template. */
function transformTemplate(template) {
  const now = new Date().toISOString();
  return template
    .replace('%%ISO-DATETIME%%', now.slice(0, 19).replace('T', ' '))
    .replace('%%ISO-DATE%%', now.slice(0, 10))
    .replace('%%ISO-TIME%%', now.slice(11, 19));
}

module.exports = { convert, resolveOutputPath, BrowserError, DiagramError, ScriptUnavailableError };

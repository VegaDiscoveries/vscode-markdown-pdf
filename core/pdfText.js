'use strict';
const fs = require('fs');
const url = require('url');

/* pdfjs itself failed, which says nothing about the PDF or the browser that printed it. */
class PdfReaderError extends Error {}
PdfReaderError.prototype.name = 'PdfReaderError';

const moduleUrl = name => url.pathToFileURL(require.resolve('pdfjs-dist/legacy/build/' + name)).href;

/*
 * On load, pdfjs warns that it cannot draw pages without @napi-rs/canvas, which is not
 * packaged because only text is read here. Those messages alone are dropped.
 */
const CANVAS_WARNING = /@napi-rs\/canvas|Cannot polyfill/;

async function importQuietly() {
  const log = console.log;
  console.log = (...args) => { if (!CANVAS_WARNING.test(args[0])) log(...args); };
  try {
    return await import(moduleUrl('pdf.mjs'));
  } finally {
    console.log = log;
  }
}

let loading;
function loadPdfjs() {
  // shared, so that overlapping reads never swap console.log twice
  loading = loading || importQuietly().then(configure);
  return loading;
}

function configure(pdfjs) {
  // pdfjs finds its worker by itself only in plain Node, not in VS Code's extension host
  pdfjs.GlobalWorkerOptions.workerSrc = moduleUrl('pdf.worker.mjs');
  return pdfjs;
}

/* The text of every page, with runs of whitespace collapsed. */
async function readPdfText(file) {
  const data = new Uint8Array(fs.readFileSync(file));
  let task;
  try {
    const pdfjs = await loadPdfjs();
    task = pdfjs.getDocument({ data, verbosity: 0 });
    const document = await task.promise;
    const pages = [];
    for (let n = 1; n <= document.numPages; n++) {
      const content = await (await document.getPage(n)).getTextContent();
      pages.push(content.items.map(i => i.str + (i.hasEOL ? ' ' : '')).join(''));
    }
    return pages.join(' ').replace(/\s+/g, ' ');
  } catch (error) {
    if (error.name === 'InvalidPDFException') throw error;
    throw new PdfReaderError('Cannot read the PDF text: ' + error.message);
  } finally {
    if (task) await task.destroy();
  }
}

module.exports = { readPdfText, PdfReaderError };

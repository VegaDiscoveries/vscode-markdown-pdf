'use strict';
const fs = require('fs');
const url = require('url');

/* The text of every page, with runs of whitespace collapsed. */
async function readPdfText(file) {
  const pdfjs = await import(url.pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const task = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(file)), verbosity: 0 });
  try {
    const document = await task.promise;
    const pages = [];
    for (let n = 1; n <= document.numPages; n++) {
      const content = await (await document.getPage(n)).getTextContent();
      pages.push(content.items.map(i => i.str + (i.hasEOL ? ' ' : '')).join(''));
    }
    return pages.join(' ').replace(/\s+/g, ' ');
  } finally {
    await task.destroy();
  }
}

module.exports = { readPdfText };

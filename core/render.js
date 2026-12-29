'use strict';
// Markdown -> complete HTML page. No dependency on VS Code.
const fs = require('fs');
const os = require('os');
const path = require('path');
const url = require('url');

const ROOT = path.join(__dirname, '..');

/*
 * env: { workspaceRoot?, markdownStyles?, warn? }
 */
function renderHtml({ file, text, type, options, env }) {
  return makeHtml(convertMarkdownToHtml(file, type, text, options, env || {}), file, options, env || {});
}

function convertMarkdownToHtml(filename, type, text, options, env) {
  const grayMatter = require('gray-matter');
  const matterParts = grayMatter(text);
  const warn = env.warn || function () {};

  const hljs = require('highlight.js');
  const md = require('markdown-it')({
    html: true,
    breaks: setBooleanValue(matterParts.data.breaks, options.breaks),
    highlight: function (str, lang) {
      if (lang && lang.match(/\bmermaid\b/i)) {
        return `<div class="mermaid">${str}</div>`;
      }
      if (lang && hljs.getLanguage(lang)) {
        try {
          str = hljs.highlight(lang, str, true).value;
        } catch (error) {
          str = md.utils.escapeHtml(str);
          warn('markdown-it:highlight: ' + error.message);
        }
      } else {
        str = md.utils.escapeHtml(str);
      }
      return '<pre class="hljs"><code><div>' + str + '</div></code></pre>';
    }
  });

  // convert the img src of the markdown
  const cheerio = require('cheerio');
  const defaultRender = md.renderer.rules.image;
  md.renderer.rules.image = function (tokens, idx, opts, envArg, self) {
    const token = tokens[idx];
    let href = token.attrs[token.attrIndex('src')][1];
    if (type === 'html') {
      href = decodeURIComponent(href).replace(/("|')/g, '');
    } else {
      href = convertImgPath(href, filename);
    }
    token.attrs[token.attrIndex('src')][1] = href;
    return defaultRender(tokens, idx, opts, envArg, self);
  };

  if (type !== 'html') {
    // convert the img src of the html
    md.renderer.rules.html_block = function (tokens, idx) {
      const $ = cheerio.load(tokens[idx].content);
      $('img').each(function () {
        $(this).attr('src', convertImgPath($(this).attr('src'), filename));
      });
      return $.html();
    };
  }

  md.use(require('markdown-it-checkbox'));

  if (setBooleanValue(matterParts.data.emoji, options.emoji)) {
    const defs = require(path.join(ROOT, 'data', 'emoji.json'));
    md.use(require('markdown-it-emoji'), { defs: defs });
    md.renderer.rules.emoji = function (token, idx) {
      const emoji = token[idx].markup;
      const image = path.join(ROOT, 'node_modules', 'emoji-images', 'pngs', emoji + '.png');
      const data = fs.existsSync(image) ? fs.readFileSync(image).toString('base64') : '';
      return data
        ? '<img class="emoji" alt="' + emoji + '" src="data:image/png;base64,' + data + '" />'
        : ':' + emoji + ':';
    };
  }

  // toc
  md.use(require('markdown-it-named-headers'), { slugify: slug });

  md.use(require('markdown-it-container'), '', {
    validate: function (name) {
      return name.trim().length;
    },
    render: function (tokens, idx) {
      if (tokens[idx].info.trim() !== '') {
        return `<div class="${tokens[idx].info.trim()}">\n`;
      }
      return `</div>\n`;
    }
  });

  md.use(require('markdown-it-plantuml'), {
    openMarker: matterParts.data.plantumlOpenMarker || options.plantumlOpenMarker || '@startuml',
    closeMarker: matterParts.data.plantumlCloseMarker || options.plantumlCloseMarker || '@enduml',
    server: options.plantumlServer || ''
  });

  // the syntax is :[alt-text](relative-path-to-file.md)
  if (options['markdown-it-include'].enable) {
    md.use(require('markdown-it-include'), {
      root: path.dirname(filename),
      includeRe: /:\[.+\]\((.+\..+)\)/i
    });
  }

  return md.render(matterParts.content);
}

/*
 * https://github.com/microsoft/vscode/blob/ca4ceeb87d4ff935c52a7af0671ed9779657e7bd/extensions/markdown-language-features/src/slugify.ts#L26
 */
function slug(string) {
  return encodeURI(
    string.trim()
      .toLowerCase()
      .replace(/\s+/g, '-') // Replace whitespace with -
      .replace(/[\]\[\!\'\#\$\%\&\(\)\*\+\,\.\/\:\;\<\=\>\?\@\\\^\_\{\|\}\~\`。，、；：？！…—·ˉ¨‘’“”々～‖∶＂＇｀｜〃〔〕〈〉《》「」『』．〖〗【】（）［］｛｝]/g, '') // Remove known punctuators
      .replace(/^\-+/, '') // Remove leading -
      .replace(/\-+$/, '') // Remove trailing -
  );
}

function makeHtml(content, file, options, env) {
  const template = fs.readFileSync(path.join(ROOT, 'template', 'template.html'), 'utf-8');
  return require('mustache').render(template, {
    title: path.basename(file),
    style: readStyles(file, options, env),
    content: content,
    mermaid: '<script src="' + (options.mermaidServer || '') + '"></script>'
  });
}

function setBooleanValue(a, b) {
  if (a === false) {
    return false;
  }
  return a || b;
}

function convertImgPath(src, filename) {
  let href = decodeURIComponent(src)
    .replace(/("|')/g, '')
    .replace(/\\/g, '/')
    .replace(/#/g, '%23');
  const protocol = url.parse(href).protocol;
  if (protocol === 'file:' && href.indexOf('file:///') !== 0) {
    return href.replace(/^file:\/\//, 'file:///');
  }
  if (protocol === 'file:') {
    return href;
  }
  if (!protocol || path.isAbsolute(href)) {
    href = path.resolve(path.dirname(filename), href).replace(/\\/g, '/').replace(/#/g, '%23');
    if (href.indexOf('//') === 0) {
      return 'file:' + href;
    }
    if (href.indexOf('/') === 0) {
      return 'file://' + href;
    }
    return 'file:///' + href;
  }
  return src;
}

function makeCss(filename) {
  const css = fs.existsSync(filename) ? fs.readFileSync(filename, 'utf-8') : '';
  return css ? '\n<style>\n' + css + '\n</style>\n' : '';
}

function readStyles(file, options, env) {
  let style = '';
  const link = href => '<link rel="stylesheet" href="' + fixHref(file, href, options, env) + '" type="text/css">';

  // 1. the VS Code markdown style, 2. the markdown.styles setting
  if (options.includeDefaultStyles) {
    style += makeCss(path.join(ROOT, 'styles', 'markdown.css'));
    (env.markdownStyles || []).forEach(href => { style += link(href); });
  }

  // 3. highlight.js
  if (options.highlight) {
    style += options.highlightStyle
      ? makeCss(path.join(ROOT, 'node_modules', 'highlight.js', 'styles', options.highlightStyle))
      : makeCss(path.join(ROOT, 'styles', 'tomorrow.css'));
  }

  // 4. markdown-pdf, 5. the markdown-pdf.styles setting
  if (options.includeDefaultStyles) {
    style += makeCss(path.join(ROOT, 'styles', 'markdown-pdf.css'));
  }
  (Array.isArray(options.styles) ? options.styles : []).forEach(href => { style += link(href); });

  return style;
}

function fixHref(file, href, options, env) {
  if (!href || /^https?:/i.test(href)) {
    return href;
  }
  const asUrl = p => url.pathToFileURL(p).href;
  if (href.indexOf('~') === 0) {
    return asUrl(href.replace(/^~/, os.homedir()));
  }
  if (path.isAbsolute(href)) {
    return asUrl(href);
  }
  if (options.stylesRelativePathFile === false && env.workspaceRoot) {
    return asUrl(path.join(env.workspaceRoot, href));
  }
  return asUrl(path.join(path.dirname(file), href));
}

module.exports = { renderHtml };

// Exporta report/chapters/capitulos-completo.md a PDF usando Google Chrome o Edge, sin dependencias.
// Uso: node scripts/build-report.js && node scripts/export-pdf.js [tb2]
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const BUNDLE = path.join(ROOT, 'report', 'chapters', 'capitulos-completo.md');
const DELIVERY = process.argv[2] || 'tb2';
const OUT = path.join(ROOT, 'deliverables', `upc-pre-202620-1asi0730-8084-trazzalabs-report-${DELIVERY}.pdf`);

const HTML_TAGS = /^\/?(a|br|div|em|strong|code|b|i|u|p|ul|ol|li|table|thead|tbody|tr|td|th|img|span|sub|sup|hr)(?=[\s/>]|$)/i;
const escapeText = (s) => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAll = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// --- Formato en línea ---
function inline(src) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = src
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (m, t, code) => keep(`<code>${escapeAll(code.trim())}</code>`))
    .replace(/\\([\\`*_{}[\]()#+\-.!|<>])/g, (m, c) => keep(escapeAll(c)))
    .replace(/<(https?:\/\/[^>\s]+)>/g, (m, u) => keep(`<a href="${u}">${escapeAll(u)}</a>`))
    .replace(/<[^<>]*>/g, (tag) => (HTML_TAGS.test(tag.slice(1, -1)) ? keep(tag) : tag))
    .replace(/!\[([^\]]*)\]\(\s*<?((?:[^()\s]|\([^()]*\))+(?:\s[^()"]+)*?)>?(?:\s+"[^"]*")?\s*\)/g,
      (m, alt, u) => keep(`<img src="${u.replace(/ /g, '%20')}" alt="${escapeAll(alt)}">`))
    .replace(/\[((?:[^[\]]|\[[^\]]*\])*)\]\(\s*((?:[^()\s]|\([^()]*\))+)(?:\s+"[^"]*")?\s*\)/g,
      (m, label, u) => keep(`<a href="${u}">`) + label + keep('</a>'))
    .replace(/(^|[\s(|:])(https?:\/\/[^\s<>|)\u0000]+[^\s<>|).,;:*\u0000])/g,
      (m, pre, u) => pre + keep(`<a href="${u}">${escapeAll(u)}</a>`));
  s = escapeText(s)
    .replace(/\*\*([^\s](?:[\s\S]*?[^\s])?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![\w*])\*([^\s*](?:[^*]*?[^\s*])?)\*(?![\w*])/g, '<em>$1</em>')
    .replace(/(?<![\p{L}\p{N}_])_([^\s_](?:[^_]*?[^\s_])?)_(?![\p{L}\p{N}_])/gu, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
  while (/\u0000\d+\u0000/.test(s)) s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => kept[+i]);
  return s;
}

// --- Anclas con el mismo algoritmo que build-report.js ---
const seen = new Map();
function slug(text) {
  const s = text.replace(/[`*_]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim().toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
  const n = seen.get(s) || 0;
  seen.set(s, n + 1);
  return n === 0 ? s : `${s}-${n}`;
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*(```+|~~~+)/;
const cells = (row) => row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
const isDivider = (l) => l !== undefined && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(l) && l.includes('|');
const startsBlock = (l, next) =>
  /^\s*$/.test(l) || FENCE.test(l) || /^#{1,6}\s/.test(l) || /^\s*>/.test(l) || LIST.test(l) ||
  /^\s*<\/?(table|div|p|br|hr|ul|ol)\b/i.test(l) || (/^\s*\|/.test(l) && isDivider(next)) || /^\s*!?\[!\[|^\s*!\[/.test(l);

function render(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let m;
    if (/^\s*$/.test(line)) { i++; continue; }
    if ((m = FENCE.exec(line))) {
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(m[1]); i++) code.push(lines[i]);
      i++;
      out.push(`<pre><code>${escapeAll(code.join('\n'))}</code></pre>`);
    } else if (/^\s*<table\b/i.test(line)) {
      let depth = 0;
      do {
        depth += (lines[i].match(/<table\b/gi) || []).length - (lines[i].match(/<\/table>/gi) || []).length;
        out.push(lines[i++]);
      } while (i < lines.length && depth > 0);
    } else if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      out.push(`<h${m[1].length} id="${slug(m[2])}">${inline(m[2])}</h${m[1].length}>`);
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push('<hr>'); i++;
    } else if (/^\s*<\/?(div|p|br|hr|ul|ol|li)\b[^>]*>/i.test(line)) {
      out.push(line); i++;
    } else if (/^\s*>/.test(line)) {
      const quote = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${render(quote)}</blockquote>`);
    } else if (/^\s*\|/.test(line) && isDivider(lines[i + 1])) {
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      const row = (r, tag) => `<tr>${head.map((_, k) => `<${tag}>${inline(r[k] || '')}</${tag}>`).join('')}</tr>`;
      out.push(`<table class="cols-${Math.min(head.length, 9)}"><thead>${row(head, 'th')}</thead><tbody>${rows.map((r) => row(r, 'td')).join('')}</tbody></table>`);
    } else if ((m = LIST.exec(line))) {
      const base = m[1].length;
      const ordered = /\d/.test(m[2]);
      const start = ordered ? parseInt(m[2], 10) : 1;
      const items = [];
      while (i < lines.length) {
        const item = LIST.exec(lines[i]);
        if (item && item[1].length <= base + 1) {
          if (item[1].length < base || /\d/.test(item[2]) !== ordered) break;
          items.push([item[3]]); i++;
        } else if (/^\s*$/.test(lines[i])) {
          let j = i + 1;
          while (j < lines.length && /^\s*$/.test(lines[j])) j++;
          const next = j < lines.length ? lines[j] : '';
          const nextItem = LIST.exec(next);
          const indented = next.length - next.trimStart().length > base;
          if (!indented && !(nextItem && nextItem[1].length === base && /\d/.test(nextItem[2]) === ordered)) break;
          if (items.length) items[items.length - 1].push('');
          i = j;
        } else if (lines[i].length - lines[i].trimStart().length > base || !startsBlock(lines[i], lines[i + 1])) {
          items[items.length - 1].push(lines[i++]);
        } else break;
      }
      const li = items.map(([first, ...rest]) => {
        const indents = rest.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length);
        const cut = indents.length ? Math.min(...indents) : 0;
        const body = render([first, ...rest.map((l) => l.slice(cut))]).replace(/^<p>([\s\S]*?)<\/p>/, '$1');
        return `<li>${body}</li>`;
      }).join('');
      out.push(ordered ? `<ol start="${start}">${li}</ol>` : `<ul>${li}</ul>`);
    } else {
      const para = [lines[i++]];
      const alone = /^\s*(\[?!\[)/.test(para[0]);
      while (!alone && i < lines.length && !startsBlock(lines[i], lines[i + 1])) para.push(lines[i++]);
      const text = para.map((l, k) => (k < para.length - 1 && / {2,}$|\\$/.test(l) ? l.replace(/\\?\s*$/, '<br>') : l.trim())).join('\n');
      out.push(`<p>${inline(text)}</p>`);
    }
  }
  return out.join('\n');
}

const CSS = `
@page { size: A4; margin: 16mm 14mm; }
body { font-family: "Segoe UI", Arial, sans-serif; font-size: 10pt; line-height: 1.45; color: #1f2328; margin: 0; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 14px 0 8px; break-after: avoid; }
h2 { font-size: 16pt; border-bottom: 1px solid #d0d7de; padding-bottom: 4px; }
h3 { font-size: 13.5pt; } h4 { font-size: 12pt; } h5, h6 { font-size: 11pt; }
a { color: #0969da; text-decoration: none; overflow-wrap: anywhere; }
img { max-width: 100%; max-height: 235mm; break-inside: avoid; }
table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; font-size: 8.5pt; }
th, td { border: 1px solid #d0d7de; padding: 3px 5px; vertical-align: top; text-align: left; overflow-wrap: break-word; }
th { background: #f6f8fa; } tr { break-inside: avoid; }
table.cols-6, table.cols-7, table.cols-8, table.cols-9 { font-size: 7pt; }
td code, th code { overflow-wrap: anywhere; }
code { font-family: Consolas, monospace; font-size: 0.92em; background: #f6f8fa; padding: 0 2px; }
pre { background: #f6f8fa; border: 1px solid #d0d7de; padding: 8px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 8pt; }
pre code { padding: 0; }
blockquote { margin: 8px 0; padding: 0 10px; border-left: 3px solid #d0d7de; color: #57606a; }
div[align="center"] { text-align: center; } div[align="center"] table { margin-left: auto; margin-right: auto; width: auto; }
`;

// El relleno de <br> al final de la carátula solo sirve en GitHub; en el PDF genera una página en blanco.
const markdown = fs.readFileSync(BUNDLE, 'utf8').replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '')
  .replace(/(?:<br\s*\/?>\s*){5,}(?=<\/div>)/g, '');
const body = render(markdown.split('\n'));
const base = pathToFileURL(path.dirname(BUNDLE) + path.sep).href;
// <base> resolvería las anclas internas contra la carpeta, por eso las imágenes se convierten a rutas absolutas.
const resolved = body.replace(/(<img[^>]*?\ssrc=")(?!https?:|data:|file:)([^"]+)/g, (m, a, p) => a + new URL(p, base).href);

const missing = [...resolved.matchAll(/<img[^>]*?\ssrc="(file:[^"]+)"/g)].map((m) => new URL(m[1])).filter((u) => !fs.existsSync(u)).map((u) => u.pathname);
const ids = new Set([...resolved.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const broken = [...resolved.matchAll(/<a href="#([^"]*)"/g)].map((m) => m[1]).filter((a) => !ids.has(decodeURIComponent(a)));
console.log(`Imágenes no encontradas: ${missing.length} | Anclas internas rotas: ${broken.length}`);
[...missing, ...broken].forEach((x) => console.log('  ' + x));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vigia-pdf-'));
const htmlFile = path.join(tmp, 'informe.html');
fs.writeFileSync(htmlFile, `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Vigía – Informe del Trabajo Final</title><style>${CSS}</style></head><body>${resolved}</body></html>`);

const browser = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error('No se encontró Chrome ni Edge (define CHROME_PATH).');

cp.execFileSync(browser, [
  '--headless=new', '--disable-gpu', `--user-data-dir=${path.join(tmp, 'perfil')}`, '--no-pdf-header-footer',
  '--virtual-time-budget=60000', `--print-to-pdf=${OUT}`, pathToFileURL(htmlFile).href,
], { stdio: 'ignore', timeout: 240000 });
console.log(`PDF: ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB)`);
console.log(`HTML intermedio: ${htmlFile}`);

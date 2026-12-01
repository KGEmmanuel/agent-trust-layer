// Builds the ATL specification PDFs (FR + EN) with headless Chrome.
// Two passes: the first lays the document out, the second writes the page numbers into the contents.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process'), { pathToFileURL } = require('url');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const OUT = path.resolve(__dirname, '..');
const INK = '#1F3A5F';

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" style="max-width:100%;height:auto" font-family="Arial, Helvetica, sans-serif" font-size="10">
<defs><marker id="ar" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#222"/></marker></defs>${body}</svg>`;
const box = (x, y, w, h, lines, o = {}) => {
  const lh = 12, y0 = y + h / 2 - ((lines.length - 1) * lh) / 2 + 3.5;
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${o.fill || '#fff'}" stroke="${o.stroke || '#222'}" stroke-width="${o.sw || 1}" ${o.dash ? 'stroke-dasharray="4 3"' : ''}/>` +
    lines.map((t, i) => `<text x="${x + w / 2}" y="${y0 + i * lh}" text-anchor="middle" fill="${o.color || '#111'}" ${i === 0 && !o.plain ? 'font-weight="bold"' : ''}>${esc(t)}</text>`).join('');
};
const arrow = (x1, y1, x2, y2, label, o = {}) => {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const lab = label ? (x1 === x2
    ? `<text x="${x1 + 6}" y="${my + 3}" font-size="9">${esc(label)}</text>`
    : `<text x="${mx}" y="${my - 5 + (o.dy || 0)}" text-anchor="middle" font-size="9">${esc(label)}</text>`) : '';
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#222" stroke-width="1" ${o.dash ? 'stroke-dasharray="4 3"' : ''} marker-end="url(#ar)"/>${lab}`;
};

const figs = {
  stack(L) {
    const rows = L.stack, rh = 28, w = 620;
    return svg(w, rows.length * rh + 2, rows.map((r, i) => {
      const y = 1 + i * rh, top = i === 0;
      return `<rect x="1" y="${y}" width="${w - 2}" height="${rh}" fill="${top ? INK : (i % 2 ? '#f3f4f6' : '#fff')}" stroke="#222"/>
<line x1="44" y1="${y}" x2="44" y2="${y + rh}" stroke="${top ? '#fff' : '#222'}"/><line x1="250" y1="${y}" x2="250" y2="${y + rh}" stroke="${top ? '#fff' : '#222'}"/>
<text x="22" y="${y + 18}" text-anchor="middle" font-weight="bold" font-size="11" fill="${top ? '#fff' : '#111'}">${r[0]}</text>
<text x="54" y="${y + 18}" font-weight="${top ? 'bold' : 'normal'}" font-size="11" fill="${top ? '#fff' : '#111'}">${esc(r[1])}</text>
<text x="260" y="${y + 18}" font-size="10.5" fill="${top ? '#fff' : '#333'}">${esc(r[2])}</text>`;
    }).join(''));
  },
  roles(L) {
    const r = L.roles;
    return svg(680, 250,
      box(10, 30, 140, 56, r.principal) + box(270, 30, 140, 56, r.agent, { fill: INK, color: '#fff', stroke: INK }) + box(530, 30, 140, 56, r.rp) +
      box(10, 170, 140, 56, r.anchors, { dash: 1 }) + box(270, 170, 140, 56, r.operator) + box(530, 170, 140, 56, r.log, { dash: 1 }) +
      arrow(150, 58, 268, 58, r.a1) + arrow(410, 48, 528, 48, r.a2) + arrow(530, 70, 412, 70, r.a3, { dy: 18 }) +
      arrow(340, 170, 340, 88, r.a4) + arrow(150, 198, 268, 198, r.a5) + arrow(600, 86, 600, 168, r.a6));
  },
  chain(L) {
    const c = L.chain, xs = [10, 180, 350, 520];
    return svg(680, 170,
      xs.map((x, i) => box(x, 20, 150, 62, c.boxes[i])).join('') +
      xs.slice(1).map(x => arrow(x - 20, 51, x - 2, 51)).join('') +
      xs.map(x => arrow(x + 75, 82, x + 75, 122, '', { dash: 1 })).join('') +
      box(10, 124, 660, 32, c.log, { fill: '#f3f4f6', plain: 1 }));
  },
  path(L) {
    const p = L.path, ys = [10, 64, 118];
    const col = (x, rows) => rows.map((r, i) => box(x, ys[i], 200, 36, r, i === 1 ? { fill: INK, color: '#fff', stroke: INK } : {})).join('');
    return svg(680, 230,
      col(40, p.left) + col(440, p.right) + box(40, 182, 600, 36, p.bottom, { fill: '#f3f4f6' }) +
      arrow(140, 46, 140, 62) + arrow(140, 100, 140, 116) + arrow(140, 154, 140, 180) +
      arrow(540, 182, 540, 156) + arrow(540, 118, 540, 102) + arrow(540, 64, 540, 48) +
      `<text x="340" y="33" text-anchor="middle" font-size="9" fill="#444">${esc(p.sides[0])}</text><text x="340" y="45" text-anchor="middle" font-size="9" fill="#444">←  →</text><text x="340" y="57" text-anchor="middle" font-size="9" fill="#444">${esc(p.sides[1])}</text>`);
  },
  sequence(L) {
    const s = L.seq, xs = [80, 260, 440, 620], H = 300;
    let b = xs.map((x, i) => box(x - 65, 8, 130, 30, [s.actors[i]], i === 1 ? { fill: INK, color: '#fff', stroke: INK } : {}) +
      `<line x1="${x}" y1="38" x2="${x}" y2="${H - 8}" stroke="#666" stroke-dasharray="3 3"/>`).join('');
    b += arrow(xs[0], 75, xs[1] - 2, 75, s.m[0]);
    b += arrow(xs[1], 120, xs[2] - 2, 120, s.m[1]);
    b += box(xs[2] - 75, 140, 150, 44, s.verify, { fill: '#f3f4f6' });
    b += arrow(xs[2], 215, xs[1] + 2, 215, s.m[2]);
    b += arrow(xs[2], 260, xs[3] - 2, 260, s.m[3], { dash: 1 });
    return svg(700, H, b);
  },
};

const CSS = `
@page { size: A4; margin: 24mm 21mm 22mm 21mm;
  @top-left { content: "__DESIG__"; font: bold 8.5pt Arial, sans-serif; color: #222; border-bottom: .5pt solid #222; padding-bottom: 2mm; margin-bottom: 4mm; vertical-align: bottom; }
  @top-right { content: "__RUN__"; font: 8.5pt Arial, sans-serif; color: #222; border-bottom: .5pt solid #222; padding-bottom: 2mm; margin-bottom: 4mm; vertical-align: bottom; }
  @bottom-left { content: "__FOOT__"; font: 7.5pt Arial, sans-serif; color: #444; border-top: .5pt solid #222; padding-top: 2mm; margin-top: 4mm; vertical-align: top; }
  @bottom-right { content: counter(page); font: bold 9pt Arial, sans-serif; border-top: .5pt solid #222; padding-top: 2mm; margin-top: 4mm; vertical-align: top; } }
@page :first { @top-left { content: none; border: 0 } @top-right { content: none; border: 0 } @bottom-left { content: none; border: 0 } @bottom-right { content: none; border: 0 } }
* { box-sizing: border-box; }
html { font-variant-ligatures: none; }
body { margin: 0; font: 10.5pt/1.38 "Times New Roman", Times, serif; color: #111; text-align: justify; hyphens: auto; }
h2, h3, h4, .cap, figcaption, th, .cover, .toc, .tn, .tt, .kw b, .notice h4 { font-family: Arial, Helvetica, sans-serif; text-align: left; hyphens: none; }
h2 { font-size: 13pt; margin: 20pt 0 8pt; break-after: avoid; }
h2.front, h2.pb, h2.annex { break-before: page; margin-top: 0; }
h2.annex { text-align: center; } h2.annex span { display: block; } h2.annex span:nth-child(2) { font-weight: normal; font-size: 11pt; margin: 2pt 0 8pt; }
h3 { font-size: 11pt; margin: 14pt 0 5pt; break-after: avoid; }
h4 { font-size: 10pt; margin: 10pt 0 4pt; break-after: avoid; }
.num { display: inline-block; min-width: 26pt; margin-right: 4pt; }
p { margin: 0 0 6.5pt; orphans: 3; widows: 3; }
ul, ol { margin: 0 0 7pt; padding-left: 20pt; } li { margin-bottom: 3pt; }
ol.alpha { list-style: lower-alpha; }
.note { font-size: 9.3pt; margin-left: 0; } .note b { font-family: Arial, sans-serif; font-size: 8.3pt; font-weight: normal; letter-spacing: .3pt; }
.cap { font-weight: bold; font-size: 9.5pt; text-align: center; margin: 12pt 0 4pt; break-after: avoid; }
table.t { width: 100%; border-collapse: collapse; font-size: 9.3pt; line-height: 1.28; margin: 0 0 11pt; text-align: left; hyphens: none; }
table.t th { background: #e9ecf1; font-size: 8.6pt; border: .6pt solid #222; padding: 3.5pt 5pt; vertical-align: bottom; }
table.t td { border: .6pt solid #222; padding: 3.5pt 5pt; vertical-align: top; }
table.t tr { break-inside: avoid; } table.t td.c, table.t th.c { text-align: center; }
figure { margin: 10pt 0 12pt; text-align: center; break-inside: avoid; }
figcaption { font-weight: bold; font-size: 9.5pt; margin-top: 6pt; text-align: center; }
code, pre { font-family: Consolas, "Courier New", monospace; font-size: 8.6pt; }
pre { border: .6pt solid #222; background: #f6f7f9; padding: 6pt 8pt; margin: 0 0 9pt; white-space: pre-wrap; text-align: left; line-height: 1.3; break-inside: avoid; }
.term { margin: 0 0 8pt; break-inside: avoid; } .tn { font-weight: bold; font-size: 9.5pt; } .tt { font-weight: bold; font-size: 10pt; } .term p { margin: 1pt 0 0; }
.abbr td { padding: 1pt 14pt 1pt 0; vertical-align: top; } .abbr td:first-child { font-family: Arial, sans-serif; font-weight: bold; font-size: 9.3pt; white-space: nowrap; }
.refs p { padding-left: 30pt; text-indent: -30pt; text-align: left; hyphens: none; }
.cover { height: 250mm; display: flex; flex-direction: column; break-after: page; }
.cover .band { border-top: 3pt solid ${INK}; border-bottom: .6pt solid #222; padding: 7pt 0; display: flex; justify-content: space-between; font-size: 10pt; }
.cover .band b { font-size: 15pt; color: ${INK}; } .cover .band div:last-child { text-align: right; }
.cover .kind { margin-top: 38mm; font-size: 11pt; letter-spacing: 1.5pt; text-transform: uppercase; color: #444; }
.cover h1 { font-size: 27pt; line-height: 1.12; margin: 8pt 0 10pt; color: ${INK}; }
.cover .sub { font-size: 13.5pt; line-height: 1.3; max-width: 150mm; }
.cover .one { margin-top: 11mm; border-left: 3pt solid ${INK}; padding: 2pt 0 2pt 10pt; font: italic 11.5pt/1.4 "Times New Roman", serif; max-width: 150mm; }
.cover .status { margin-top: auto; border: .8pt solid #222; padding: 8pt 10pt; font-size: 9pt; line-height: 1.4; }
.cover .status b { display: block; font-size: 10pt; margin-bottom: 3pt; }
.cover .meta { margin-top: 8pt; font-size: 9pt; display: flex; justify-content: space-between; color: #333; }
.fm h4 { font-size: 10.5pt; margin: 0 0 4pt; } .fm .blk { margin-bottom: 14pt; }
.notice { border: .6pt solid #222; padding: 8pt 10pt; font-size: 9.3pt; }
.toc { break-before: page; } .toc h2 { margin-top: 0; }
.toc div { display: flex; align-items: baseline; font-size: 9.6pt; line-height: 1.75; } .toc .l2 { padding-left: 16pt; font-size: 9.2pt; line-height: 1.6; }
.toc .l1 { font-weight: bold; } .toc i { flex: 1; border-bottom: .8pt dotted #555; margin: 0 4pt; transform: translateY(-2.5pt); } .toc .pg { min-width: 14pt; text-align: right; font-variant-numeric: tabular-nums; }
`;

const frTypo = html => html.split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<svg[\s\S]*?<\/svg>|<[^>]+>)/).map(s =>
  s.startsWith('<') ? s : s.replace(/ ([:;?!»])/g, '\u00a0$1').replace(/« /g, '«\u00a0')).join('');

const strip = s => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');
const norm = s => s.replace(/[\u00a0\u202f\s]+/g, ' ').trim();

function assemble(doc, pages) {
  let body = doc.html.replace(/\{\{FIG:(\w+)\}\}/g, (_, k) => figs[k](doc.labels));
  const heads = [];
  body = body.replace(/<h([23])([^>]*)>([\s\S]*?)<\/h\1>/g, (m, lv, attrs, inner) => {
    if (/class="[^"]*notoc/.test(attrs)) return m;
    const annex = /annex/.test(attrs), label = (attrs.match(/data-toc="([^"]*)"/) || [])[1];
    heads.push({ lv: +lv, key: norm(strip(inner)), label: label || norm(strip(inner)), sub: lv === '3' });
    return pages ? m : '<h' + lv + attrs + '>' + inner + '<span style="font-size:1pt;color:#fff">@@H' + (heads.length - 1) + '@@</span></h' + lv + '>';
  });
  const toc = `<section class="toc"><h2 class="notoc">${doc.meta.contents}</h2>` + heads.map(h =>
    `<div class="${h.sub ? 'l2' : 'l1'}"><span>${h.label}</span><i></i><span class="pg">${pages ? (pages[h.key] ?? '?') : '00'}</span></div>`).join('') + '</section>';
  body = body.replace('{{TOC}}', toc);
  body = body.replace(/(<table class="t">\s*)(<tr><th[\s\S]*?<\/tr>)/g, '$1<thead>$2</thead>');
  if (doc.meta.lang === 'fr') body = frTypo(body);
  const css = CSS.replace(/__DESIG__/g, doc.meta.desig).replace(/__RUN__/g, doc.meta.running).replace(/__FOOT__/g, doc.meta.foot);
  return { heads, html: `<!doctype html><html lang="${doc.meta.lang}"><head><meta charset="utf-8"><title>${doc.meta.title}</title><style>${css}</style></head><body>${body}</body></html>` };
}

function print(htmlFile, pdfFile) {
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${pdfFile}`, pathToFileURL(htmlFile).href], { stdio: 'pipe' });
}

for (const name of (process.argv[2] ? [process.argv[2]] : ['fr', 'en'])) {
  const doc = require(`./${name}.js`);
  const htmlFile = path.join(__dirname, `${name}.html`), pdf = path.join(OUT, doc.meta.file);
  let a = assemble(doc, null);
  fs.writeFileSync(htmlFile, a.html); print(htmlFile, pdf);
  const txt = execFileSync('pdftotext', ['-enc', 'UTF-8', pdf, '-'], { maxBuffer: 1 << 26 }).toString('utf8');
  const pg = txt.split('\f').map(norm), pages = {}, missing = [];
  a.heads.forEach((h, n) => {
    let found = 0; pg.forEach((t, i) => { if (t.includes('@@H' + n + '@@')) found = i + 1; });
    if (found) pages[h.key] = found; else missing.push(h.key);
  });
  a = assemble(doc, pages);
  fs.writeFileSync(htmlFile, a.html); print(htmlFile, pdf);
  const n2 = execFileSync('pdftotext', ['-enc', 'UTF-8', pdf, '-'], { maxBuffer: 1 << 26 }).toString('utf8').split('\f').filter(s => s.trim()).length;
  console.log(`${name}: ${pg.filter(Boolean).length} pages (pass 1), ${n2} pages (pass 2), ${a.heads.length} headings, missing: ${JSON.stringify(missing)}`);
  console.log(a.heads.map(h => `${pages[h.key]}\t${h.key}`).join('\n'));
}

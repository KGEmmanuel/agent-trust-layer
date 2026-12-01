// Applies the Draft 0.3 text (d03-en.cjs, d03-fr.cjs) to the Draft 0.2 sources. Run once per language: node d03-apply.cjs en
// Kept in the repository as the record of how Draft 0.3 was derived from Draft 0.2.
const fs = require('fs'), path = require('path');
const lang = process.argv[2];
const T = require(`./d03-${lang}.cjs`);
const file = path.join(__dirname, T.file);
let s = fs.readFileSync(file, 'utf8');
const A = lang === 'fr' ? 'Annexe' : 'Annex', BIB = lang === 'fr' ? 'data-toc="Bibliographie"' : 'data-toc="Bibliography"';

const idx = (re, from = 0) => { const m = re.exec(s.slice(from)); if (!m) throw new Error('anchor not found: ' + re); return from + m.index; };
const region = (startRe, endRe, text) => { const a = idx(startRe), b = idx(endRe, a + 1); s = s.slice(0, a) + text + s.slice(b); };
const h2 = (n) => new RegExp('<h2[^>]*><span class="num">' + n + '</span>');
const h3 = (n) => new RegExp('<h3><span class="num">' + n.replace('.', '\\.') + '</span>');
const annex = (L) => new RegExp('<h2 class="annex" data-toc="' + A + ' ' + L + ' ');
const bib = new RegExp('<h2 class="annex" ' + BIB);

for (const [a, b] of T.meta) { if (!s.includes(a)) throw new Error('meta string absent: ' + a); s = s.replace(a, () => b); }
region(/<section class="fm">/, /\{\{TOC\}\}/, T.fm + '\n');
region(/<h2 class="front">/, new RegExp('<h2 class="front">(?!' + (lang === 'fr' ? 'Avant' : 'Foreword') + ')'), T.foreword);
region(h2(2), h2(3), T.clause2);
{ const a = s.indexOf(T.abbreviationsBefore); if (a < 0) throw new Error('abbreviation anchor absent'); s = s.slice(0, a) + T.abbreviations + s.slice(a); }
region(h3('5.2'), h2(6), T.clause5);
region(h2(6), h2(7), T.clause6);
{ const a = idx(h2(8)); s = s.slice(0, a) + T.clause7add + '\n' + s.slice(a); }
region(h2(8), h2(9), T.clause8);
region(h2(9), h2(10), T.clause9);
region(h2(10), h2(11), T.clause10);
region(h2(11), h2(12), T.clause11);
region(annex('A'), annex('B'), T.annexA);
region(annex('B'), annex('C'), T.annexB);
region(annex('D'), annex('F'), T.annexD);
region(annex('F'), bib, T.annexF + T.annexG);
{ const a = s.lastIndexOf('</div>'); s = s.slice(0, a) + T.bibliographyAdd + s.slice(a); }

// The Verifiable Credentials reference moved from the normative references to the bibliography.
const defined = new Set([...s.matchAll(/<p>\[B(\d+)\]/g)].map((m) => +m[1]));
const cited = new Set([...s.matchAll(/\[B(\d+)\]/g)].map((m) => +m[1]));
const undefinedRefs = [...cited].filter((n) => !defined.has(n)).sort((a, b) => a - b);
const uncited = [...defined].filter((n) => (s.match(new RegExp('\\[B' + n + '\\]', 'g')) || []).length < 2).sort((a, b) => a - b);
fs.writeFileSync(file, s);
console.log(`${lang}: applied. bibliography entries ${defined.size}; cited but undefined: [${undefinedRefs}]; defined but never cited: [${uncited}]`);
const leftovers = ['0.2"', 'D0.2', 'Draft 0.2', 'Projet 0.2', 'version 0.1'].map((k) => [k, (s.match(new RegExp(k.replace(/[.]/g, '\\.'), 'g')) || []).length]);
console.log('remaining mentions:', leftovers.map(([k, n]) => `${k} x${n}`).join(', '));

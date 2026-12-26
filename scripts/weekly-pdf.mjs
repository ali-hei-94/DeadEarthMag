// Builds the weekly PDF edition (5 news in short + the Saturday blog) from the real article files.
// Usage: node scripts/weekly-pdf.mjs [--week 2026-W43] [--content content] [--lang en,fa,ar]
//          [--sample] [--include-drafts] [--cover <image>] [--blog-image <image>] [--html-only]
// Without --week it builds the current ISO week. File format and front matter: scripts/weekly-pdf/README.md
// Layout is HTML in the site's palette and fonts, printed to PDF with headless Chrome/Edge.
// Fonts are the website's own: body text is Liberation Serif (en), Estedad (fa), Noto Kufi Arabic (ar).
// Liberation Sans is the one second font, used only for small labels, links and the footer (en).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import qrcode from 'qrcode-generator';
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFArray, PDFNumber } from 'pdf-lib';
import { loadWeek, isoWeekOf } from './weekly-pdf/load-week.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : (args[i + 1] ?? true);
};
const wanted = String(flag('--lang') ?? 'en,fa,ar').split(',');
const htmlOnly = args.includes('--html-only');
const sample = args.includes('--sample');

const site = JSON.parse(readFileSync(join(root, 'config/site.json'), 'utf8'));
const strings = JSON.parse(readFileSync(join(root, 'scripts/weekly-pdf/strings.json'), 'utf8'));
const outDir = join(root, 'dist-pdf');
mkdirSync(join(outDir, 'assets'), { recursive: true });

const weekArg = /^(\d{4})-?W(\d{1,2})$/i.exec(String(flag('--week') ?? ''));
const { year, week } = weekArg ? { year: Number(weekArg[1]), week: Number(weekArg[2]) } : isoWeekOf(new Date());
const { data, missing, problems } = loadWeek({
  root,
  content: resolve(root, String(flag('--content') ?? 'content')),
  year,
  week,
  strings,
  langs: wanted,
  sample,
  includeDrafts: args.includes('--include-drafts'),
  site,
});
for (const p of problems) console.warn('warning:', p);
if (missing.length) {
  console.error(`Week ${year}-W${String(week).padStart(2, '0')} is not ready:`);
  for (const m of missing) console.error('  -', m);
  process.exit(1);
}

const fontUrl = (p) => pathToFileURL(join(root, 'public/fonts', p)).href;
const logoSvg = readFileSync(join(root, 'brand/logo-cream.svg'), 'utf8').replace(/ role="img" aria-label="DeadEarth"/, ' aria-hidden="true"');

// The two pictures change every week: pdfCover (cover) and image (blog page) in the Saturday file's front matter,
// or --cover / --blog-image on the command line. Paths are from the project folder (or public/), or absolute.
// Both are shown whole, never cropped.
const defaults = { cover: 'assets/hero/scene-4.webp', blog: 'assets/media/city-green.webp' };
const images = { ...data.images };
if (flag('--cover')) images.cover = flag('--cover');
if (flag('--blog-image')) images.blog = flag('--blog-image');
const findImage = (p) => [p, p.replace(/^\/+/, ''), join('public', p.replace(/^\/+/, ''))].map((c) => resolve(root, c)).find(existsSync);
for (const [name, quality] of [['cover', 88], ['blog', 86]]) {
  if (!images[name]) {
    console.warn(`warning: no ${name} picture set for this week; using ${defaults[name]}`);
    images[name] = defaults[name];
  }
  const src = findImage(String(images[name]));
  if (!src) throw new Error(`${name} picture not found: ${images[name]}`);
  await sharp(src).rotate().resize({ width: 1800, withoutEnlargement: true }).jpeg({ quality }).toFile(join(outDir, `assets/${name}.jpg`));
}

const faDigits = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const num = (n, lang) => (lang === 'fa' ? faDigits(n) : String(n));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function qrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true }).replace(/fill="white"/g, 'fill="#f8fae5"').replace(/fill="black"/g, 'fill="#000"');
}

// The same thin line icons the site footer uses (src/lib/social-icons.ts).
const icons = {
  X: '<path transform="translate(2.6 2.6) scale(.78)" fill="currentColor" stroke="none" d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z"/>',
  Instagram: '<rect x="2.5" y="2.5" width="19" height="19" rx="5.2"/><circle cx="12" cy="12" r="4.2"/><path d="M17.6 6.4h.01"/>',
  Telegram: '<path d="M21.5 2.5 10.6 13.4"/><path d="M21.5 2.5 14.6 21.5l-4-8.1-8.1-4z"/>',
  YouTube: '<path d="M22.2 7.2a2.6 2.6 0 0 0-1.8-1.8C18.8 5 12 5 12 5s-6.8 0-8.4.4A2.6 2.6 0 0 0 1.8 7.2C1.4 8.8 1.4 12 1.4 12s0 3.2.4 4.8a2.6 2.6 0 0 0 1.8 1.8C5.2 19 12 19 12 19s6.8 0 8.4-.4a2.6 2.6 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8Z"/><path d="m9.9 15.1 5.4-3.1-5.4-3.1z"/>',
};
const iconSvg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[k]}</svg>`;

const css = `
@font-face{font-family:'Liberation Serif';src:url('${fontUrl('liberation-serif/LiberationSerif-Regular.woff2')}');font-weight:400}
@font-face{font-family:'Liberation Serif';src:url('${fontUrl('liberation-serif/LiberationSerif-Bold.woff2')}');font-weight:700}
@font-face{font-family:'Liberation Sans';src:url('${fontUrl('liberation-sans/LiberationSans-Regular.woff2')}');font-weight:400}
@font-face{font-family:'Liberation Sans';src:url('${fontUrl('liberation-sans/LiberationSans-Bold.woff2')}');font-weight:700}
@font-face{font-family:'Estedad';src:url('${fontUrl('estedad/Estedad-Regular.woff2')}');font-weight:400}
@font-face{font-family:'Estedad';src:url('${fontUrl('estedad/Estedad-Bold.woff2')}');font-weight:700}
@font-face{font-family:'Noto Kufi Arabic';src:url('${fontUrl('noto-kufi-arabic/noto-kufi-arabic-400.woff2')}');font-weight:400}
@font-face{font-family:'Noto Kufi Arabic';src:url('${fontUrl('noto-kufi-arabic/noto-kufi-arabic-700.woff2')}');font-weight:700}

:root{
  --teal:#43766c; --cream:#f8fae5; --sand:#b19470; --earth:#76453b;
  --muted:#cdd3c0; --dim:#9aa596; --line:rgba(248,250,229,.22); --line-soft:rgba(248,250,229,.11);
  --body:'Liberation Serif',Georgia,serif; --ui:'Liberation Sans',system-ui,sans-serif;
  --rail:36mm; --gap:8mm;
}
html[lang=fa]{--body:'Estedad','Liberation Sans',sans-serif; --ui:var(--body)}
html[lang=ar]{--body:'Noto Kufi Arabic','Liberation Sans',sans-serif; --ui:var(--body)}

@page{size:210mm 297mm;margin:0}
/* fa / ar: letter spacing breaks Arabic script joins; the Latin brand lockup keeps its spacing */
html[lang=fa] *:not(.lock *),html[lang=ar] *:not(.lock *){letter-spacing:0!important}
html[lang=fa] .blk.dc p::first-letter,html[lang=ar] .blk.dc p::first-letter{float:none;font-size:inherit;padding:0;color:inherit}
html[lang=fa] body{line-height:1.9}
html[lang=ar] body{line-height:2}
html[lang=fa] .lbl,html[lang=ar] .lbl{font-size:7.4pt}
html[lang=fa] .run,html[lang=ar] .run,html[lang=fa] .foot,html[lang=ar] .foot{font-size:7pt}
html[lang=fa] .cover h1,html[lang=ar] .cover h1{font-size:36pt;line-height:1.35;margin-top:3mm}
html[lang=fa] .cover .sub,html[lang=ar] .cover .sub{font-size:11.6pt;line-height:1.85}
html[lang=fa] .crow,html[lang=ar] .crow{padding:1.6mm 0}
html[lang=fa] .crow .h,html[lang=ar] .crow .h{font-size:10pt;line-height:1.7}
html[lang=fa] .crow .d,html[lang=ar] .crow .d,html[lang=fa] .crow .p,html[lang=ar] .crow .p{font-size:7.2pt}
html[lang=fa] .story,html[lang=ar] .story{padding:5mm 0 4mm}
html[lang=fa] .story h3,html[lang=ar] .story h3{font-size:14.6pt;line-height:1.6}
html[lang=fa] .story .sum,html[lang=ar] .story .sum{font-size:10pt;line-height:1.85;margin-top:1.6mm}
html[lang=fa] .story .num,html[lang=ar] .story .num{font-size:28pt;line-height:1.2}
html[lang=fa] .story .day,html[lang=ar] .story .day,html[lang=fa] .story .cat,html[lang=ar] .story .cat{font-size:8pt}
html[lang=fa] .impact,html[lang=ar] .impact{margin-top:3mm;padding-top:2.4mm}
html[lang=fa] .impact p,html[lang=ar] .impact p{font-size:9.6pt;line-height:1.8}
html[lang=fa] .impact .lb,html[lang=ar] .impact .lb{font-size:8pt}
html[lang=fa] .impact .lb i,html[lang=ar] .impact .lb i{font-size:7.4pt}
html[lang=fa] .more,html[lang=ar] .more{font-size:6.8pt;margin-top:2mm}
html[lang=fa] .key .df,html[lang=ar] .key .df,html[lang=fa] .key .ct,html[lang=ar] .key .ct{font-size:10pt}
html[lang=fa] .key .nm,html[lang=ar] .key .nm{font-size:8.6pt}
html[lang=fa] .bhead h2,html[lang=ar] .bhead h2{font-size:29pt;line-height:1.4}
html[lang=fa] .lead,html[lang=ar] .lead{font-size:11.6pt;line-height:1.8;margin-top:2mm}
html[lang=fa] .blk p,html[lang=fa] .bl{font-size:10pt;line-height:1.72;margin-bottom:2.6mm}
html[lang=ar] .blk p,html[lang=ar] .bl{font-size:9.8pt;line-height:1.95;margin-bottom:3mm}
html[lang=fa] .fig,html[lang=ar] .fig{margin:4mm 0 3mm;margin-inline-start:calc(var(--rail) + var(--gap))}
html[lang=fa] .stp,html[lang=ar] .stp{padding:5.4mm 0}
html[lang=fa] .stp .k,html[lang=ar] .stp .k{font-size:28pt}
html[lang=fa] .bh,html[lang=ar] .bh{font-size:13.6pt;line-height:1.7}
html[lang=fa] .stp b,html[lang=ar] .stp b{font-size:12.6pt;line-height:1.7}
html[lang=fa] .stp .d,html[lang=ar] .stp .d{font-size:10pt;line-height:1.9}
html[lang=fa] .pull p,html[lang=ar] .pull p{font-size:16.4pt;line-height:1.85}
html[lang=fa] .fhead h2,html[lang=ar] .fhead h2{font-size:27pt;line-height:1.4}
html[lang=fa] .fact h3,html[lang=ar] .fact h3{font-size:12.6pt;line-height:1.6}
html[lang=fa] .fact p,html[lang=ar] .fact p{font-size:9.6pt;line-height:1.8;margin-top:1mm}
html[lang=fa] .fact .num,html[lang=ar] .fact .num{font-size:24pt;line-height:1.2}
html[lang=fa] .fact .day,html[lang=ar] .fact .day,html[lang=fa] .fact .cat,html[lang=ar] .fact .cat{font-size:8pt}
html[lang=fa] .fact .src,html[lang=ar] .fact .src{font-size:7.6pt;line-height:1.7}
html[lang=fa] .back h2,html[lang=ar] .back h2{font-size:25pt;line-height:1.5;margin-top:5mm}
html[lang=fa] .back .txt,html[lang=ar] .back .txt{font-size:10.4pt;line-height:1.85}
html[lang=fa] .back .inv h3,html[lang=ar] .back .inv h3{font-size:17pt;line-height:1.6}
html[lang=fa] .back .inv p,html[lang=ar] .back .inv p{font-size:10pt;line-height:1.85}
html[lang=fa] .qrrow p,html[lang=ar] .qrrow p{font-size:10pt}
html[lang=fa] .ic b,html[lang=ar] .ic b{font-size:8pt}
*{box-sizing:border-box;margin:0;padding:0}
html{-webkit-print-color-adjust:exact;print-color-adjust:exact;background:#000}
body{background:#000;color:var(--cream);font-family:var(--body);font-size:10.5pt;line-height:1.55}
a{color:inherit;text-decoration:none}
bdi{unicode-bidi:isolate}

.page{width:210mm;height:297mm;position:relative;overflow:hidden;break-after:page;background:#000;display:flex;flex-direction:column;padding:15mm 20mm 13mm}
.page:last-child{break-after:auto}
.page::before{content:'';position:absolute;inset:0;pointer-events:none;background:radial-gradient(55% 26% at 0% 0%,rgba(67,118,108,.2),transparent 72%)}
.page>*{position:relative}

/* labels: the one sans, small and spaced */
.lbl{font-family:var(--ui);font-size:6.6pt;font-weight:700;color:var(--sand);text-transform:uppercase;letter-spacing:.18em;line-height:1.5}
.lbl.dim{color:var(--dim);font-weight:400}

.run{display:flex;justify-content:space-between;align-items:center;font-family:var(--ui);font-size:6.8pt;color:var(--dim)}
/* the brand lockup as on the site header: mark, rule, DEADEARTH over MAGAZINE, in Liberation Serif bold */
.lock{direction:ltr;display:flex;align-items:center;color:var(--cream);font-family:'Liberation Serif',Georgia,serif;font-size:7.8pt}
.lock .mk{width:2.4em;flex:none}
.lock .mk svg{display:block;width:100%;height:auto}
.lock .wd{display:grid;gap:.2em;margin-inline-start:.85em;padding-inline-start:.85em;border-inline-start:1px solid rgba(248,250,229,.28);line-height:1}
.lock .nm{font-weight:700;letter-spacing:.26em}
.lock .tg{font-weight:700;letter-spacing:.5em;font-size:.6em;color:rgba(248,250,229,.88)}
.lock.big{font-size:17pt}
.run .meta{text-transform:uppercase;letter-spacing:.17em}

.body{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;padding:12mm 0 7mm}
.foot{display:flex;justify-content:space-between;align-items:center;gap:6mm;padding-top:3.4mm;border-top:1px solid var(--line-soft);font-family:var(--ui);font-size:6.4pt;color:var(--dim)}
.foot .sample{flex:1;text-align:center;color:var(--sand)}
.foot .url,.foot .no{min-width:22mm}
.foot .no{text-align:end;color:var(--cream)}

h1,h2,h3{font-weight:700;color:var(--cream);line-height:1.12}
.dot{display:inline-block;width:1.7mm;height:1.7mm;border-radius:50%;background:var(--c);margin-inline-end:1.8mm;vertical-align:.05em}
.lab-certain{--c:var(--teal)} .lab-probable{--c:var(--sand)} .lab-estimate{--c:var(--earth)}

/* shared grid: a narrow rail for the notes, a main column for the text */
.row{display:grid;grid-template-columns:var(--rail) 1fr;column-gap:var(--gap);align-items:start}

/* cover */
.cover{padding:0}
.cover::before{display:none}
.cover .photo{position:absolute;inset-inline:0;top:20mm;height:106mm;background:url(assets/cover.jpg) center top/contain no-repeat}
.cover .photo::before{content:'';position:absolute;inset-inline:0;top:0;height:20mm;background:linear-gradient(to top,transparent,#000);z-index:1}
.cover .photo::after{content:'';position:absolute;inset-inline:0;bottom:0;height:22mm;background:linear-gradient(to bottom,transparent,#000)}
.cover .run{position:absolute;inset-inline:20mm;top:14mm;z-index:2}
.cover .stage{position:absolute;inset-inline:20mm;top:121mm;bottom:13mm;display:flex;flex-direction:column}
.cover h1{font-size:46pt;line-height:1;letter-spacing:-.015em;margin-top:4mm}
.slogan b{display:block;font-weight:700;line-height:1.3;color:var(--cream)}
.slogan b+b{color:var(--sand)}
.slogan span{display:block;font-family:var(--ui);font-size:6.8pt;color:var(--dim);margin-top:2mm}
html[lang=fa] .slogan span,html[lang=ar] .slogan span{font-size:8pt;line-height:1.6}
.cover .slogan{margin-top:6mm;padding-inline-start:3.4mm;border-inline-start:2px solid var(--sand)}
.cover .slogan b{font-size:14pt}
.back .slogan{margin-top:9mm}
.back .slogan b{font-size:15pt}
.cover .sub{font-size:13pt;line-height:1.4;color:var(--muted);max-width:132mm;margin-top:4mm}
.tag{display:inline-block;margin-inline-start:3mm;padding:0 2.4mm;border:1px solid var(--earth);color:var(--cream);border-radius:.3rem;letter-spacing:.16em}
.cover .toc{margin-top:auto;margin-bottom:4mm}
.crow{display:grid;grid-template-columns:9mm 1fr auto 9mm;gap:4mm;align-items:baseline;padding:2.3mm 0;border-top:1px solid var(--line-soft)}
.crow .n{font-size:11pt;color:var(--sand)}
.crow .h{font-size:11pt;font-weight:700;line-height:1.2}
.crow .d{font-family:var(--ui);font-size:6.8pt;color:var(--dim);text-transform:uppercase;letter-spacing:.12em}
.crow .p{font-family:var(--ui);font-size:7.4pt;color:var(--dim);text-align:end}
.cover .foot{margin-top:0}

/* contents page */
.keys{margin-top:auto}
.key{padding:3.6mm 0;border-top:1px solid var(--line-soft)}
.key:last-child{border-bottom:1px solid var(--line-soft)}
.key .nm{font-family:var(--ui);font-weight:700;font-size:8pt;color:var(--cream)}
.key .df{font-size:10.5pt;color:var(--muted)}
.key .ct{font-size:10.5pt;text-align:end;color:var(--dim)}
.key .t{display:grid;grid-template-columns:1fr auto;gap:6mm;align-items:baseline}

/* stories */
.story{padding:6.6mm 0 5.6mm;border-top:1px solid var(--line-soft)}
.story .num{font-size:34pt;line-height:1;color:var(--sand)}
.story .day{font-family:var(--ui);font-weight:700;font-size:7.4pt;color:var(--cream);margin-top:3mm;text-transform:uppercase;letter-spacing:.14em}
.story .cat{font-family:var(--ui);font-size:7.2pt;color:var(--dim);margin-top:.6mm}
.story h3{font-size:17.5pt;line-height:1.16}
.story .sum{margin-top:3mm;color:var(--muted);font-size:11.2pt;line-height:1.5}
.impact{margin-top:4.4mm;padding-top:3.4mm;border-top:1px solid var(--line-soft);display:grid;grid-template-columns:27mm 1fr;gap:5mm;align-items:start}
.impact .lb{font-family:var(--ui);font-weight:700;font-size:6.8pt;color:var(--cream);text-transform:uppercase;letter-spacing:.12em;line-height:1.5}
.impact .lb i{display:block;font-style:normal;font-weight:400;color:var(--dim);text-transform:none;letter-spacing:.02em;font-size:6.6pt;margin-top:.4mm}
.impact p{font-size:10.6pt;line-height:1.5;color:var(--cream)}
.more{display:block;margin-top:3mm;font-family:var(--ui);font-size:6.6pt;color:var(--dim)}
.more u{text-decoration:none;color:var(--sand);margin-inline-end:2mm}
.stories{display:flex;flex-direction:column;flex:1;min-height:0}
.stories .story{flex:1}
.stories.loose{flex:none}
.stories.loose .story{flex:none;padding:9mm 0 8mm}
.stories.loose .story:first-child{padding-top:0}
.stories .story:first-child{border-top:0;padding-top:0}

.invite{margin-top:4mm;padding-top:7mm;border-top:1px solid var(--line)}
.invite h3{font-size:24pt;line-height:1.1;margin-top:2.4mm}
.invite p{color:var(--muted);margin-top:2.6mm;max-width:105mm;font-size:11pt}
.invite .mail{display:inline-block;margin-top:4mm;font-family:var(--ui);font-weight:700;font-size:8.6pt;color:var(--sand);direction:ltr}

/* blog: the Saturday text flows over as many pages as it needs */
.bhead h2{font-size:36pt;line-height:1.04;letter-spacing:-.01em;margin-top:0}
.lead{font-size:14pt;line-height:1.4;color:var(--muted);margin-top:4mm}
.bmeta div{margin-bottom:3.4mm}
.fig{margin:6mm 0 5mm;margin-inline-start:calc(var(--rail) + var(--gap))}
.fig img{display:block;width:100%;height:auto;max-height:80mm;object-fit:contain;object-position:center top;border-radius:.3rem}
.flow{flex:1;min-height:0;overflow:hidden}
#src{display:none}
.blk p{font-size:11pt;line-height:1.52;margin-bottom:3.6mm}
.blk.dc p::first-letter{float:inline-start;font-size:42pt;line-height:.82;padding-inline-end:2.4mm;padding-top:1.2mm;color:var(--sand)}
.blk.h{margin-top:3mm}
.bh{font-size:16pt;line-height:1.2;margin-bottom:3mm;color:var(--cream)}
.bl{margin:0 0 4.6mm 5mm;font-size:11.6pt;line-height:1.6}
.bl li{margin-bottom:1.6mm}
.stp{padding:6.4mm 0;border-top:1px solid var(--line-soft)}
.stp.last{border-bottom:1px solid var(--line-soft);margin-bottom:5mm}
.stp .k{font-size:32pt;line-height:1;color:var(--sand)}
.stp b{display:block;font-size:15pt;line-height:1.2}
.stp .d{display:block;color:var(--muted);font-size:11pt;margin-top:1.6mm}
.pull{margin-top:6mm}
.pull .rule{width:12mm;height:2px;background:var(--sand);margin-bottom:6mm}
.pull p{font-size:22pt;line-height:1.25;max-width:122mm;margin:0}

/* facts page: six sourced facts, one for each day Monday to Saturday */
.fhead h2{font-size:32pt;line-height:1.06;letter-spacing:-.01em}
.fhead .lead{font-size:11.4pt;line-height:1.4;color:var(--muted);margin-top:3mm}
.facts{display:flex;flex-direction:column;flex:1;min-height:0;margin-top:8mm}
.fact{flex:1;padding:4.2mm 0 3.6mm;border-top:1px solid var(--line-soft)}
.fact:last-child{border-bottom:1px solid var(--line-soft)}
.fact .num{font-size:26pt;line-height:1;color:var(--sand)}
.fact .day{font-family:var(--ui);font-weight:700;font-size:7.2pt;color:var(--cream);margin-top:2.4mm;text-transform:uppercase;letter-spacing:.14em}
.fact .cat{font-family:var(--ui);font-size:7pt;color:var(--dim);margin-top:.6mm}
.fact h3{font-size:13.6pt;line-height:1.2}
.fact p{margin-top:1.4mm;color:var(--muted);font-size:10.4pt;line-height:1.42}
.fact .src{display:block;margin-top:2mm;font-family:var(--ui);font-size:7.2pt;line-height:1.5;color:var(--dim)}
.fact .src u{text-decoration:none;color:var(--sand);margin-inline-end:2mm}
.fact .flink{display:block;font-family:var(--ui);font-size:6.8pt;color:var(--dim);opacity:.85;margin-top:.4mm;direction:ltr;text-align:start;word-break:break-all}
html[lang=fa] .fact .flink,html[lang=ar] .fact .flink{text-align:end}

/* back page: centred; suggestion, social icons, QR */
.back .body{align-items:center;justify-content:center;text-align:center;padding:0}
.back .mark svg{height:16mm;width:auto}
.back h2{font-size:28pt;margin-top:7mm}
.back .txt{color:var(--muted);margin-top:3mm;max-width:112mm;font-size:11.5pt;line-height:1.45}
.back .inv{margin-top:9mm;padding-top:8mm;border-top:1px solid var(--line-soft);width:118mm}
.back .inv h3{font-size:20pt;margin-top:2mm}
.back .inv p{color:var(--muted);margin-top:2.4mm;font-size:11pt;line-height:1.45}
.back .mail{display:inline-block;margin-top:3.6mm;color:var(--sand);font-family:var(--ui);font-weight:700;font-size:8.8pt;direction:ltr}
.icons{display:flex;justify-content:center;gap:9mm;margin-top:11mm}
.ic{display:block;width:30mm}
.ic .c{width:20mm;height:20mm;margin:0 auto;border:1px solid rgba(248,250,229,.4);border-radius:50%;display:flex;align-items:center;justify-content:center;color:var(--cream)}
.ic .c svg{width:8.6mm;height:8.6mm}
.ic b{display:block;font-family:var(--ui);font-size:8pt;margin-top:3.2mm}
.ic span{display:block;font-family:var(--ui);font-size:6.6pt;color:var(--dim);margin-top:.6mm;direction:ltr}
.qrrow{display:flex;align-items:center;gap:6mm;margin-top:11mm;padding-top:8mm;border-top:1px solid var(--line-soft);width:118mm;justify-content:center;text-align:start}
.qr{width:28mm;background:var(--cream);padding:2.6mm;border-radius:.3rem;flex:none}
.qr svg{display:block;width:100%;height:auto}
.qrrow p{color:var(--muted);font-size:11pt;line-height:1.4}
.qrrow .u{display:block;font-family:var(--ui);font-size:7.4pt;color:var(--dim);margin-top:1mm}
`;

const slogan = (t) => `<div class="slogan"><b>${esc(t.slogan[0])}</b><b>${esc(t.slogan[1])}</b><span>${esc(t.tagline)}</span></div>`;
const lockup = (cls = '') => `<span class="lock ${cls}"><span class="mk">${logoSvg}</span><span class="wd"><span class="nm">DEADEARTH</span><span class="tg">MAGAZINE</span></span></span>`;

function page({ lang, t, inner, cls = '', attrs = '' }) {
  return `<section class="page ${cls}" ${attrs}>
    <header class="run">${lockup()}<span class="meta">${esc(t.edition)} · ${esc(t.weekLine)}</span></header>
    <div class="body">${inner}</div>
    <footer class="foot"><span class="url">deadearthmag.com</span><span class="sample">${data.sample ? esc(t.sampleNotice) : ''}</span><span class="no"></span></footer>
  </section>`;
}

function build(lang) {
  const t = data.lang[lang];
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const url = (path = '') => `${site.url}/${lang}/${path}`;
  const storyPage = [2, 2, 2, 3, 3];
  const blogPage = 4;
  const pad = (i) => (lang === 'fa' ? faDigits(i + 1) : String(i + 1).padStart(2, '0'));
  const b = t.blog;
  const words = b.words;

  const story = (i) => {
    const s = t.stories[i];
    const lab = data.labels[i];
    const cat = data.categories[i];
    const link = url(`${cat}/${data.slugs[i]}/`);
    return `<article class="story row lab-${lab}">
      <div class="rail"><div class="num">${pad(i)}</div><div class="day">${esc(t.days[i])}</div><div class="cat">${esc(t.cats[cat])}</div></div>
      <div class="main">
        <h3>${esc(s.headline)}</h3>
        <p class="sum">${esc(s.summary)}</p>
        <div class="impact"><div class="lb"><span class="dot"></span>${esc(t.labelNames[lab])}<i>${esc(t.impactName)}</i></div><p>${esc(s.impact)}</p></div>
        <a class="more" href="${link}"><u>${esc(t.fullStory)}</u><bdi dir="ltr">${link.replace('https://', '')}</bdi></a>
      </div>
    </article>`;
  };

  const crow = (i, headline, when, pg) => `<div class="crow"><span class="n">${pad(i)}</span><span class="h">${esc(headline)}</span><span class="d">${esc(when)}</span><span class="p">${num(pg, lang)}</span></div>`;
  const toc = t.stories.map((s, i) => crow(i, s.headline, `${t.days[i]} · ${t.cats[data.categories[i]]}`, storyPage[i])).join('')
    + crow(5, b.title, `${t.blogDay} · ${t.blogName}`, blogPage)
    // the facts page comes after the Blog, which may take two or three pages: its number is filled in by the page script
    + (t.factList ? crow(6, t.facts.title, `${t.days[0]}–${t.blogDay} · ${t.facts.kicker}`, '').replace('<span class="p">', '<span class="p" data-facts-pg>') : '');

  const keys = ['certain', 'probable', 'estimate'].map((k) => `<div class="key lab-${k} row"><div class="rail"><div class="nm"><span class="dot"></span>${esc(t.labelNames[k])}</div></div><div class="main t"><div class="df">${esc(t.labelDefs[k])}</div><div class="ct">${num(data.labels.filter((x) => x === k).length, lang)} ${esc(t.tally.of.replace('{n}', num(data.labels.length, lang)))}</div></div></div>`).join('');

  const sampleChip = data.sample ? `<span class="tag lbl">${lang === 'en' ? 'Sample' : lang === 'fa' ? 'نمونه' : 'نموذج'}</span>` : '';
  const cover = `<section class="page cover">
    <div class="photo"></div>
    <header class="run">${lockup('big')}<span class="meta">${esc(t.edition)}</span></header>
    <div class="stage">
      <div class="lbl">${esc(t.weekLine)}${sampleChip}</div>
      <h1>${esc(t.coverTitle)}</h1>
      <p class="sub">${esc(t.coverSub)}</p>
      ${slogan(t)}
      <div class="toc">${toc}</div>
      <footer class="foot"><span class="url">deadearthmag.com</span><span class="sample">${data.sample ? esc(t.sampleNotice) : ''}</span><span class="no"></span></footer>
    </div>
  </section>`;

  const news1 = page({
    lang, t, attrs: 'data-fit',
    inner: `<div class="stories">${[0, 1, 2].map(story).join('')}</div>`,
  });

  const news2 = page({
    lang, t, attrs: 'data-fit',
    inner: `<div class="stories loose">${[3, 4].map(story).join('')}</div>
      <div class="keys"><div class="row" style="margin-bottom:2mm"><div class="rail"><div class="lbl">${esc(t.labelsTitle)}</div></div><div class="main"><div class="lbl dim">${esc(t.impactName)}</div></div></div>${keys}</div>`,
  });

  // The Saturday text: blocks go into a hidden source; the page script flows them over as many pages as needed.
  const safe = (h) => String(h).replace(/<(?!\/?(strong|em|a|code|br)\b)[^>]*>/gi, '').replace(/href="\s*javascript:[^"]*"/gi, '');
  let firstP = true;
  const blk = (x) => {
    if (x.type === 'h') return `<div class="blk h row"><div class="rail"></div><div class="main"><h3 class="bh">${safe(x.html)}</h3></div></div>`;
    if (x.type === 'p') {
      const dc = firstP ? ' dc' : '';
      firstP = false;
      return `<div class="blk${dc} row"><div class="rail"></div><div class="main"><p>${safe(x.html)}</p></div></div>`;
    }
    if (x.type === 'step') return `<div class="blk stp${x.last ? ' last' : ''} row"><div class="rail"><div class="k">${num(x.n, lang)}</div></div><div class="main"><b>${safe(x.title)}</b>${x.desc ? `<span class="d">${safe(x.desc)}</span>` : ''}</div></div>`;
    if (x.type === 'ul') return `<div class="blk row"><div class="rail"></div><div class="main"><ul class="bl">${x.items.map((i) => `<li>${safe(i)}</li>`).join('')}</ul></div></div>`;
    return `<div class="blk pull row"><div class="rail"></div><div class="main"><div class="rule"></div><p>${safe(x.html)}</p></div></div>`;
  };
  const blogFirst = page({
    lang, t, cls: 'blogpage',
    inner: `<div class="row"><div class="rail bmeta"><div><div class="lbl">${esc(b.kicker)}</div></div><div><div class="lbl dim">${esc(t.by)}</div></div><div><div class="lbl dim">${esc(t.readTime.replace('{n}', num(Math.max(1, Math.round(words / 200)), lang)))}</div></div></div>
        <div class="main bhead"><h2>${esc(b.title)}</h2>${b.lead ? `<p class="lead">${esc(b.lead)}</p>` : ''}</div></div>
      <figure class="fig"><img src="assets/blog.jpg" alt=""></figure>
      <div class="flow"></div>`,
  });
  const blogCont = page({ lang, t, cls: 'blogpage', inner: '<div class="flow"></div>' });
  const blog = `${blogFirst}<template id="cont">${blogCont}</template><div id="src">${b.blocks.map(blk).join('')}</div>`;

  // Facts page (only for weeks that have fact files): between the Blog and the social page.
  let factsPage = '';
  if (t.factList) {
    const f = t.facts;
    const dayNames = [...t.days, t.blogDay];
    const bare = (u) => u.replace(/^https?:\/\//i, '').replace(/\/$/, '');
    const item = (x, i) => `<article class="fact row">
        <div class="rail"><div class="num">${pad(i)}</div><div class="day">${esc(dayNames[i])}</div><div class="cat">${esc(t.facts.slots[x.slot])}</div></div>
        <div class="main">
          <h3>${esc(x.title)}</h3>
          <p>${esc(x.text)}</p>
          <span class="src"><u>${esc(t.facts.source)}</u>${esc(x.sourceName)}</span>
          <a class="flink" href="${esc(x.source)}"><bdi dir="ltr">${esc(bare(x.source))}</bdi></a>
        </div>
      </article>`;
    factsPage = page({
      lang, t, cls: 'factspage', attrs: 'data-fit',
      inner: `<div class="row"><div class="rail"><div class="lbl">${esc(f.kicker)}</div></div><div class="main fhead"><h2>${esc(f.title)}</h2><p class="lead">${esc(f.lead)}</p></div></div>
        <div class="facts">${t.factList.map(item).join('')}</div>`,
    });
  }

  const social = [
    ['Telegram', site.social.telegramByLang[lang]],
    ['Instagram', site.social.instagram],
    ['X', site.social.x],
    ['YouTube', site.social.youtube],
  ];
  const handle = (u) => u.replace('https://', '').replace(/^(x|instagram|youtube)\.com\//, '').replace(/^t\.me\//, '');
  const backPage = page({
    lang, t, cls: 'back',
    inner: `<div class="mark">${logoSvg}</div>
      ${slogan(t)}
      <h2>${esc(t.back.title)}</h2><p class="txt">${esc(t.back.text)}</p>
      <div class="inv"><div class="lbl">${esc(t.invite.kicker)}</div><h3>${esc(t.invite.title)}</h3><p>${esc(t.invite.text)}</p><a class="mail" href="mailto:${site.email.contact}">${esc(site.email.contact)}</a></div>
      <div class="icons">${social.map(([k, u]) => `<a class="ic" href="${u}"><div class="c">${iconSvg(k)}</div><b>${k}</b><span>${esc(handle(u))}</span></a>`).join('')}</div>
      <div class="qrrow"><a class="qr" href="${url()}">${qrSvg(url())}</a><div><p>${esc(t.back.qrCaption)}</p><span class="u">deadearthmag.com</span></div></div>`,
  });

  // After layout: fit the news pages, flow the blog over its pages, number every footer, and record any page whose content does not fit.
  const check = `<script>(async()=>{await document.fonts.ready;
const LANG=${JSON.stringify(lang)},OF=${JSON.stringify(t.ofWord)};
const num=n=>LANG==='fa'?String(n).replace(/\\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]):String(n);
document.querySelectorAll('[data-fit]').forEach(pg=>{const body=pg.querySelector('.body');const items=[...body.querySelectorAll('.story,.keys,.fact')];let z=1;while(body.scrollHeight>body.clientHeight+1&&z>.78){z=Math.round((z-.02)*100)/100;items.forEach(e=>e.style.zoom=z)}});
const st=document.querySelector('.cover .stage'),ph=document.querySelector('.cover .photo');if(st&&ph){let dy=0;while(st.scrollHeight>st.clientHeight+1&&dy<20){dy+=1;st.style.top=(121-dy)+'mm';ph.style.height=(106-dy)+'mm'}}
const src=[...document.querySelectorAll('#src > .blk')];const tpl=document.getElementById('cont');
let last=document.querySelector('.blogpage');let flow=last.querySelector('.flow');
for(const b of src){flow.appendChild(b);if(flow.scrollHeight>flow.clientHeight+1&&flow.children.length>1){const carry=[b];const before=b.previousElementSibling;if(before&&before.classList.contains('h')&&flow.children.length>2)carry.unshift(before);const pg=tpl.content.firstElementChild.cloneNode(true);last.after(pg);last=pg;flow=pg.querySelector('.flow');carry.forEach(c=>flow.appendChild(c))}}
const pages=[...document.querySelectorAll('.page')];
pages.forEach((p,i)=>{p.querySelector('.no').textContent=num(i+1)+' '+OF+' '+num(pages.length)});
const fp=document.querySelector('.factspage'),fc=document.querySelector('[data-facts-pg]');if(fp&&fc)fc.textContent=num(pages.indexOf(fp)+1);
const bad=[];pages.forEach((p,i)=>{const b=p.querySelector('.flow')||p.querySelector('.body')||p.querySelector('.stage');const c=p.querySelector('.body')||p.querySelector('.stage');if((b&&b.scrollHeight>b.clientHeight+1)||(c&&c.scrollHeight>c.clientHeight+1))bad.push(i+1)});
document.documentElement.dataset.pages=pages.length;document.documentElement.dataset.overflow=bad.join(',')||'none'})()</script>`;

  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>DeadEarth ${esc(t.edition)} ${esc(t.weekLine)}${data.sample ? ' (SAMPLE)' : ''}</title><style>${css}</style></head><body>${cover}${news1}${news2}${blog}${factsPage}${backPage}${check}</body></html>`;
}

function findBrowser() {
  const c = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ];
  return c.find(existsSync);
}

// Chrome writes each link with a visible highlight mode; set it to none and the border to zero so
// PDF viewers do not draw a coloured box over the link when it is hovered or pressed.
async function quietLinks(path) {
  const pdf = await PDFDocument.load(readFileSync(path));
  for (const pg of pdf.getPages()) {
    const annots = pg.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const a = pdf.context.lookup(annots.get(i));
      if (!a || a.get(PDFName.of('Subtype')) !== PDFName.of('Link')) continue;
      a.set(PDFName.of('H'), PDFName.of('N'));
      a.set(PDFName.of('Border'), pdf.context.obj([PDFNumber.of(0), PDFNumber.of(0), PDFNumber.of(0)]));
    }
  }
  writeFileSync(path, await pdf.save());
}

const browser = findBrowser();
const profile = mkdtempSync(join(tmpdir(), 'deadearth-pdf-'));
let failed = false;

for (const lang of wanted) {
  const base = `DeadEarth-Weekly-${data.year}-W${String(data.week).padStart(2, '0')}${data.sample ? '-SAMPLE' : ''}-${lang}`;
  const htmlPath = join(outDir, `${base}.html`);
  writeFileSync(htmlPath, build(lang));
  if (htmlOnly) {
    console.log('html', htmlPath);
    continue;
  }
  if (!browser) throw new Error('Chrome or Edge was not found.');
  const common = ['--headless=new', '--disable-gpu', `--user-data-dir=${profile}`, '--virtual-time-budget=8000'];
  const dom = spawnSync(browser, [...common, '--dump-dom', pathToFileURL(htmlPath).href], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const m = /data-overflow="([^"]*)"/.exec(dom.stdout ?? '');
  if (!m || m[1] !== 'none') {
    console.error(`${lang}: content does not fit on page(s) ${m ? m[1] : '(check did not run)'}`);
    failed = true;
  }
  const pdfPath = join(outDir, `${base}.pdf`);
  const r = spawnSync(browser, [...common, '--no-pdf-header-footer', `--print-to-pdf=${pdfPath}`, pathToFileURL(htmlPath).href], { encoding: 'utf8' });
  if (!existsSync(pdfPath)) throw new Error(`${lang}: PDF was not written.\n${r.stderr}`);
  await quietLinks(pdfPath);
  console.log('pdf ', pdfPath, `(${/data-pages="(\d+)"/.exec(dom.stdout ?? '')?.[1] ?? '?'} pages)`);
}
rmSync(profile, { recursive: true, force: true });
if (failed) process.exitCode = 1;

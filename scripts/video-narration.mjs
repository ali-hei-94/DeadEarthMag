// Turns the YouTube scripts of one story into plain narration text files.
//   node scripts/video-narration.mjs social-kit/categories/intelligence/2026-10-26
//   node scripts/video-narration.mjs social-kit/blog/2026-10-31 sick-earth     (Saturday blog: long video + weekly Short)
// News story: writes video/audio/shorts/<date>-<category>/narration.<lang>.txt
// Blog: writes video/audio/long/<date>-<slug>/ (youtube-long) and video/audio/shorts/<date>-weekly/ (youtube-short)
// A last paragraph that is the magazine name + the slogan is NOT part of the narration: the
// fixed outro (video/audio/outro/) says it instead. New scripts do not contain it at all.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, basename, dirname, resolve } from 'node:path';

const dir = resolve(process.argv[2] || '');
if (!process.argv[2] || !existsSync(dir)) {
  console.error('Usage: node scripts/video-narration.mjs <social-kit folder of one story> [blog slug]');
  process.exit(1);
}
const date = basename(dir);
const category = basename(dirname(dir));
// Saturday "whole news" long video (social-kit/weekly/<year>-W<nn>/youtube-long.<lang>.md) -> video/audio/long/<year>-W<nn>-news/
const KINDS = category === 'blog'
  ? [['youtube-long', resolve('video/audio/long', `${date}-${process.argv[3] || 'blog'}`)], ['youtube-short', resolve('video/audio/shorts', `${date}-weekly`)]]
  : category === 'weekly'
    ? [['youtube-long', resolve('video/audio/long', `${date}-news`)]]
    : [['youtube-short', resolve('video/audio/shorts', `${date}-${category}`)]];

for (const [kind, out] of KINDS) {
  mkdirSync(out, { recursive: true });
  for (const lang of ['en', 'fa', 'ar']) {
    const file = join(dir, `${kind}.${lang}.md`);
    if (!existsSync(file)) { console.warn(`skip ${kind} ${lang}: ${file} not found`); continue; }
    const text = readFileSync(file, 'utf8').replace(/([^\s>])>[ \t]*$/gm, '$1\n>'); // a stray ">" at a line end is a paragraph break
    const part = text.split(/^## Narration.*$/m)[1];
    if (!part) { console.warn(`skip ${kind} ${lang}: no Narration section`); continue; }
    const paragraphs = part
      .split(/\r?\n\s*>\s*\r?\n|\r?\n\r?\n/)
      .map((p) => p.split(/\r?\n/).filter((l) => l.trim().startsWith('>')).map((l) => l.replace(/^\s*>\s?/, '').trim()).join(' '))
      .filter(Boolean);
    // Older scripts end with the magazine name + slogan: replaced by the fixed outro. Scripts from 2026-11-03 on have no welcome and no ending.
    const outroFile = resolve('video/audio/outro', `outro.${lang}.txt`);
    const outro = existsSync(outroFile) ? readFileSync(outroFile, 'utf8').replace(/\s+/g, ' ').trim() : '';
    if (outro && paragraphs.length && paragraphs[paragraphs.length - 1].replace(/\s+/g, ' ').trim() === outro) paragraphs.pop();
    // Persian brand name (owner, 2026-11-29): the voice read plain «دد ارث» as «دَدِ ارث»; the right reading is «دِد ارث» (kasra on the first dal).
    // Done here as a safety net, after the outro match above, so a script that forgot the mark still gets it. Captions strip the mark (U+064B-0652).
    const fixed = lang === 'fa' ? paragraphs.map((p) => p.replace(/(^|[\s«"(])د[ً-ْ]*د[ً-ْ]*([\s‌]+)ا[ً-ْ]*رث/g, '$1دِد$2ارث')) : paragraphs;
    writeFileSync(join(out, `narration.${lang}.txt`), fixed.join('\n\n') + '\n');
    console.log(`${kind} ${lang}: ${paragraphs.length} paragraphs, ${paragraphs.join(' ').length} characters -> ${out}`);
  }
}

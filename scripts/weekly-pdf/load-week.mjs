// Reads one week of real articles and returns what the PDF builder needs.
//   news: <content>/news/<yyyy>/<mm>/<dd>/<category>-<slug>.<lang>.md   (Monday to Friday, one per day)
//   blog: <content>/blog/<yyyy>/W<ww>/<slug>.<lang>.md                  (Saturday)
// See scripts/weekly-pdf/README.md for the front matter each file needs.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import YAML from 'yaml';
import { Lexer, parseInline } from 'marked';

const LANGS = ['en', 'fa', 'ar'];
const LABELS = ['certain', 'probable', 'estimate'];
const MONTHS = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  fa: ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'],
  ar: ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'],
};
const faDigits = (s) => String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
const pad2 = (n) => String(n).padStart(2, '0');

/** ISO week of a date (UTC): { year, week } */
export function isoWeekOf(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) };
}

/** Monday (UTC) of an ISO week */
export function mondayOf(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() || 7) - 1) + (week - 1) * 7);
  return monday;
}

/** The first edition is "Week 1" (26–31 October 2026, ISO week 2026-W44); every later week counts on from it. */
const FIRST_EDITION = { year: 2026, week: 44 };

/** The number printed on the PDF: how many weeks since the first edition, counting it as 1 (never below 1, for the sample week) */
export function editionNumber(year, week) {
  const first = mondayOf(FIRST_EDITION.year, FIRST_EDITION.week);
  return Math.max(1, Math.round((mondayOf(year, week) - first) / (7 * 86400000)) + 1);
}

function weekLine(lang, isoYear, week, from, to) {
  const m = MONTHS[lang];
  const d = (n) => (lang === 'fa' ? faDigits(n) : String(n));
  const y = d(to.getUTCFullYear());
  const w = d(editionNumber(isoYear, week));
  const sameMonth = from.getUTCMonth() === to.getUTCMonth();
  if (lang === 'en') {
    const range = sameMonth ? `${from.getUTCDate()}–${to.getUTCDate()} ${m[to.getUTCMonth()]}` : `${from.getUTCDate()} ${m[from.getUTCMonth()]} – ${to.getUTCDate()} ${m[to.getUTCMonth()]}`;
    return `Week ${w} · ${range} ${y}`;
  }
  if (lang === 'fa') {
    const range = sameMonth ? `${d(from.getUTCDate())} تا ${d(to.getUTCDate())} ${m[to.getUTCMonth()]}` : `${d(from.getUTCDate())} ${m[from.getUTCMonth()]} تا ${d(to.getUTCDate())} ${m[to.getUTCMonth()]}`;
    return `هفتهٔ ${w} · ${range} ${y}`;
  }
  const range = sameMonth ? `${from.getUTCDate()}–${to.getUTCDate()} ${m[to.getUTCMonth()]}` : `${from.getUTCDate()} ${m[from.getUTCMonth()]} – ${to.getUTCDate()} ${m[to.getUTCMonth()]}`;
  return `الأسبوع ${w} · ${range} ${y}`;
}

function readArticle(path) {
  const raw = readFileSync(path, 'utf8');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) throw new Error(`${path}: no front matter (--- block) at the top`);
  let fm;
  try {
    fm = YAML.parse(m[1]) ?? {};
  } catch (e) {
    throw new Error(`${path}: front matter is not valid YAML (${e.message})`);
  }
  return { fm, body: m[2] };
}

const text = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;
// The PDF page holds about 120 words of impact text per story (what the earlier weeks had). A longer note is cut after
// the last whole sentence that fits; the article file itself is never changed.
const IMPACT_MAX = 120;
const cutToSentences = (s, max) => {
  if (wordCount(s) <= max) return s;
  const parts = s.split(/(?<=[.!?؟۔])\s+/);
  let out = '';
  for (const part of parts) {
    const next = out ? `${out} ${part}` : part;
    if (out && wordCount(next) > max) break;
    out = next;
  }
  return out;
};

/** Markdown of the Saturday piece -> flat list of blocks the PDF flows over its pages. */
export function blogBlocks(md) {
  const blocks = [];
  for (const tok of new Lexer({ gfm: true }).lex(md)) {
    if (tok.type === 'heading') blocks.push({ type: 'h', html: parseInline(tok.text) });
    else if (tok.type === 'paragraph') blocks.push({ type: 'p', html: parseInline(tok.text) });
    else if (tok.type === 'blockquote') blocks.push({ type: 'quote', html: parseInline(tok.text.replace(/^>\s?/gm, '').trim()) });
    else if (tok.type === 'list' && tok.ordered) {
      tok.items.forEach((it, i) => {
        const html = parseInline(it.text.trim());
        const split = /^<strong>([\s\S]*?)<\/strong>\s*([\s\S]*)$/.exec(html);
        blocks.push({ type: 'step', n: (Number(tok.start) || 1) + i, title: split ? split[1] : html, desc: split ? split[2] : '', last: i === tok.items.length - 1 });
      });
    } else if (tok.type === 'list') blocks.push({ type: 'ul', items: tok.items.map((it) => parseInline(it.text.trim())) });
    // spaces, rules, raw html and images are left out on purpose
  }
  return blocks;
}

export function loadWeek({ root, content, year, week, strings, langs = LANGS, sample = false, includeDrafts = false, site }) {
  const monday = mondayOf(year, week);
  const day = (i) => new Date(monday.getTime() + i * 86400000);
  const saturday = day(5);
  const problems = [];
  const rotation = site.weekdayCategoryRotation;
  const dirOf = (i) => {
    const d = day(i);
    return join(content, 'news', String(d.getUTCFullYear()), pad2(d.getUTCMonth() + 1), pad2(d.getUTCDate()));
  };

  // ---- news: one folder per weekday ----
  const days = [0, 1, 2, 3, 4].map((i) => {
    const dir = dirOf(i);
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /\.(en|fa|ar)\.md$/.test(f)) : [];
    const bases = [...new Set(files.map((f) => f.replace(/\.(en|fa|ar)\.md$/, '')))];
    const want = rotation[String(i + 1)];
    const base = bases.find((b) => b.startsWith(`${want}-`)) ?? bases[0];
    if (bases.length > 1) problems.push(`${dir}: more than one story for the day (${bases.join(', ')}); using ${base}`);
    return { i, dir, base, want };
  });

  // ---- blog: folder of the ISO week ----
  const blogRoot = join(content, 'blog', String(year));
  const blogDir = [`W${pad2(week)}`, pad2(week), `W${week}`].map((n) => join(blogRoot, n)).find(existsSync);
  const blogFiles = blogDir ? readdirSync(blogDir).filter((f) => /\.(en|fa|ar)\.md$/.test(f)) : [];
  const blogBases = [...new Set(blogFiles.map((f) => f.replace(/\.(en|fa|ar)\.md$/, '')))].sort();
  const blogBase = blogBases.find((b) => existsSync(join(blogDir, `${b}.en.md`))) ?? blogBases[0];
  if (blogBases.length > 1) problems.push(`${blogDir}: more than one blog piece (${blogBases.join(', ')}); using ${blogBase}`);

  const data = { sample, year, week, slugs: [], categories: [], labels: [], images: {}, lang: {} };
  const missing = [];

  // ---- facts: content/facts/<yyyy>/<mm>/<dd>.<lang>.md, Monday to Saturday, one sourced fact a day ----
  // A week with no fact file at all (the weeks before the Facts page existed, the sample week) simply has no facts page.
  const factFile = (i, lang) => join(content, 'facts', String(day(i).getUTCFullYear()), pad2(day(i).getUTCMonth() + 1), `${pad2(day(i).getUTCDate())}.${lang}.md`);
  const hasFacts = [0, 1, 2, 3, 4, 5].some((i) => langs.some((l) => existsSync(factFile(i, l))));

  for (const lang of langs) {
    const t = { ...strings[lang], weekLine: weekLine(lang, year, week, monday, saturday), stories: [], blog: null, factList: null };
    const labels = [];
    const cats = [];
    const slugs = [];

    for (const dd of days) {
      const where = `news ${dd.dir}`;
      if (!dd.base) {
        missing.push(`${lang}: no story in ${where}`);
        continue;
      }
      const file = join(dd.dir, `${dd.base}.${lang}.md`);
      if (!existsSync(file)) {
        missing.push(`${lang}: missing ${file}`);
        continue;
      }
      const { fm } = readArticle(file);
      if (fm.draft === true && !includeDrafts) {
        missing.push(`${lang}: ${file} is still a draft`);
        continue;
      }
      const category = String(fm.category ?? dd.base.split('-')[0]);
      if (!site.categories.some((c) => c.slug === category)) missing.push(`${file}: unknown category "${category}"`);
      if (category !== dd.want) problems.push(`${file}: category ${category} on a day that belongs to ${dd.want}`);
      const label = String(fm.impactLabel ?? '').toLowerCase();
      if (!LABELS.includes(label)) missing.push(`${file}: impactLabel must be one of ${LABELS.join(' / ')} (got "${fm.impactLabel ?? ''}")`);
      const summary = text(fm.summary);
      const impactFull = text(fm.impactNotes);
      const impact = cutToSentences(impactFull, IMPACT_MAX);
      const headline = text(fm.title);
      if (!headline) missing.push(`${file}: title is empty`);
      if (!summary) missing.push(`${file}: summary is empty (the PDF shows this short text, about 60-80 words)`);
      if (!impact) missing.push(`${file}: impactNotes is empty (the one or two sentences of the Planet Impact Statement)`);
      if (wordCount(summary) > 100) problems.push(`${file}: summary has ${wordCount(summary)} words; the PDF page may not fit it`);
      if (wordCount(impactFull) > IMPACT_MAX) problems.push(`${file}: impactNotes has ${wordCount(impactFull)} words; the PDF shows the first ${wordCount(impact)} (whole sentences)`);
      t.stories.push({ headline, summary, impact });
      labels.push(label);
      cats.push(category);
      slugs.push(dd.base.replace(`${category}-`, ''));
    }

    if (!blogBase) {
      missing.push(`${lang}: no blog piece in ${join(blogRoot, `W${pad2(week)}`)}`);
    } else {
      const file = join(blogDir, `${blogBase}.${lang}.md`);
      if (!existsSync(file)) missing.push(`${lang}: missing ${file}`);
      else {
        const { fm, body } = readArticle(file);
        if (fm.draft === true && !includeDrafts) missing.push(`${lang}: ${file} is still a draft`);
        const title = text(fm.title);
        if (!title) missing.push(`${file}: title is empty`);
        const blocks = blogBlocks(body);
        if (!blocks.length) missing.push(`${file}: the body is empty`);
        const words = wordCount(body);
        t.blog = { title, lead: text(fm.summary), kicker: strings[lang].blogKicker, blocks, words };
        if (lang === langs[0] || lang === 'en') data.images = { ...data.images, cover: fm.pdfCover ?? data.images.cover, blog: fm.image ?? data.images.blog };
        if (!text(fm.summary)) problems.push(`${file}: no summary, so the Blog page has no lead line`);
      }
    }

    if (hasFacts) {
      const facts = [];
      for (let i = 0; i < 6; i++) {
        const file = factFile(i, lang);
        if (!existsSync(file)) {
          missing.push(`${lang}: missing fact ${file}`);
          continue;
        }
        const { fm } = readArticle(file);
        if (fm.draft === true && !includeDrafts) {
          missing.push(`${lang}: ${file} is still a draft`);
          continue;
        }
        const slot = ['top', 'middle', 'bottom'].find((s) => text(fm[s]?.text));
        if (!slot) {
          missing.push(`${file}: no fact (top / middle / bottom with a text)`);
          continue;
        }
        const f = fm[slot];
        const source = text(f.source);
        const sourceName = text(f.sourceName);
        if (!/^https?:\/\//i.test(source)) missing.push(`${file}: the source must be a web address (got "${source}")`);
        if (!sourceName) missing.push(`${file}: sourceName is empty`);
        const factText = text(f.text);
        facts.push({ slot, title: text(f.title) || factText.split(/(?<=[.!?؟])\s/)[0], text: factText, source, sourceName });
      }
      t.factList = facts.length === 6 ? facts : null;
    }

    if (labels.length === 5) {
      if (data.labels.length === 0) {
        data.labels = labels;
        data.categories = cats;
        data.slugs = slugs;
      } else if (JSON.stringify(data.labels) !== JSON.stringify(labels)) {
        missing.push(`${lang}: impactLabel values differ from the other language(s): ${labels} vs ${data.labels}`);
      } else if (JSON.stringify(data.slugs) !== JSON.stringify(slugs)) {
        problems.push(`${lang}: slugs differ from the other language(s); the PDF links use the first language's`);
      }
    }
    data.lang[lang] = t;
  }

  data.monday = monday;
  data.saturday = saturday;
  return { data, missing, problems };
}

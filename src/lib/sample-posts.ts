/**
 * Made-up articles for the design preview only (DEADEARTH_SAMPLE=1, see posts.ts). They are never part of the real build.
 * The pictures are the ones already on the site; the titles are placeholders in the three languages.
 */
import { site } from './site';
import type { Post } from './posts';
import type { Locale } from './i18n';

const titles: Record<Locale, string[]> = {
  en: [
    'The data center that now drinks a river',
    'Why a chip factory moved to the desert',
    'Satellites are watching the forests burn, and counting',
    'What a battery really costs the ground it comes from',
    'A city that cooled itself with trees',
    'The quiet math of a single AI answer',
    'Robots on the farm: fewer hands, more soil',
    'Mining the sea floor: who is allowed to look?',
  ],
  fa: [
    'مرکز داده‌ای که حالا یک رود را می‌نوشد',
    'چرا کارخانه‌ی تراشه به بیابان رفت',
    'ماهواره‌ها آتش‌سوزی جنگل‌ها را می‌بینند و می‌شمارند',
    'باتری واقعاً چقدر برای زمینی که از آن می‌آید هزینه دارد',
    'شهری که خودش را با درخت خنک کرد',
    'حساب بی‌صدای یک پاسخ هوش مصنوعی',
    'ربات‌ها در مزرعه: دست کمتر، خاک بیشتر',
    'استخراج از کف دریا: چه کسی اجازه‌ی نگاه کردن دارد؟',
  ],
  ar: [
    'مركز البيانات الذي يشرب نهرًا الآن',
    'لماذا انتقل مصنع الرقائق إلى الصحراء',
    'الأقمار الصناعية ترى الغابات تحترق وتحصيها',
    'كم تكلّف البطارية فعلًا الأرضَ التي تأتي منها',
    'مدينة بردت نفسها بالأشجار',
    'الحساب الصامت لإجابة واحدة من الذكاء الاصطناعي',
    'الروبوتات في المزرعة: أيدٍ أقل وتربة أكثر',
    'التعدين في قاع البحر: من يُسمح له بالنظر؟',
  ],
};

const pictures = [
  '/assets/pages/city-clouds-1600.webp',
  '/assets/pages/earth-green-1600.webp',
  '/assets/pages/city-river-1600.webp',
  '/assets/hero/scene-1-1280.webp',
  '/assets/pages/city-valley-1600.webp',
  '/assets/pages/earth-dead-1600.webp',
  '/assets/hero/scene-3-1280.webp',
  '/assets/pages/city-slope-1600.webp',
  '/assets/hero/scene-2-1280.webp',
  '/assets/hero/scene-4-1280.webp',
];

export function samplePosts(locale: Locale, where: string): Post[] {
  const blog = where === 'blog';
  const shift = blog ? 3 : Math.max(0, site.categories.findIndex((c) => c.slug === where)) * 2;
  const count = 7; // the large block and two full rows of three
  return Array.from({ length: count }, (_, i): Post => {
    const day = new Date(Date.UTC(2026, 9, 22 - (blog ? i * 7 : i), 8, 0, 0));
    const slug = `sample-${i + 1}`;
    return {
      kind: blog ? 'blog' : 'news',
      category: blog ? '' : where,
      slug,
      title: titles[locale][(i + shift) % titles[locale].length],
      description: '',
      image: pictures[(i + shift) % pictures.length],
      publishAt: day,
      minutes: 3 + ((i * 3 + shift) % 6),
      href: `/${locale}/${blog ? 'blog' : where}/${slug}/`,
    };
  });
}

/* ---------------------------------------------------------------- one made-up article page, for the design preview */

const bodies: Record<Locale, string> = {
  en: `<p>A sample paragraph of the story. It says what happened, who did it and when, in plain words and short sentences, the way the magazine writes every day.</p>
<p>A second paragraph gives the number that matters and where it comes from. Each figure has its date, and the source is named so the reader can check it.</p>
<h2>What it means for the Earth</h2>
<p>This part counts the cost: energy, water, materials, land, waste. When we worked a number out ourselves, we say so, and we show the inputs.</p>
<ul><li>A first real suggestion, short, from a real source.</li><li>A second one, if there is one.</li></ul>
<h2>Tell us what you think</h2>
<p>Do you know more about this? Send us your idea or your correction. A person reads every message.</p>
<h2>Sources</h2>
<ol><li><a href="#">A sample source, 22 October 2026</a></li><li><a href="#">A second sample source, 21 October 2026</a></li></ol>`,
  fa: `<p>یه بند نمونه از خبر. می‌گه چی شد، کی انجامش داد و کی، با کلمه‌های ساده و جمله‌های کوتاه، همون‌طور که مجله هر روز می‌نویسه.</p>
<p>بند دوم عددی رو که مهمه می‌گه و اینکه از کجا اومده. هر عدد تاریخ خودش رو داره و منبع اسم برده می‌شه تا خواننده بتونه بررسی کنه.</p>
<h2>برای زمین یعنی چی</h2>
<p>این بخش هزینه رو می‌شماره: انرژی، آب، مواد، زمین، زباله. وقتی عددی رو خودمون حساب کرده باشیم، می‌گیم و ورودی‌ها رو نشون می‌دیم.</p>
<ul><li>یه پیشنهاد واقعی اول، کوتاه، از یه منبع واقعی.</li><li>یکی دیگه، اگه باشه.</li></ul>
<h2>نظرتون رو بگین</h2>
<p>بیشتر از این می‌دونین؟ ایده یا اصلاحیه‌تون رو برامون بفرستین. یه آدم هر پیام رو می‌خونه.</p>
<h2>منبع‌ها</h2>
<ol><li><a href="#">یه منبع نمونه، ۲۲ اکتبر ۲۰۲۶</a></li><li><a href="#">منبع نمونه‌ی دوم، ۲۱ اکتبر ۲۰۲۶</a></li></ol>`,
  ar: `<p>فقرة نموذجية من الخبر. تقول ما حدث ومن فعله ومتى، بكلمات بسيطة وجمل قصيرة، كما تكتب المجلة كل يوم.</p>
<p>الفقرة الثانية تذكر الرقم المهم ومن أين جاء. لكل رقم تاريخه، ويُذكر المصدر ليتحقق منه القارئ.</p>
<h2>ماذا يعني هذا للأرض</h2>
<p>يحسب هذا الجزء الكلفة: الطاقة والماء والمواد والأرض والنفايات. وعندما نحسب رقمًا بأنفسنا نقول ذلك ونعرض المعطيات.</p>
<ul><li>اقتراح حقيقي أول، قصير، من مصدر حقيقي.</li><li>اقتراح ثانٍ إن وُجد.</li></ul>
<h2>أخبرنا برأيك</h2>
<p>هل تعرف أكثر عن هذا؟ أرسل لنا فكرتك أو تصحيحك. شخص حقيقي يقرأ كل رسالة.</p>
<h2>المصادر</h2>
<ol><li><a href="#">مصدر نموذجي، 22 أكتوبر 2026</a></li><li><a href="#">مصدر نموذجي ثانٍ، 21 أكتوبر 2026</a></li></ol>`,
};

const impact: Record<Locale, string> = {
  en: 'We worked this out ourselves, so it is an estimate and not research. 100 MW × 8,760 hours is about 876 gigawatt-hours a year, if the centre runs at full load all year.',
  fa: 'این رو خودمون حساب کردیم، پس برآورده و تحقیق نیست. ۱۰۰ مگاوات ضرب در ۸۷۶۰ ساعت می‌شه حدود ۸۷۶ گیگاوات‌ساعت در سال، اگه مرکز تمام سال با ظرفیت کامل کار کنه.',
  ar: 'حسبنا هذا بأنفسنا، فهو تقدير وليس بحثًا. 100 ميغاواط × 8760 ساعة تساوي نحو 876 غيغاواط ساعة في السنة، إذا عمل المركز بكامل طاقته طوال العام.',
};

const labels = ['estimate', 'certain', 'probable'];

export function articleSample(locale: Locale, kind: 'news' | 'blog', category: string, slug: string) {
  const post = samplePosts(locale, kind === 'blog' ? 'blog' : category).find((p) => p.slug === slug);
  if (!post) return null;
  const n = Number(slug.replace(/\D/g, '')) || 1;
  const summary = bodies[locale].replace(/<[^>]+>/g, ' ').trim().split(/(?<=[.؟])\s/)[0];
  return {
    post: { ...post, description: summary },
    extras: {
      summary,
      author: 'DeadEarth Desk',
      imageAlt: '',
      heroImage: '',
      heroFocus: '',
      tags: [],
      impactLabel: kind === 'blog' ? '' : labels[n % 3],
      impactNotes: kind === 'blog' ? '' : impact[locale],
      translationStatus: kind === 'blog' && locale !== 'fa' ? 'ai' : '',
    },
    textLocale: locale,
    html: bodies[locale],
  };
}

export function sampleRoutes(kind: 'news' | 'blog') {
  const wheres = kind === 'blog' ? ['blog'] : site.categories.map((c) => c.slug);
  return wheres.flatMap((where) =>
    samplePosts('en', where).flatMap((p) =>
      (['en', 'fa', 'ar'] as Locale[]).map((lang) => ({
        lang,
        kind,
        category: p.category,
        slug: p.slug,
        // the last sample of every topic shows the "not translated yet" page in Persian and Arabic
        from: (p.slug === 'sample-7' && lang !== 'en' ? 'en' : lang) as Locale,
        available: (p.slug === 'sample-7' ? ['en'] : ['en', 'fa', 'ar']) as Locale[],
      })),
    ),
  );
}

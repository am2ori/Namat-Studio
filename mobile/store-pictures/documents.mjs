// The documents the store pictures are taken of: a contract to sign, a form to fill in and a report to read, in Arabic
// and in English. Everybody and everything in them is invented. Set by a real browser (so Arabic is joined and ordered
// as in documents of real programs) in the app's own open font, and written to `documents/`, which is in the repository:
// the builders of the apps take the files as they are.
//
//   node mobile/store-pictures/documents.mjs
//
// The same Chromium gives the same bytes: dates are fixed, and nothing is drawn by chance.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { PDFDict, PDFDocument, PDFHexString, PDFName, TextAlignment } from 'pdf-lib';

const require = createRequire(import.meta.url);
const OUT = resolve(import.meta.dirname, 'documents');
const WIDTH = 794;
const HEIGHT = 1123;
const DATE = new Date('2027-01-01T00:00:00Z');

export const NAMES = {
  contract: { ar: 'اتفاقية.pdf', en: 'agreement.pdf' },
  form: { ar: 'حجز-قاعة.pdf', en: 'booking.pdf' },
  report: { ar: 'تقرير-الحديقة.pdf', en: 'garden-report.pdf' },
};

const font = (subset, weight) => {
  const file = require.resolve(`@fontsource/tajawal/files/tajawal-${subset}-${weight}-normal.woff2`);
  return `@font-face{font-family:T;font-weight:${weight};src:url(data:font/woff2;base64,${readFileSync(file).toString('base64')})}`;
};

const CSS = `${['arabic', 'latin'].flatMap((s) => [400, 500, 700, 800].map((w) => font(s, w))).join('')}
  @page{size:${WIDTH}px ${HEIGHT}px;margin:0}
  *{box-sizing:border-box} body{margin:0;font-family:T;color:#1f2430;-webkit-print-color-adjust:exact}
  section{width:${WIDTH}px;height:${HEIGHT}px;padding:60px 68px;position:relative;overflow:hidden;break-after:page}
  h1{font-size:38px;line-height:1.3;margin:0 0 10px;font-weight:800}
  h2,h3{font-size:24px;margin:26px 0 8px;color:#9f1239;font-weight:800}
  p{font-size:21px;line-height:1.75;margin:0 0 12px}
  .rule{height:6px;width:96px;background:#e11d48;border-radius:3px;margin:0 0 22px}
  .sub{font-size:18px;color:#5b6270;margin:0 0 8px}
  .foot{position:absolute;bottom:30px;inset-inline:68px;display:flex;justify-content:space-between;font-size:14px;color:#7a8090}
  table{width:100%;border-collapse:collapse;font-size:18px;margin:8px 0 4px}
  td,th{padding:9px 12px;border-bottom:1px solid #e4e2dc;text-align:start} th{background:#f6f4ef;font-weight:700}
  .line{position:absolute;border-top:2px solid #1f2430;width:238px;padding-top:8px;font-size:17px}
  .label{position:absolute;font-size:19px;font-weight:700}`;

const page = (lang, body) =>
  `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8">` +
  `<title>TITLE</title><style>${CSS}</style><body>${body}</body></html>`;

// ---------------------------------------------------------------- the contract: one page, signed by one side only

const CONTRACT = {
  ar: {
    title: 'اتفاقية تصميم',
    sub: 'بين «دار الندى للنشر» و«ورشة سهيل للتصميم»',
    parts: [
      ['موضوع الاتفاقية', 'تصمّم الورشة غلاف كتاب «حدائق صغيرة» وصفحاته الداخلية، وتسلّم ملفات جاهزة للطباعة.'],
      [
        'المدة والتسليم',
        'يُسلَّم النموذج الأول خلال أسبوعين من التوقيع، والنسخة النهائية بعد أسبوع من اعتماد الملاحظات.',
      ],
      ['المقابل', 'تدفع الدار المبلغ على دفعتين: النصف عند التوقيع، والنصف عند التسليم النهائي.'],
    ],
    table: [
      ['المرحلة', 'الموعد', 'المبلغ'],
      ['النموذج الأول', '15 مارس', '2,000'],
      ['النسخة النهائية', '5 أبريل', '2,000'],
    ],
    agreed: 'وقّع الطرفان على ما سبق.',
    us: 'دار الندى للنشر',
    them: 'ورشة سهيل للتصميم',
    foot: 'نسخة للتجربة · الأسماء والأرقام متخيّلة',
  },
  en: {
    title: 'Design agreement',
    sub: 'Between Juniper Lane Books and Marlow Design Workshop',
    parts: [
      [
        'What is agreed',
        'The workshop designs the cover and the inside pages of the book “Small Gardens” and hands over files that are ready to print.',
      ],
      [
        'Time and delivery',
        'A first draft is due two weeks after signing, and the final files one week after the remarks are settled.',
      ],
      ['Payment', 'The publisher pays in two parts: half on signing and half on final delivery.'],
    ],
    table: [
      ['Stage', 'Due', 'Amount'],
      ['First draft', '15 March', '2,000'],
      ['Final files', '5 April', '2,000'],
    ],
    agreed: 'Both sides sign to agree.',
    us: 'Juniper Lane Books',
    them: 'Marlow Design Workshop',
    foot: 'A sample · every name and number is invented',
  },
};

/** Where the two signature lines stand, in CSS pixels of the page. The empty one is the reader's own. */
export const SIGNATURE_LINE = { top: 1000, width: 238, side: 68 };

function contract(lang) {
  const t = CONTRACT[lang];
  const start = lang === 'ar' ? 'right' : 'left';
  const end = lang === 'ar' ? 'left' : 'right';
  const row = (cells, tag) => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  // The other side has signed: a stroke of no real person.
  const scrawl = `<svg style="position:absolute;top:${SIGNATURE_LINE.top - 66}px;${end}:${SIGNATURE_LINE.side + 30}px" width="180" height="66" viewBox="0 0 180 66" fill="none" stroke="#1d3a8a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 48C22 12 34 6 34 24S22 58 40 46S58 18 66 26S62 52 76 42S94 30 100 40S112 52 126 30S138 20 134 38S150 50 172 34M30 56C70 50 120 52 160 46"/></svg>`;
  return page(
    lang,
    `<section><h1>${t.title}</h1><div class="rule"></div><p class="sub">${t.sub}</p>
    ${t.parts.map(([h, p]) => `<h2>${h}</h2><p>${p}</p>`).join('')}
    <table>${row(t.table[0], 'th')}${t.table
      .slice(1)
      .map((r) => row(r, 'td'))
      .join('')}</table>
    <p style="margin-top:22px">${t.agreed}</p>
    ${scrawl}
    <div class="line" style="top:${SIGNATURE_LINE.top}px;${start}:${SIGNATURE_LINE.side}px">${t.us}</div>
    <div class="line" style="top:${SIGNATURE_LINE.top}px;${end}:${SIGNATURE_LINE.side}px">${t.them}</div>
    <div class="foot" style="bottom:26px;justify-content:center">${t.foot}</div></section>`
  );
}

// ---------------------------------------------------------------- the form: a hall of a library, half filled in

const FORM = {
  ar: {
    title: 'حجز قاعة',
    sub: 'مكتبة حي الزيتون',
    intro: 'املأ الخانات ثم احفظ الملف وأرسله إلى أمين المكتبة.',
    rows: [
      ['name', 'اسم المنظّم', 'ريم الصالح'],
      ['event', 'اسم الفعالية', 'أمسية القصة القصيرة'],
      ['day', 'اليوم', 'الخميس 18 مارس'],
      ['time', 'من الساعة', '6:00 إلى 8:00 مساءً'],
      ['people', 'عدد الحضور', '25'],
    ],
    room: 'القاعة',
    rooms: ['قاعة القراءة', 'قاعة الاجتماعات', 'ركن الأطفال'],
    needs: 'نحتاج إلى',
    checks: [
      ['chairs', 'كراسي إضافية', true],
      ['screen', 'شاشة عرض', true],
      ['tea', 'ركن للشاي', false],
    ],
    notes: 'ملاحظات',
    note: 'سنصل قبل الموعد بنصف ساعة لترتيب الكراسي.',
  },
  en: {
    title: 'Room booking',
    sub: 'Olive Hill Library',
    intro: 'Fill in the boxes, save the file and send it to the librarian.',
    rows: [
      ['name', 'Organiser', 'Maya Ellison'],
      ['event', 'Event', 'Short story evening'],
      ['day', 'Day', 'Thursday 18 March'],
      ['time', 'Time', '6:00 to 8:00 pm'],
      ['people', 'How many people', '25'],
    ],
    room: 'Room',
    rooms: ['Reading room', 'Meeting room', 'Children’s corner'],
    needs: 'We need',
    checks: [
      ['chairs', 'More chairs', true],
      ['screen', 'A screen', true],
      ['tea', 'A tea table', false],
    ],
    notes: 'Notes',
    note: 'We will come half an hour early to set out the chairs.',
  },
};

// In CSS pixels of the page, measured from the side the language starts on.
const LABEL = 68;
const FIELD_AT = 258;
const FIELD_WIDE = WIDTH - FIELD_AT - 68;
const rowTop = (i) => 252 + i * 74;
const NOTES_TOP = 880;
const CHECK_TOP = 708;
export const checkBox = (i) => ({ x: FIELD_AT, top: CHECK_TOP + i * 52, size: 30 });

function formPage(lang) {
  const t = FORM[lang];
  const start = lang === 'ar' ? 'right' : 'left';
  const label = (text, top) => `<div class="label" style="top:${top}px;${start}:${LABEL}px">${text}</div>`;
  return page(
    lang,
    `<section><h1>${t.title}</h1><div class="rule"></div><p class="sub">${t.sub}</p><p>${t.intro}</p>
    ${t.rows.map(([, text], i) => label(text, rowTop(i) + 8)).join('')}
    ${label(t.room, rowTop(5) + 8)}
    ${label(t.needs, CHECK_TOP + 2)}
    ${t.checks.map(([, text], i) => `<div class="label" style="top:${checkBox(i).top + 2}px;${start}:${FIELD_AT + 46}px;font-weight:500">${text}</div>`).join('')}
    ${label(t.notes, NOTES_TOP + 6)}</section>`
  );
}

// ---------------------------------------------------------------- the report: twelve pages, headings, a chart, a drawing

const REPORT = {
  ar: {
    title: 'تقرير حديقة الحي',
    sub: 'ما زرعناه وما تعلمناه خلال العام',
    chart: 'الحصاد بالكيلوغرام',
    months: ['مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس'],
    caption: 'خطة الأحواض: ستة أحواض حول ممر واحد، والماء من الجهة الشمالية.',
    pages: [
      [
        'البداية',
        'بدأت حديقة الحي بقطعة أرض صغيرة خلف المكتبة. نظّف المتطوعون التربة، ورسموا الأحواض، واتفقوا على مواعيد السقي.',
        'كان الهدف بسيطاً: مكان هادئ يزرع فيه الجيران ما يأكلون، ويلتقون فيه مرة كل أسبوع.',
        'من يفعل ماذا',
        'وُزّعت المهام على مجموعات صغيرة: مجموعة للزراعة، ومجموعة للسقي، وثالثة للأدوات والمخزن.',
        'وكُتب جدول الأسبوع على لوح عند المدخل ليراه كل من يمر.',
      ],
      [
        'ما زرعناه',
        'زرعنا الطماطم والخيار والنعناع والريحان. نجح النعناع في كل الأحواض، واحتاجت الطماطم إلى دعامات وظلٍّ خفيف في الصيف.',
        'وزّعت الحديقة الشتلات الزائدة على الجيران، فوصل النعناع إلى شرفات كثيرة.',
        'ما تعلمناه',
        'الزراعة على دفعتين أفضل من دفعة واحدة، فالحصاد يمتد أسابيع أطول.',
        'والخيار يحب الصباح الباكر، فلا يُسقى عند الظهيرة.',
      ],
      [
        'الماء والتربة',
        'خفّضنا استهلاك الماء بالسقي عند الفجر وتغطية التربة بالقش. وصنعنا سماداً من بقايا المطبخ.',
        'التربة اليوم أغمق وألين مما كانت، وتحتفظ بالماء يوماً أطول.',
        'السماد',
        'يجمع الجيران قشور الخضار في دلوين، ويُقلَّب السماد مرة كل أسبوعين حتى ينضج في ثلاثة أشهر.',
        'ولا يوضع فيه لحم ولا زيت، حتى لا تفوح رائحته أو يجذب الحشرات.',
      ],
      [
        'المتطوعون',
        'شارك في الحديقة اثنان وثلاثون متطوعاً، أصغرهم في السابعة. يتولى كل حوض شخصان.',
        'أقمنا أربع ورش عن البذور والسماد والتقليم، وحضرتها العائلات.',
        'أيام الحديقة',
        'صار صباح السبت موعداً ثابتاً: ساعة للعمل، ثم شاي بالنعناع تحت المظلة.',
        'وفي نهاية الموسم أقمنا مائدة مما زرعنا، ودعونا إليها أهل الشارع كلهم.',
      ],
      [
        'العام القادم',
        'نريد إضافة حوض للأعشاب العطرية، ومقعدين في الظل، وخزان لماء المطر.',
        'من أراد المشاركة فالحديقة مفتوحة صباح كل سبت، والأدوات موجودة.',
        'ما نحتاج إليه',
        'خشب للمقاعد، وبرميل للخزان، ومن يعرف النجارة ولو قليلاً.',
        'وبذور من بيوتكم: ما زاد عندكم يكفي حوضاً كاملاً عندنا.',
      ],
      [
        'آذار… ونبدأ',
        'فتحنا التربة بعد المطر، وزرعنا بذور الطماطم في أصص صغيرة على حافة نافذة المكتبة.',
        'كان البرد ما يزال يأتي ليلاً، فغطينا الأصص بقطع من القماش.',
        'عمل الشهر',
        'إصلاح السياج، وترقيم الأحواض، وتوزيع المفاتيح على أصحاب النوبات.',
        'ومن جاء متأخراً وجد عمله مكتوباً على اللوح.',
      ],
      [
        'أبريل',
        'نقلنا الشتلات إلى الأحواض، وزرعنا النعناع في طرف كل حوض.',
        'ظهرت أول الأوراق الجديدة بعد عشرة أيام، وفرح بها الصغار أكثر من الكبار.',
        'عمل الشهر',
        'سقي خفيف كل صباح، واقتلاع الأعشاب قبل أن تكبر.',
        'وأضفنا طبقة رقيقة من السماد حول كل نبتة.',
      ],
      [
        'مايو',
        'أول قطاف: ريحان ونعناع، ثم حبات خيار صغيرة.',
        'وُضع على الطاولة عند المدخل ما زاد، يأخذ منه من يشاء.',
        'عمل الشهر',
        'نصب الدعامات للطماطم، وربط السيقان برفق.',
        'وبدأنا الزراعة الثانية في الحوضين الخاليين.',
      ],
      [
        'يونيو',
        'طال النهار واشتد الحر، فصار السقي عند الفجر وعند المغيب.',
        'نصبنا مظلة من القماش فوق أحواض الخضار الورقية.',
        'عمل الشهر',
        'قطاف مرتين في الأسبوع، ووزن الحصاد وتدوينه.',
        'وتناوب الجيران على السقي أيام السفر.',
      ],
      [
        'يوليو',
        'أكثر الشهور حصاداً: امتلأت السلال بالطماطم والخيار.',
        'أهدينا المكتبة سلة كل أسبوع، وطبخ بعضنا منها لبعض.',
        'عمل الشهر',
        'حفظ البذور من أحسن الثمار، وتجفيفها في الظل.',
        'وقص النعناع حتى يعود أكثف.',
      ],
      [
        'أغسطس',
        'بدأ الحصاد يقل، فخففنا السقي وتركنا بعض النبات يزهر للنحل.',
        'اجتمعنا في آخر الشهر لنقرر ما نزرعه في الخريف.',
        'عمل الشهر',
        'تنظيف الأدوات وتزييتها، وترتيب المخزن.',
        'وكتابة ما نجح وما لم ينجح، لئلا ننساه.',
      ],
    ],
    foot: 'تقرير للتجربة · كل ما فيه متخيّل',
  },
  en: {
    title: 'Neighbourhood garden report',
    sub: 'What we grew and what we learned this year',
    chart: 'Harvest in kilograms',
    months: ['Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'],
    caption: 'Plan of the beds: six beds round one path, with water from the north side.',
    pages: [
      [
        'How it began',
        'The garden started as a small plot behind the library. Volunteers cleared the soil, marked out the beds and agreed who waters when.',
        'The aim was simple: a quiet place where neighbours grow some of what they eat and meet once a week.',
        'Who does what',
        'The work was shared by small groups: one for planting, one for watering and a third for the tools and the shed.',
        'The plan of the week is chalked on a board by the gate, where everyone passing can read it.',
      ],
      [
        'What we grew',
        'We planted tomatoes, cucumbers, mint and basil. Mint did well in every bed; the tomatoes needed canes and a little shade in summer.',
        'Spare seedlings went to the neighbours, and the garden’s mint now stands on many balconies.',
        'What we learned',
        'Sowing in two rounds is better than one: the picking lasts several weeks longer.',
        'Cucumbers like the early morning and should not be watered at noon.',
      ],
      [
        'Water and soil',
        'We used less water by watering at dawn and covering the soil with straw, and made compost from kitchen scraps.',
        'The soil of the garden is darker and softer than it was, and stays damp a day longer.',
        'Compost',
        'Neighbours bring peelings in two buckets. The heap is turned every other week and is ready in three months.',
        'No meat and no oil go in, so that it neither smells nor draws flies.',
      ],
      [
        'Volunteers',
        'Thirty-two people worked in the garden, the youngest of them seven. Each bed is looked after by two.',
        'Four workshops on seed, compost and pruning brought whole families along.',
        'Garden days',
        'Saturday morning became the fixed hour: some work first, then mint tea under the awning.',
        'At the end of the season we laid a table with what we had grown and asked the whole street.',
      ],
      [
        'Next year',
        'We want a bed for herbs, two benches in the shade and a tank for rain water.',
        'The garden is open every Saturday morning to whoever wants to help. Tools are there.',
        'What we need',
        'Timber for the benches, a barrel for the tank and someone who knows a little joinery.',
        'And seed from your kitchens: what is left over at home fills a whole bed here.',
      ],
      [
        'March: we begin',
        'We turned the soil after the rain and sowed tomato seed in small pots on the library windowsill.',
        'The nights were still cold, so the pots were covered with pieces of cloth.',
        'Work of the month',
        'Mending the fence, numbering the beds and handing out keys for the watering turns.',
        'Whoever came late found their job written on the board.',
      ],
      [
        'April',
        'The seedlings went into the beds, with mint at the end of each one.',
        'The first new leaves showed after ten days; the children were more pleased than anybody.',
        'Work of the month',
        'A light watering every morning, and weeds pulled while they are small.',
        'A thin layer of compost went round every plant.',
      ],
      [
        'May',
        'The first picking: basil and mint, then a few small cucumbers.',
        'What was left over was put on the table by the gate for anyone to take.',
        'Work of the month',
        'Canes for the tomatoes, and the stems tied to them loosely.',
        'The second sowing went into the two empty beds.',
      ],
      [
        'June',
        'The days grew long and hot, so we watered at dawn and again at sunset.',
        'A cloth awning went up over the beds of leaves.',
        'Work of the month',
        'Picking twice a week, and every basket weighed and written down.',
        'Neighbours took turns to water for those who were away.',
      ],
      [
        'July',
        'The best month: the baskets filled with tomatoes and cucumbers.',
        'The library got a basket every week, and we cooked for one another.',
        'Work of the month',
        'Seed saved from the best fruit and dried in the shade.',
        'The mint cut back so that it returns thicker.',
      ],
      [
        'August',
        'The harvest slowed, so we watered less and let some plants flower for the bees.',
        'At the end of the month we met to choose what to sow in the autumn.',
        'Work of the month',
        'Tools cleaned and oiled, and the shed put in order.',
        'What worked and what did not, written down before we forget it.',
      ],
    ],
    foot: 'A sample report · all of it is invented',
  },
};

const HARVEST = [12, 21, 34, 48, 61, 55];
const PLANTS = ['#2f7d5b', '#4c9a6a', '#e11d48', '#6aab52', '#f59e0b', '#2f7d5b'];
const BEDS = [
  [40, 10],
  [244, 10],
  [448, 10],
  [40, 158],
  [244, 158],
  [448, 158],
];

function chart(lang) {
  const t = REPORT[lang];
  const rtl = lang === 'ar';
  const bars = HARVEST.map((value, i) => {
    const at = rtl ? 5 - i : i;
    const x = 30 + at * 100;
    const h = value * 3.6;
    return (
      `<rect x="${x}" y="${250 - h}" width="62" height="${h}" rx="6" fill="${i === 4 ? '#e11d48' : '#2f7d5b'}"/>` +
      `<text x="${x + 31}" y="${240 - h}" text-anchor="middle" font-size="18" font-weight="700" fill="#1f2430">${value}</text>` +
      `<text x="${x + 31}" y="278" text-anchor="middle" font-size="16" fill="#5b6270">${t.months[i]}</text>`
    );
  }).join('');
  return `<h3>${t.chart}</h3><svg width="658" height="290" viewBox="0 0 658 290" font-family="T" direction="ltr">${bars}<path d="M14 251H646" stroke="#c9c6be" stroke-width="2"/></svg>`;
}

/** The beds from above. In the pages of the months each is drawn with what stood in it then. */
function plan(lang, month = 0) {
  const t = REPORT[lang];
  const bed = (x, y, fill) =>
    `<rect x="${x}" y="${y}" width="170" height="92" rx="14" fill="#8a5a3b"/>` +
    [0, 1, 2, 3]
      .flatMap((i) =>
        [0, 1].map((j) => `<circle cx="${x + 28 + i * 38}" cy="${y + 27 + j * 38}" r="13" fill="${fill}"/>`)
      )
      .join('');
  return `<svg width="658" height="260" viewBox="0 0 658 260"><rect width="658" height="260" rx="18" fill="#dcefe2"/>
    <rect y="108" width="658" height="44" fill="#efe6d2"/>
    ${BEDS.map(([x, y], i) => bed(x, y, PLANTS[(i + month) % PLANTS.length])).join('')}</svg><p class="sub">${t.caption}</p>`;
}

function report(lang) {
  const t = REPORT[lang];
  const foot = (n) => `<div class="foot"><span>${t.foot}</span><span>${n}</span></div>`;
  const sections = t.pages.map(
    ([h, a, b, next, c, d], i) =>
      `<section><h2 style="margin-top:0;font-size:32px">${h}</h2><div class="rule"></div><p>${a}</p><p>${b}</p>` +
      `${i === 0 ? plan(lang) : ''}${i === 1 ? chart(lang) : ''}${i > 4 ? plan(lang, i - 4) : ''}<h3>${next}</h3><p>${c}</p><p>${d}</p>${foot(i + 2)}</section>`
  );
  const cover =
    `<section><h1 style="font-size:44px;margin-top:90px">${t.title}</h1><div class="rule"></div>` +
    `<p class="sub" style="font-size:22px">${t.sub}</p><div style="margin-top:70px">${plan(lang)}</div>${foot(1)}</section>`;
  return page(lang, cover + sections.join(''));
}

// ---------------------------------------------------------------- written out

/**
 * Chromium writes the titles of an Arabic outline with their words in the order they are painted. The headings are put
 * back as they were written, one to each entry, in order.
 */
function nameOutline(doc, headings) {
  const next = doc.catalog.lookup(PDFName.of('Outlines'), PDFDict).lookup(PDFName.of('First'), PDFDict);
  const walk = (item) => {
    for (let at = item; at; at = at.lookupMaybe(PDFName.of('Next'), PDFDict)) {
      at.set(PDFName.of('Title'), PDFHexString.fromText(headings.shift()));
      const child = at.lookupMaybe(PDFName.of('First'), PDFDict);
      if (child) walk(child);
    }
  };
  walk(next);
  if (headings.length > 0) throw new Error(`Headings without an outline entry: ${headings.join(', ')}`);
}

async function print(browser, html, title, lang, outline = false) {
  const tab = await browser.newPage();
  await tab.setContent(html.replace('TITLE', title));
  await tab.evaluate(() => document.fonts.ready);
  const bytes = await tab.pdf({
    width: `${WIDTH}px`,
    height: `${HEIGHT}px`,
    printBackground: true,
    // Headings become the document's outline, which needs tags. Only where wanted: the tags of a table carry numbers
    // that the browser counts up as it goes, and the file would differ from run to run.
    outline,
    tagged: outline,
  });
  await tab.close();
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (outline)
    nameOutline(
      doc,
      [...html.matchAll(/<h[123][^>]*>([^<]*)<\/h[123]>/g)].map((m) => m[1])
    );
  doc.setTitle(title);
  doc.setAuthor('');
  doc.setSubject('');
  doc.setCreator('Namat PDF store pictures');
  doc.setProducer('Namat PDF store pictures');
  doc.setCreationDate(DATE);
  doc.setModificationDate(DATE);
  doc.catalog.set(PDFName.of('Lang'), PDFHexString.fromText(lang));
  // The file's mark of itself would otherwise differ at every run.
  const id = PDFHexString.of(createHash('md5').update(`${lang} ${title}`).digest('hex'));
  doc.context.trailerInfo.ID = doc.context.obj([id, id]);
  return doc;
}

/**
 * One answer as the box shows it in programs that do not draw it anew: set by the browser, as the rest of the page, and
 * put into the file as the box's appearance.
 */
async function answer(browser, doc, field, value, lang, width, height) {
  const tab = await browser.newPage();
  await tab.setContent(
    `<!doctype html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><meta charset="utf-8"><style>${CSS}
    @page{size:${width}px ${height}px;margin:0} div{height:${height}px;padding:6px 10px;font-size:19px;line-height:1.5;font-weight:500;overflow:hidden}
    </style><body><div>${value}</div></body></html>`
  );
  await tab.evaluate(() => document.fonts.ready);
  const bytes = await tab.pdf({ width: `${width}px`, height: `${height}px` });
  await tab.close();
  const [shown] = await doc.embedPdf(bytes);
  await shown.embed();
  field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText(value));
  for (const widget of field.acroField.getWidgets())
    widget.dict.set(PDFName.of('AP'), doc.context.obj({ N: shown.ref }));
}

/** The booking form, filled in as somebody has nearly finished it: one box is left to tick. */
async function bookingForm(browser, doc, lang) {
  const t = FORM[lang];
  const first = doc.getPage(0);
  const k = first.getWidth() / WIDTH;
  const rect = (x, top, width, height, borderWidth = 0) => ({
    x: (lang === 'ar' ? WIDTH - x - width : x) * k,
    y: first.getHeight() - (top + height) * k,
    width: width * k,
    height: height * k,
    // Only the boxes to tick are drawn by the file: a line round the others would appear in whichever program writes
    // one anew, and on no other.
    borderWidth,
  });
  const form = doc.getForm();
  const add = async (field, value, top, height) => {
    field.addToPage(first, rect(FIELD_AT, top, FIELD_WIDE, height));
    // As large as the labels: without a size of its own the letters would fill the box.
    field.acroField.setDefaultAppearance('/Helv 13 Tf 0 g');
    // An Arabic form says that its boxes are filled from the right; without it a number would stand on the left.
    if (lang === 'ar' && 'setAlignment' in field) field.setAlignment(TextAlignment.Right);
    await answer(browser, doc, field, value, lang, FIELD_WIDE, height);
  };
  for (const [i, [name, , value]] of t.rows.entries())
    await add(form.createTextField(name), value, rowTop(i), 42);
  const room = form.createDropdown('room');
  room.addOptions(t.rooms);
  await add(room, t.rooms[0], rowTop(5), 42);
  for (const [i, [name, , on]] of t.checks.entries()) {
    const box = checkBox(i);
    const field = form.createCheckBox(name);
    field.addToPage(first, rect(box.x, box.top, box.size, box.size, 1));
    if (on) field.check();
  }
  const notes = form.createTextField('notes');
  notes.enableMultiline();
  await add(notes, t.note, NOTES_TOP, 96);
}

export async function makeDocuments(browser) {
  const TITLES = {
    contract: { ar: CONTRACT.ar.title, en: CONTRACT.en.title },
    form: { ar: FORM.ar.title, en: FORM.en.title },
    report: { ar: REPORT.ar.title, en: REPORT.en.title },
  };
  const made = {};
  for (const lang of ['ar', 'en']) {
    const title = (name) => TITLES[name][lang];
    const save = async (name, doc) => {
      made[`${lang}/${NAMES[name][lang]}`] = Buffer.from(await doc.save({ updateFieldAppearances: false }));
    };
    await save('contract', await print(browser, contract(lang), title('contract'), lang));
    await save('report', await print(browser, report(lang), title('report'), lang, true));
    const form = await print(browser, formPage(lang), title('form'), lang);
    await bookingForm(browser, form, lang);
    await save('form', form);
  }
  return made;
}

if (process.argv[1] === import.meta.filename) {
  const browser = await chromium.launch();
  const made = await makeDocuments(browser);
  await browser.close();
  for (const [name, bytes] of Object.entries(made)) {
    mkdirSync(resolve(OUT, name, '..'), { recursive: true });
    writeFileSync(resolve(OUT, name), bytes);
    console.log(`${name}: ${Math.round(bytes.length / 1024)} KB`);
  }
}

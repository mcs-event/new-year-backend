// Хувийн тойм DB-д бэлэн HTML байдлаар хадгалагдсан (personalWrapped2026v4). Үгийн засвар,
// бүтэн нэрийн жагсаалт, төрсөн өдрийн тооллыг буцаахын өмнө энд хийнэ: DB-ийн эх хувь хэвээр.
// Дотоод <script>-ийг өөрчилж болохгүй: frontend түүнийг CSP hash-аар шалгадаг.

import { COVER_ART, COVER_STYLE } from './recap-cover';
import { THEME_STYLE } from './recap-theme';

/** Нэг хүний тоймоос уншсан мэдээлэл; ижил хүмүүсийг үүгээр олно */
export type RecapPerson = {
  id: string;
  name: string;
  company: string;
  position: string;
  /** YYYY-M-D */
  hiredOn: string;
  /** M-D */
  birthday: string;
  zodiac: string;
};

type Captures = { captures: string[] } | null;
export type RecapPersonRow = {
  _id: string;
  cover: Captures;
  hired: Captures;
  birthday: Captures;
  zodiac: Captures;
};

const find = (regex: string) => ({ $regexFind: { input: '$html', regex } });

/** Хүн бүрийн HTML-ийг бүтнээр нь татахгүй, хэрэгтэй хэсгийг MongoDB дээр ялгана */
export const recapPeoplePipeline = [
  {
    $project: {
      cover: find(
        'Сайн уу</p><div class="big"[^>]*>([^<]*)</div><p class="tail">([^<]*)<',
      ),
      hired: find('Та (\\d+) оны (\\d+)-р сарын (\\d+)-'),
      birthday: find('(\\d+)-р сарын (\\d+)-н[а-яөү]* тантай хамт төрсөн'),
      zodiac: find('Таны орд</p><div class="big"[^>]*>([^<]*)<'),
    },
  },
];

export function toRecapPerson(row: RecapPersonRow): RecapPerson {
  const [name = '', job = ''] = row.cover?.captures ?? [];
  const [company, ...position] = job.split(' · ');
  return {
    id: row._id,
    name,
    company,
    position: position.join(' · '),
    hiredOn: row.hired?.captures.join('-') ?? '',
    birthday: row.birthday?.captures.join('-') ?? '',
    zodiac: row.zodiac?.captures[0] ?? '',
  };
}

const DAY = 86_400_000;
const WEEKDAYS = [
  'Ням',
  'Даваа',
  'Мягмар',
  'Лхагва',
  'Пүрэв',
  'Баасан',
  'Бямба',
];

/** 1 нэг дэх, 2 хоёр дахь, 40 дөч дэх, 108 найм дахь: сүүлийн үгийн эгшгээр */
export function ordinalSuffix(value: number) {
  const digits = String(value).replace(/0+$/, '');
  const zeros = String(value).length - digits.length;
  const last = Number(digits.at(-1));
  const front = zeros === 0 ? [1, 4, 9] : zeros === 1 ? [4, 9] : [];
  return front.includes(last) ? 'дэх' : 'дахь';
}

/** Төрсөн өдрөөс хойш өнгөрсөн, дараагийнх хүртэл үлдсэн хоног. `today` нь YYYY-MM-DD */
export function birthdayCountdown(month: number, day: number, today: string) {
  const now = Date.parse(today);
  const year = Number(today.slice(0, 4));
  const inYear = (y: number) => Date.UTC(y, month - 1, day);
  const next = inYear(year) >= now ? inYear(year) : inYear(year + 1);
  const nextYear = new Date(next).getUTCFullYear();
  const previous = inYear(nextYear - 1);
  return {
    left: (next - now) / DAY,
    passed: (now - previous) / DAY,
    total: (next - previous) / DAY,
    year: nextYear,
    weekday: WEEKDAYS[new Date(next).getUTCDay()],
  };
}

/** Цагирагийн дээд цэгээс цагийн зүүний дагуух нум */
function arc(radius: number, share: number) {
  const angle = share * 2 * Math.PI;
  const x = (171 + radius * Math.sin(angle)).toFixed(1);
  const y = (171 - radius * Math.cos(angle)).toFixed(1);
  return `M171 ${171 - radius}A${radius} ${radius} 0 ${share > 0.5 ? 1 : 0} 1 ${x} ${y}`;
}

function birthdaySlide(slide: string, birthday: number[], today: string) {
  const [month, day] = birthday;
  const { left, passed, total, year, weekday } = birthdayCountdown(
    month,
    day,
    today,
  );
  const arcs =
    left === 0
      ? ''
      : `<path d="${arc(155, passed / total)}" fill="none" stroke="var(--bg)" stroke-width="30"/>` +
        `<path d="${arc(152, passed / total)}" fill="none" stroke="#f4b942" stroke-width="32" pathLength="${passed}" stroke-dasharray=".62 .38"/>`;
  return slide
    .replace(/pathLength="\d+"/, `pathLength="${total}"`)
    .replace(/<path[\s\S]*?<\/svg>/, `${arcs}</svg>`)
    .replace(
      /data-to="\d+" data-fmt="en">[\d,]+</,
      `data-to="${left}" data-fmt="en">${left}<`,
    )
    .replace(
      /\d+ онд [А-Яа-яӨөҮүЁё]+ гарагт тохионо\./,
      left === 0
        ? 'Өнөөдөр таны төрсөн өдөр. Төрсөн өдрийн мэнд хүргэе!'
        : `${year} онд ${weekday} гарагт тохионо.`,
    );
}

const grouped = (value: number) => value.toLocaleString('en-US');

/** Ажилласан хоног бүрт нэг цэг, өнөөдөр нь шар */
function dayDots(days: number) {
  const columns = Math.max(6, Math.ceil(Math.sqrt(days)));
  const cell = 342 / columns;
  const fullRows = Math.floor((days - 1) / columns);
  const inLastRow = (days - 1) % columns;
  const px = (value: number) => value.toFixed(3);
  const full = fullRows
    ? `<rect width="342" height="${px(fullRows * cell)}"/>`
    : '';
  const last = inLastRow
    ? `<rect y="${px(fullRows * cell)}" width="${px(inLastRow * cell)}" height="${px(cell)}"/>`
    : '';
  const radius = Math.min(14, Math.max(5, cell * 0.46)).toFixed(1);
  return (
    `<svg class="art" viewBox="0 0 342 ${((fullRows + 1) * cell).toFixed(1)}" aria-hidden="true"><defs><pattern id="dp" width="${cell.toFixed(4)}" height="${cell.toFixed(4)}" patternUnits="userSpaceOnUse"><circle cx="${px(cell / 2)}" cy="${px(cell / 2)}" r="${px(cell * 0.3)}" fill="#fff3d4" opacity=".82"/></pattern></defs>` +
    `<g fill="url(#dp)">${full}${last}</g><circle class="me" cx="${((inLastRow + 0.5) * cell).toFixed(1)}" cy="${((fullRows + 0.5) * cell).toFixed(1)}" r="${radius}"/></svg>`
  );
}

/** Нарыг бүтэн тойрсон бүрт нэг цагираг, дутуу тойрог нь улаан нум */
function orbitLines(tours: number) {
  const rings = Math.floor(tours);
  const gap = rings ? Math.min(28, 84 / rings) : 28;
  const width = Math.min(7, gap * 0.45);
  const share = tours - rings;
  const angle = share * 2 * Math.PI;
  const x = (171 + 156 * Math.sin(angle)).toFixed(1);
  const y = (171 - 156 * Math.cos(angle)).toFixed(1);
  const full = Array.from(
    { length: rings },
    (_, i) =>
      `<circle cx="171" cy="171" r="${(156 - gap * (rings - i)).toFixed(1)}" fill="none" stroke="#fff3d4" stroke-width="${width.toFixed(1)}"/>`,
  ).join('');
  return (
    `${full}<circle cx="171" cy="171" r="156" fill="none" stroke="#fff3d4" stroke-width="2" opacity=".25"/>` +
    `<path d="M171.0 15.0A156.0 156.0 0 ${share > 0.5 ? 1 : 0} 1 ${x} ${y}" fill="none" stroke="#d9694c" stroke-width="${(width + 2).toFixed(1)}" stroke-linecap="round"/>` +
    `<circle cx="${x}" cy="${y}" r="14" fill="#7fa6dc" stroke="#0b1536" stroke-width="4"/></svg>`
  );
}

/** Ажилласан хоногоос гардаг бүх тоо, зургийг `today`-гоор дахин бодно */
export function tenureSlide(slide: string, hiredOn: string, today: string) {
  const [year, month, day] = hiredOn.split('-').map(Number);
  const days = (Date.parse(today) - Date.UTC(year, month - 1, day)) / DAY;
  if (!(days > 0)) return slide;
  const setNumber = (html: string, value: number) =>
    html.replace(
      /data-to="\d+" data-fmt="en">[\d,]+</,
      `data-to="${value}" data-fmt="en">${grouped(value)}<`,
    );

  if (slide.includes(' data-days="'))
    return setNumber(slide, days)
      .replace(/ data-days="\d+"/, ` data-days="${days}"`)
      .replace(/<svg class="art"[\s\S]*?<\/svg>/, dayDots(days))
      .replace(
        /≈ [\d,]+ долоо хоног · [\d,]+ сар/,
        `≈ ${grouped(Math.floor(days / 7))} долоо хоног · ${Math.round(days / 30.4)} сар`,
      );

  if (slide.includes('Нарыг тойрон таныг тээж')) {
    // Дэлхий өдөрт 2.57 сая км явдаг; Сар руу очоод ирэхэд 768,800 км
    const millionKm = Math.round(days * 2.57);
    const tours = (days / 365.25).toFixed(2);
    const moonTrips = Math.round((millionKm * 1e6) / 768_800);
    return setNumber(slide, millionKm)
      .replace(/<b>[\d.]+<\/b>бүтэн/, `<b>${tours}</b>бүтэн`)
      .replace(/<b>[\d,]+<\/b>удаа Сар/, `<b>${grouped(moonTrips)}</b>удаа Сар`)
      .replace(
        /(<\/g>)(?:(?!<\/g>)[\s\S])*?<\/svg>/,
        (_, sun: string) => `${sun}${orbitLines(Number(tours))}`,
      );
  }

  return slide.replace(
    /[\d,]+ өдөр хамт ажилласан/,
    `${grouped(days)} өдөр хамт ажилласан`,
  );
}

/** Дарж дэлгэдэг нэрийн жагсаалт (<details>: script хэрэггүй) */
function nameList(label: string, group: RecapPerson[]) {
  const names = group
    .map(
      ({ name, company }) => `<li><b>${name}</b><span>${company}</span></li>`,
    )
    .join('');
  return `<li class="more"><details><summary>${label}</summary><ul>${names}</ul></details></li>`;
}

/** "болон өөр N хүн"-ийг дарж дэлгэдэг болгоно */
function expandable(slide: string, group: RecapPerson[]) {
  return slide.replace(
    /<li class="more">(болон өөр (\d+) хүн)<\/li>/,
    (original, label: string, count: string) => {
      const shown = [
        ...slide.matchAll(/<li><b>([^<]*)<\/b><span>([^<]*)<\/span>/g),
      ].map(([, name, company]) => `${name}|${company}`);
      const rest = group.filter(({ name, company }) => {
        const index = shown.indexOf(`${name}|${company}`);
        if (index >= 0) shown.splice(index, 1);
        return index < 0;
      });
      // Жагсаалт тоотойгоо таарахгүй бол буруу нэр харуулахгүй, хуучнаар нь үлдээнэ
      if (rest.length !== Number(count)) return original;
      return nameList(label, rest);
    },
  );
}

const STYLE = `<style>${THEME_STYLE}${COVER_STYLE}
.more details{width:100%}
.more summary{cursor:pointer;list-style:none;min-height:32px;display:flex;align-items:center;gap:8px;color:var(--ac)}
.more summary::-webkit-details-marker{display:none}
.more summary:after{content:"▾"}
.more [open] summary:after{content:"▴"}
.more ul{list-style:none;margin:4px 0 0;padding:0}
.more ul li{padding:6px 0}
.more ul b{font-size:18px}
.v .in:has(details[open]){top:60px;bottom:74px;padding-top:8px;padding-bottom:8px;overflow-y:auto;scrollbar-width:none}
.in:has(details[open])>*{flex-shrink:0}
.in:has(details[open])>.art{display:none}
</style>`;

/** Хөгжмийн тайлбар: хуучин → шинэ. Ижил төстэй төрлүүд (K-pop, indie pop) нэг тайлбартай */
const MUSIC: [string, string][] = [
  [
    'Та хүн бүртэй нэг долгион дээр гарч чаддаг, нийтэч, эерэг сэтгэлтэй хүн.',
    'Та дуу эхлэхэд л дагаж дуулдаг, хаана ч уур амьсгал оруулдаг хүн.',
  ],
  [
    'Та өөрийн үгтэй, өөртөө итгэлтэй, хэмнэлээр амьсгалдаг хүн.',
    'Та бит эхлэхэд л толгой дохиж эхэлдэг, өөрийн гэсэн стильтэй хүн.',
  ],
  [
    'Та сэтгэлийн гүнд хүрдэг, мэдрэмжтэй, дулаахан хүн.',
    'Та намуухан аялгуу, сэтгэлд хүрэх үгэнд дуртай, дулаахан хүн.',
  ],
  [
    'Та шинийг сонирхогч, хэмнэлд автаж эрч хүчээ цэнэглэдэг хүн.',
    'Та хэмнэл хурдсах тусам улам сэргэдэг, эрч хүчтэй хүн.',
  ],
  [
    'Та шулуун шударга, тууштай, хүчтэй сэтгэлтэй хүн.',
    'Та гитарын хүчтэй дуунаас эрч авдаг, шулуун шударга хүн.',
  ],
  [
    'Та тайван, төвлөрч чаддаг, нарийн ажигч хүн.',
    'Та үггүй аялгуунаас ч түүх сонсож чаддаг, тайван хүн.',
  ],
  [
    'Та гүнзгий сэтгэдэг, чөлөөтэй, өөрийн хэмнэлээр явдаг хүн.',
    'Та яарах дургүй, өөрийнхөө хэмнэлээр амьдардаг хүн.',
  ],
  [
    'Та энгийн, дулаан, байгальд ойр сэтгэлтэй хүн.',
    'Та гитар, урт зам, тайван оройд дуртай, энгийн хүн.',
  ],
  [
    'Та язгуур үндэстэйгээ холбоотой, үнэт зүйлээ дээдэлдэг хүн.',
    'Та ардын аялгуунд сэтгэл нь хөдөлдөг, өв соёлоо хайрладаг хүн.',
  ],
  [
    'Та хязгаарыг давах зоригтой, өөрийн байр сууриа хамгаалдаг хүн.',
    'Та чанга хөгжмөөр стрессээ тайлдаг, зоригтой хүн.',
  ],
  [
    'Та нэг төрөлд хаагддаггүй, хөгжмийг өргөн сонсдог хүн.',
    'Танд төрөл нь чухал биш, гоё сонсогдож байвал болоо.',
  ],
  [
    'Та мэдрэмж нь гүн, дотоод ертөнцөө хайрладаг хүн.',
    'Та дууны үг бүрийг сэтгэлээрээ мэдэрдэг хүн.',
  ],
  [
    'Та амар тайван, амьдралыг хөнгөхөн хүлээн авдаг хүн.',
    'Та юманд санаа зовоод байдаггүй, амьдралыг хөнгөн хардаг хүн.',
  ],
];

const SURROUNDINGS: [string, string][] = [
  ['Чимээгүй орчин', 'Чимээгүй, тайван газар'],
  ['Ойр хүмүүстэй', 'Ойр дотны хүмүүсийн дунд'],
  ['Олон хүнтэй', 'Олон хүний дунд'],
  ['Дасан зохицдог', 'Хаана ч хамаагүй'],
];

function reword(slide: string) {
  return slide
    .replace(
      'Энэ хугацаанд Дэлхий таныг хэчнээн км тээсэн бол?',
      'Таныг ажилд орсноос хойш Дэлхий нарыг тойрон хэдэн км аялсан бэ?',
    )
    .replace(
      'Нарыг тойрон таныг тээж',
      'Таныг ажилд орсноос хойш Дэлхий нарыг тойрон',
    )
    .replace('замыг туулсан.', 'зам туулжээ.')
    .replace('</b>бүтэн тойрог', '</b>удаа нарыг тойрсон')
    .replace(
      /--fs:\d+px"><b class="n" data-to="(\d+)"([^>]*>[^<]*<\/b><small)>-р гишүүн/,
      (_, value: string, between: string) =>
        `--fs:84px"><b class="n" data-to="${value}"${between} style="font-size:20px">${ordinalSuffix(Number(value))} гишүүн`,
    )
    .replace(
      /Та хамт олны (\d+)-р гишүүн/g,
      (_, value: string) =>
        `Та хамт олны ${value} ${ordinalSuffix(Number(value))} гишүүн`,
    )
    .replace('Мэргэжлийн нөхдүүд · ', 'Тантай ижил албан тушаалтай · ')
    .replace(/>(\d+) онд нэгдсэн · /, '>Тантай хамт $1 онд ажилд орсон · ')
    .replace(
      /\d+-р сарын \d+-н[а-яөү]* тантай хамт төрсөн хүн хамт олонд байдаг болов уу\?/,
      'Тантай ижил төрсөн өдөртэй хүн хамт олон дунд байдаг болов уу?',
    )
    .replace('тантай төрсөн өдөр ижил.', 'тантай ижил төрсөн өдөртэй.')
    .replace(
      'Хамт олонд тантай төрсөн өдөр ижил хүн алга.',
      'Хамт олон дунд тантай ижил төрсөн өдөртэй хүн алга.',
    )
    .replace('тантай төрсөн өдөр нэг.', 'тантай ижил төрсөн өдөртэй.')
    .replace('Тантай нэг өдөр төрсөн', 'Тантай ижил төрсөн өдөртэй')
    .replace(
      'Хоёр талыг холбож, бүгдийг зохицуулдаг самбарчин.',
      'Хоёр талыг эвлэрүүлж, бүгдийг зохицуулдаг хүн.',
    )
    .replace('Танай хоёрын төстэй байдал', 'Та хоёрын төстэй байдал')
    .replace('<dt>Эрч хүч</dt>', '<dt>Эрч хүчтэй цаг</dt>')
    .replace('<dd>18 цагаас</dd>', '<dd>18 цагаас хойш</dd>')
    .replace(
      'Та манай хамт олонд хэдэн өдөр болж байна вэ?',
      'Та манай хамт олны нэг болоод хэдэн өдөр өнгөрсөн бэ?',
    )
    .replaceAll('нэгдсэнээс хойш', 'ажилд орсноос хойш')
    .replaceAll('нэгдсэн', 'ажилд орсон');
}

/** "Та бол…" гэсэн завсрын слайдыг алгасаж, асуултын хөшигний ард шууд хариултыг нь тавина */
const mergeWhoSlides = (html: string) =>
  html.replace(
    /<section[^>]*>(<div class="q">(?:(?!<\/section>)[\s\S])*?<\/div>)<div class="in rev">(?:(?!<\/section>)[\s\S])*?Таны баримтуудыг нэгтгэвэл(?:(?!<\/section>)[\s\S])*<\/section>\s*<section class="([^"]*)"([^>]*)><div class="in">/,
    '<section class="$2 tease"$3>$1<div class="in rev">',
  );

const REMOVED_SLIDES = [
  'Таны төрсөн өдрийн тоо',
  'Таны азын өдөр',
  'Гэр бүлдээ та',
];

export function refreshRecap(
  html: string,
  id: string,
  people: RecapPerson[],
  today: string,
) {
  const me = people.find((person) => person.id === id);
  const others = people.filter((person) => person.id !== id);
  const birthday = me?.birthday.split('-').map(Number);

  return mergeWhoSlides(html)
    .replace('</head>', `${STYLE}</head>`)
    .replace(/<section[\s\S]*?<\/section>/g, (original) => {
      let slide = original;
      const lead = /<p class="lead">([^<]*)</.exec(slide)?.[1] ?? '';
      if (REMOVED_SLIDES.includes(lead)) return '';
      if (lead === 'Таны нутаг' && slide.includes('>Улаанбаатар</div>'))
        return '';
      if (me && lead.startsWith('Мэргэжлийн нөхдүүд'))
        slide = expandable(
          slide,
          others.filter((person) => person.position === me.position),
        );
      if (me && /^\d+ онд нэгдсэн/.test(lead))
        slide = expandable(
          slide,
          others.filter(
            (person) =>
              person.company === me.company &&
              person.hiredOn.slice(0, 4) === me.hiredOn.slice(0, 4),
          ),
        );
      if (me && lead === 'Тантай нэг өдөр нэгдсэн')
        slide = expandable(
          slide,
          others.filter((person) => person.hiredOn === me.hiredOn),
        );
      if (me && lead === 'Таны орд') {
        const same = others.filter((p) => p.zodiac === me.zodiac);
        slide = slide.replace(
          /Нэг ордтой \d+ хүн хамт олонд байна\.<\/p>/,
          same.length
            ? `Хамт олон дунд тантай ижил ордтой ${same.length} хүн байна.</p><ul class="rows">${nameList('Хэн хэн бэ?', same)}</ul>`
            : 'Хамт олон дунд тантай ижил ордтой хүн алга.</p>',
        );
      }
      if (me?.birthday && / төрсөн$/.test(lead))
        slide = expandable(
          slide,
          others.filter((person) => person.birthday === me.birthday),
        );
      if (me?.hiredOn) slide = tenureSlide(slide, me.hiredOn, today);
      if (birthday?.length === 2 && lead === 'Дараагийн төрсөн өдөр хүртэл')
        slide = birthdaySlide(slide, birthday, today);
      if (lead === 'Таны хамгийн их сонсдог хөгжмийн төрөл')
        for (const [before, after] of MUSIC)
          slide = slide.replaceAll(`<p>${before}</p>`, `<p>${after}</p>`);
      for (const [before, after] of SURROUNDINGS)
        slide = slide.replace(
          `<dt>Орчин</dt><dd>${before}</dd>`,
          `<dt>Дуртай орчин</dt><dd>${after}</dd>`,
        );
      if (lead === 'Сайн уу')
        slide = slide
          .replace('<div class="in">', `${COVER_ART}<div class="in">`)
          .replace('>Сайн уу<', '>Сайн уу,<')
          .replace(
            'Таны сонирхолтой баримтууд. Доош гүйлгээрэй ↓',
            'Таны тухай сонирхолтой баримтууд. Доош гүйлгээрэй ↓',
          );
      return reword(slide);
    });
}

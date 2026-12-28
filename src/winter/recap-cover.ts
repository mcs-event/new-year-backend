// Тоймын нүүр слайдын дэвсгэр: одтой тэнгэр, салют, гэрэлтэй цонхтой хот, цас.
// Зөвхөн SVG + CSS: frontend-ийн CSP гаднын зураг, нэмэлт script зөвшөөрдөггүй.
// Тэнгэр дээд, хот доод ирмэгт тогтоно. Аль аль нь 800 өргөн: утсанд голын ~380 нь харагдана.

const STARS = [
  [30, 60],
  [96, 190],
  [150, 40],
  [178, 270],
  [226, 34],
  [262, 120],
  [318, 22],
  [366, 60],
  [462, 28],
  [508, 150],
  [574, 128],
  [588, 226],
  [548, 262],
  [640, 40],
  [742, 60],
  [770, 210],
];
/** x, өргөн, өндөр */
const BUILDINGS = [
  [0, 58, 120],
  [62, 44, 168],
  [110, 62, 96],
  [176, 40, 186],
  [220, 48, 128],
  [272, 36, 206],
  [312, 58, 110],
  [374, 42, 172],
  [420, 54, 132],
  [478, 34, 216],
  [516, 50, 146],
  [570, 40, 190],
  [614, 60, 104],
  [678, 38, 200],
  [720, 80, 134],
];
/** Сайтын pixel хотын барилгуудын өнгө (RecapCitySlide.tsx) */
const ROOFS = [
  '#4b8493',
  '#6478a4',
  '#2f8a68',
  '#ad7967',
  '#8263a0',
  '#5473a5',
];
/** x, y, радиус, өнгө */
const FIREWORKS = [
  [548, 62, 38, '#c8323c'],
  [566, 318, 24, '#8fb4ff'],
  [404, 36, 18, '#e8b54a'],
  [690, 128, 44, '#8fb4ff'],
  [128, 110, 34, '#c8323c'],
] as const;
const SNOW = Array.from({ length: 20 }, (_, i) => 14 + i * 40);
const GROUND = 260;

const stars = STARS.map(
  ([x, y], i) =>
    `<circle class="tw" style="animation-delay:-${i * 0.4}s" cx="${x}" cy="${y}" r="${i % 3 ? 1.4 : 2.2}"/>`,
).join('');

const city = BUILDINGS.map(([x, width, height], i) => {
  const top = GROUND - height;
  const windows: string[] = [];
  for (let wy = top + 12; wy < GROUND - 14; wy += 18)
    for (let wx = x + 7; wx < x + width - 8; wx += 12)
      if ((wx * 7 + wy * 3 + i) % 5 < 2)
        windows.push(`<rect x="${wx}" y="${wy}" width="5" height="7"/>`);
  return `<rect x="${x}" y="${top}" width="${width}" height="${height}" fill="${ROOFS[i % ROOFS.length]}"/><rect x="${x - 2}" y="${top - 4}" width="${width + 4}" height="6" fill="#f4f7fb"/><g fill="#ffe6a7">${windows.join('')}</g>`;
}).join('');

const fireworks = FIREWORKS.map(([x, y, radius, color], i) => {
  const rays = Array.from({ length: 12 }, (_, ray) => {
    const angle = (ray * Math.PI) / 6;
    const at = (share: number) =>
      `${(x + Math.cos(angle) * radius * share).toFixed(1)} ${(y + Math.sin(angle) * radius * share).toFixed(1)}`;
    return `M${at(0.4)}L${at(1)}`;
  }).join('');
  return `<path class="fwk" style="animation-delay:-${i * 1.1}s" d="${rays}" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`;
}).join('');

const snow = SNOW.map(
  (x, i) =>
    `<circle class="sn" style="animation-delay:-${(i * 1.7) % 9}s;animation-duration:${8 + (i % 4)}s" cx="${x}" cy="-8" r="${1.5 + (i % 3) * 0.7}"/>`,
).join('');

const svg = (name: string, height: number, align: string, body: string) =>
  `<svg class="cv ${name}" viewBox="0 0 800 ${height}" preserveAspectRatio="xMid${align} slice" aria-hidden="true">${body}</svg>`;

export const COVER_ART =
  svg('cv-sky', 400, 'YMin', `<g fill="#fff3d4">${stars}</g>${fireworks}`) +
  svg(
    'cv-city',
    GROUND,
    'YMax',
    '<defs><linearGradient id="cvf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b1536" stop-opacity=".12"/><stop offset=".55" stop-color="#0b1536" stop-opacity=".72"/><stop offset="1" stop-color="#0b1536" stop-opacity=".95"/></linearGradient></defs>' +
      `${city}<rect width="800" height="${GROUND}" fill="url(#cvf)"/>`,
  ) +
  svg('cv-snow', 700, 'YMid', `<g fill="#fff" opacity=".7">${snow}</g>`);

export const COVER_STYLE = `
.cover{background:linear-gradient(#0d1a3d,#1a3270)}
.cv{position:absolute;left:0;width:100%}
.cv-sky{top:0;height:62%}
.cv-city{bottom:0;height:42%}
.cv-snow{top:0;height:100%}
@media(max-width:539px) and (min-height:611px){.v.cover .yr{font-size:min(46vw,calc((100dvh - 390px) / 1.7),200px)}}
.cover .yr{text-shadow:0 6px 0 rgba(0,0,0,.28),0 0 46px rgba(232,181,74,.45)}
.cover .lead{color:var(--ac)}
.cover .big,.cover .tail,.cover .note{text-shadow:0 2px 10px rgba(7,13,38,.8)}
.tw{animation:tw 3.6s ease-in-out infinite}
.fwk{transform-box:fill-box;transform-origin:center;animation:fwk 3.4s ease-out infinite}
.sn{animation:sn 9s linear infinite}
@keyframes tw{50%{opacity:.25}}
@keyframes fwk{0%{transform:scale(.2);opacity:0}30%{transform:scale(1);opacity:1}75%{opacity:1}100%{transform:scale(1.08);opacity:0}}
@keyframes sn{to{transform:translate(18px,720px)}}`;

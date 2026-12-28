// Тоймыг сайтын үндсэн theme-д (new-year.module.css) ойртуулна: шөнийн хөх, хүрэн мод,
// алтан чийдэн, асуултын өмнөх хөх хөшиг. Зөвхөн CSS тул тоймын HTML, script хөндөгдөхгүй.

const NIGHT = '#13224a';
const BLUE = '#1a3270';
const WALNUT = '#5c2f18';

const palette = (names: string[], background: string) =>
  `${names.map((name) => `.t-${name},.app[data-t=${name}]`).join(',')}{--bg:${background};--ink:#fff1d6;--ac:#e8b54a}`;

/** Нугалаас голын залгаасаас эхэлнэ: хоёр хөшиг толин тусгал шиг нийлж, залгаас нь мэдэгдэхгүй */
const folds = (direction: string) =>
  `repeating-linear-gradient(${direction},#0d1f4d 0 5px,#1c3b85 13px,#2a52a8 19px,#1c3b85 25px,#0d1f4d 35px 40px)`;

export const THEME_STYLE = `
${palette(['navy', 'violet', 'night'], NIGHT)}
${palette(['gold', 'teal', 'blue', 'cream'], BLUE)}
${palette(['coral'], WALNUT)}
.v:not(.cover){background:radial-gradient(90% 46% at 50% 0,rgba(255,241,214,.17),transparent 72%),linear-gradient(transparent 55%,rgba(5,10,26,.42)),var(--bg)}
[fill="#f4b942"],.shp path,.mm .mine,.art circle.me{fill:#e8b54a}
[stroke="#f4b942"]{stroke:#e8b54a}
[fill="#d9694c"]{fill:#c8323c}
[stroke="#d9694c"]{stroke:#c8323c}
.giant,.film i{color:#e8b54a}
.v:not(.cover) .lead:before{content:"";display:inline-block;width:9px;height:9px;margin-right:9px;border-radius:50%;background:var(--ac);box-shadow:0 0 9px var(--ac);vertical-align:.08em}
.v .num,.v .giant{text-shadow:0 0 26px rgba(232,181,74,.35)}
.clap,.obtn{background:linear-gradient(#f0c461,#e8b54a);color:#0d1a3d;box-shadow:inset 0 -3px 0 rgba(90,55,10,.35),0 0 18px rgba(232,181,74,.45)}
.wk .me{background:linear-gradient(#f0c461,#e8b54a);color:#0d1a3d}
.film li{background:#0d1a3d}
.dn,.ib{border-color:var(--ac);color:var(--ac);background:#0d1a3d}

/* Асуулт: хаалттай хөшиг, чийдэнтэй модон самбар; нээхэд хөшиг хоёр тийш татагдана */
.q{background:none;overflow:hidden}
.q:before,.q:after{content:"";position:absolute;z-index:-1;top:0;bottom:0;width:calc(50% + 1px);background:linear-gradient(rgba(5,10,26,.1),rgba(5,10,26,.5)),${folds('90deg')};transition:transform .9s cubic-bezier(.65,0,.3,1)}
.q:before{left:0;background:linear-gradient(rgba(5,10,26,.1),rgba(5,10,26,.5)),${folds('270deg')}}
.q:after{right:0}
.q>*{transition:opacity .25s}
.q .qm{text-shadow:0 5px 0 rgba(0,0,0,.3),0 0 40px rgba(232,181,74,.5)}
.v .q p{width:100%;padding:20px 18px;border:13px solid transparent;border-radius:24px;background:linear-gradient(#13224a,#0d1a3d) padding-box,linear-gradient(#c9773a,#a5582a) border-box;box-shadow:inset 0 0 0 2px #e8b54a,0 0 0 2px rgba(232,181,74,.6),0 0 30px rgba(232,181,74,.35),0 14px 34px rgba(3,8,22,.55);outline:5px dotted #ffe7a5;outline-offset:-9px}
/* Зай хүрэхгүй бол нэгж (сая км, дахь гишүүн) таслагдахгүй, доод мөрөнд бууна */
.v .num{white-space:normal}
.v .num small{display:inline-block;white-space:nowrap}
.q .obtn{margin-top:4px;flex:none}
.badge [fill="#0b5c53"],.badge [fill="#123f4d"],.badge [fill="var(--bg)"]{fill:#13224a}
@media(max-height:480px) and (max-width:539px){.v .q .qm{display:none}}
.js .tease.open .q{opacity:1;transform:none}
.tease.open .q>*{opacity:0}
.tease.open .q:before{transform:translateX(-102%)}
.tease.open .q:after{transform:translateX(102%)}
@media(prefers-reduced-motion:reduce){.q:before,.q:after,.q>*{transition:none}}`;

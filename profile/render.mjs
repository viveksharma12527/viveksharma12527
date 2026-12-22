// Draws every card (light and dark) into profile/cards/ and writes README.md.
// Edit profile/config.json, not this file.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as icons from 'simple-icons';

const here = new URL('./', import.meta.url);
const root = new URL('../', here);
const cfg = JSON.parse(await readFile(new URL('config.json', here), 'utf8'));
const LOOP = 12; // seconds

const THEMES = {
  light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', dim: '#7A5E5A', accent: '#E1141A',
    level: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    face: ['#F7D3CC', '#F4B3AA', '#F08A80', '#E94F4C', '#E1141A', '#B80F15', '#7C070C'] },
  dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', dim: '#A98F8B', accent: '#FF5A5E',
    level: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    face: ['#3F0B0F', '#5F0D12', '#861117', '#B2131A', '#E1141A', '#FF5A5E', '#FF9A96'] },
};

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const r1 = (n) => Math.round(n * 10) / 10;
const rng = (seed) => () => { // same squares on every run, so nothing changes without a reason
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const fmtDate = (d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

const require = createRequire(import.meta.url);
const fontFile = (w) => readFile(require.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`));
const FONT = { 400: await fontFile(400), 700: await fontFile(700) };

const HIDDEN = {
  pop: 'opacity:0;transform:scale(.2)',
  fade: 'opacity:0',
  drop: 'opacity:0;transform:translateY(-60px)',
  flip: 'opacity:0;transform:scaleX(0)',
  draw: 'transform:scaleY(0)',
  slide: 'opacity:0;transform:translateX(-14px)',
};
class Card {
  constructor(w, h, theme, title) {
    Object.assign(this, { w, h, t: THEMES[theme], title, body: [], defs: [], css: new Map(), chars: { 400: new Set(), 700: new Set() } });
  }
  add(...s) { this.body.push(...s); }
  // Class that builds an element at `start` % of the loop, holds it, then clears. With no animation it is simply visible.
  at(kind, start) {
    const s = Math.round(start * 2) / 2;
    const id = `${kind}${String(s).replace('.', '_')}`;
    if (!this.css.has(id)) {
      const from = s ? `0%,${s}%` : '0%';
      this.css.set(id, `@keyframes ${id}{${from}{${HIDDEN[kind]}}${s + 3}%,93%{opacity:1;transform:none}96%,100%{${kind === 'draw' ? 'opacity:0;' : ''}${HIDDEN[kind]}}}.${id}{animation-name:${id}}`);
    }
    return `a ${kind === 'draw' ? 'top ' : ''}${id}`;
  }
  text(x, y, s, { size = 18, bold = false, fill = this.t.text, anchor, cls } = {}) {
    for (const c of String(s)) this.chars[bold ? 700 : 400].add(c);
    return `<text x="${r1(x)}" y="${r1(y)}" font-size="${size}"${bold ? ' font-weight="700"' : ''} fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ''}${cls ? ` class="${cls}"` : ''}>${esc(s)}</text>`;
  }
  sq(x, y, s, fill, cls, r = s * 0.2) {
    return `<rect x="${r1(x)}" y="${r1(y)}" width="${s}" height="${s}" rx="${r1(r)}"${fill ? ` fill="${fill}"` : ''}${cls ? ` class="${cls}"` : ''}/>`;
  }
  // Many same-coloured squares as one path. Keeps the files small and the animation light.
  squares(cells, s, fill, cls) {
    const r = r1(s * 0.2), l = r1(s - 2 * r);
    const d = cells.map(([x, y]) => `M${r1(x + r)} ${r1(y)}h${l}q${r} 0 ${r} ${r}v${l}q0 ${r}-${r} ${r}h-${l}q-${r} 0-${r}-${r}v-${l}q0-${r} ${r}-${r}z`).join('');
    return `<path fill="${fill}"${cls ? ` class="${cls}"` : ''} d="${d}"/>`;
  }
  heading(label, cmd) {
    this.add(this.sq(40, 32, 14, this.t.accent), this.text(66, 46, label, { size: 21, bold: true }),
      this.text(66 + label.length * 12.6 + 18, 46, cmd, { size: 17, fill: this.t.dim }));
  }
  sample() { this.add(this.text(this.w - 40, 46, 'Sample data', { size: 17, fill: this.t.accent, anchor: 'end' })); }
  async svg() {
    let faces = '';
    for (const w of [400, 700]) {
      if (!this.chars[w].size) continue;
      const f = await subsetFont(FONT[w], [...this.chars[w]].join(''), { targetFormat: 'woff2' });
      faces += `@font-face{font-family:JBM;font-weight:${w};src:url(data:font/woff2;base64,${f.toString('base64')}) format("woff2")}`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.title)}"><title>${esc(this.title)}</title><style>${faces}`
      + `text{font-family:JBM,ui-monospace,Menlo,Consolas,monospace;font-variant-ligatures:none;white-space:pre}.a{animation:${LOOP}s ease-out infinite both;transform-box:fill-box;transform-origin:center}.top{transform-origin:top}${[...this.css.values()].join('')}`
      + `@media (prefers-reduced-motion:reduce){*{animation:none!important}}</style>`
      + (this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '')
      + `<rect x="1" y="1" width="${this.w - 2}" height="${this.h - 2}" rx="14" fill="${this.t.card}" stroke="${this.t.border}" stroke-width="2"/>${this.body.join('')}</svg>\n`;
  }
}

// ---------- icons ----------
const ALIAS = { Java: 'OpenJDK', Kafka: 'Apache Kafka' };
const byTitle = new Map(Object.values(icons).filter((i) => i?.title).map((i) => [i.title.toLowerCase(), i]));
const LINE = { // drawn here because simple-icons has no logo for them
  globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M3 12h18M12 3c3.2 2.6 3.2 15.4 0 18M12 3c-3.2 2.6-3.2 15.4 0 18',
  mail: 'M3 6h18v12H3zM3 7l9 6.5L21 7',
  linkedin: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M7.5 10.5V17M7.5 7v.2M11.5 17v-6.500M11.5 13.500c0-4 5-4 5 0V17',
  aws: 'M7 18a4 4 0 0 1-.5-8a5.500 5.500 0 0 1 10.600-1A4.500 4.500 0 0 1 17 18z',
  box: 'M4 4h16v16H4zM8 12h8',
};
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function icon(name, x, y, size, t, mono) {
  const tf = `translate(${r1(x)} ${r1(y)}) scale(${r1((size / 24) * 100) / 100})`;
  const si = byTitle.get((ALIAS[name] ?? name).toLowerCase());
  if (si) {
    const brand = `#${si.hex}`;
    return `<path transform="${tf}" fill="${!mono && contrast(brand, t.card) >= 1.9 ? brand : t.text}" d="${si.path}"/>`;
  }
  return `<path transform="${tf}" fill="none" stroke="${mono ? t.text : t.accent}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="${LINE[name.toLowerCase()] ?? LINE.box}"/>`;
}

// ---------- data ----------
function sampleData() {
  const rand = rng(7), end = new Date('2026-12-13T00:00:00Z'), weeks = [];
  for (let w = 52; w >= 0; w--) weeks.push(Array.from({ length: 7 }, (_, d) => {
    const date = new Date(end - (w * 7 - d) * 864e5).toISOString().slice(0, 10);
    const count = rand() < 0.45 ? 0 : Math.ceil(rand() ** 2 * 9);
    return { date, count, level: count ? Math.min(4, Math.ceil(count / 2.3)) : 0 };
  }));
  return { sample: true, stats: { commits: 320, prs: 24, issues: 9, stars: 12, repos: 15 },
    languages: { Python: { size: 52, color: '#3572A5' }, TypeScript: { size: 27, color: '#3178c6' }, Java: { size: 14, color: '#b07219' }, CSS: { size: 7, color: '#663399' } },
    total: weeks.flat().reduce((n, d) => n + d.count, 0), weeks };
}
const data = await readFile(new URL('data/github.json', here), 'utf8').then(JSON.parse, () => sampleData());

function streaks(days) {
  let longest = [], run = [];
  for (const d of days) { run = d.count ? [...run, d] : []; if (run.length > longest.length) longest = run; }
  let i = days.length - 1;
  if (i >= 0 && !days[i].count) i--; // today is not over yet
  const current = [];
  for (; i >= 0 && days[i].count; i--) current.unshift(days[i]);
  return { longest, current };
}
const { longest, current } = streaks(data.weeks.flat());

function languageShares() {
  const list = Object.entries(data.languages).filter(([n]) => !cfg.languages.exclude.includes(n)).sort((a, b) => b[1].size - a[1].size);
  const total = list.reduce((n, [, l]) => n + l.size, 0);
  if (!total) return [];
  const top = list.slice(0, 6).map(([name, l]) => ({ name, color: l.color ?? '#8b8b8b', exact: (l.size / total) * 100 }));
  const rest = list.slice(6).reduce((n, [, l]) => n + l.size, 0);
  if (rest) top.push({ name: 'Other', color: '#8b8b8b', exact: (rest / total) * 100 });
  top.forEach((l) => { l.pct = Math.floor(l.exact); });
  let left = 100 - top.reduce((n, l) => n + l.pct, 0);
  for (const l of [...top].sort((a, b) => (b.exact % 1) - (a.exact % 1))) if (left-- > 0) l.pct++;
  return top.filter((l) => l.pct);
}
const langs = languageShares();

// ---------- photo to 40x40 shades (-1 is background) ----------
async function facePixels() {
  const { crop, file } = cfg.photo, N = 40, K = 8, S = N * K;
  const px = await sharp(await readFile(new URL(file, here))).extract({ left: crop.left, top: crop.top, width: crop.size, height: crop.size })
    .resize(S, S).greyscale().clahe({ width: 107, height: 107, maxSlope: 2 }).raw().toBuffer();
  const bg = new Uint8Array(S * S), queue = [];
  const visit = (x, y) => { const i = y * S + x; if (x >= 0 && y >= 0 && x < S && y < S && !bg[i] && px[i] > 236) { bg[i] = 1; queue.push([x, y]); } };
  for (let i = 0; i < S; i++) { visit(i, 0); if (i < S * 0.7) { visit(0, i); visit(S - 1, i); } }
  while (queue.length) { const [x, y] = queue.pop(); visit(x + 1, y); visit(x - 1, y); visit(x, y + 1); visit(x, y - 1); }
  const cells = [];
  for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) {
    let sum = 0, n = 0;
    for (let y = cy * K; y < (cy + 1) * K; y++) for (let x = cx * K; x < (cx + 1) * K; x++) if (!bg[y * S + x]) { sum += px[y * S + x]; n++; }
    cells.push(n > (K * K) / 2 ? sum / n : -1);
  }
  const sorted = cells.filter((v) => v >= 0).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.03)], hi = sorted[Math.floor(sorted.length * 0.97)];
  return cells.map((v) => (v < 0 ? -1 : Math.max(0, Math.min(6, Math.floor(((v - lo) / (hi - lo)) * 7)))));
}
const face = await facePixels();

// 5x7 pixel letters, one string per row
const GLYPHS = Object.fromEntries(Object.entries({
  A: '01110 10001 10001 11111 10001 10001 10001', B: '11110 10001 10001 11110 10001 10001 11110', C: '01111 10000 10000 10000 10000 10000 01111',
  D: '11110 10001 10001 10001 10001 10001 11110', E: '11111 10000 10000 11110 10000 10000 11111', F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10011 10001 10001 01111', H: '10001 10001 10001 11111 10001 10001 10001', I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100', K: '10001 10010 10100 11000 10100 10010 10001', L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001', N: '10001 11001 10101 10011 10001 10001 10001', O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000', Q: '01110 10001 10001 10001 10101 10010 01101', R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110', T: '11111 00100 00100 00100 00100 00100 00100', U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100', W: '10001 10001 10001 10101 10101 11011 10001', X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100', Z: '11111 00001 00010 00100 01000 10000 11111', ' ': '00000 00000 00000 00000 00000 00000 00000',
}).map(([k, v]) => [k, v.split(' ')]));

// ---------- cards ----------
const cards = {
  header(theme) {
    const c = new Card(1280, 420, theme, `${cfg.fullName}. ${cfg.role}. ${cfg.location}.`), t = c.t, rand = rng(3);
    // photo
    const P = 9, S = 7.6, ox = 40, oy = 30, empty = [], groups = new Map();
    face.forEach((v, i) => {
      const x = i % 40, y = (i / 40) | 0, pos = [ox + x * P, oy + y * P];
      if (v < 0) return empty.push(pos);
      const shade = theme === 'dark' ? v : 6 - v;
      const start = Math.round(1 + ((x + y) / 78) * 17 + rand() * 5), key = `${start}|${shade}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(pos);
    });
    c.add(c.squares(empty, S, t.level[0]));
    for (const [key, cells] of groups) { const [start, shade] = key.split('|').map(Number); c.add(c.squares(cells, S, t.face[shade], c.at('fade', start))); }
    // name
    const letters = [...cfg.name.toUpperCase()].map((ch) => GLYPHS[ch] ?? GLYPHS[' ']);
    const textCols = letters.length * 6 - 1, cols = Math.max(33, textCols + 4), rows = 11;
    const pitch = Math.min(780 / cols, 23.6), s = r1(pitch * 0.84), nx = 460, ny = 34, padL = Math.floor((cols - textCols) / 2);
    const all = [], lit = [], ghosts = new Map();
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const pos = [nx + x * pitch, ny + y * pitch], lx = x - padL, g = letters[Math.floor(lx / 6)];
      all.push(pos);
      if (lx >= 0 && g && lx % 6 < 5 && g[y - 2]?.[lx % 6] === '1') lit.push([pos, x]);
      if (rand() < 0.42) { const k = `${1 + Math.floor(rand() * 3)}|${Math.floor(x / 3)}`; if (!ghosts.has(k)) ghosts.set(k, []); ghosts.get(k).push(pos); }
    }
    c.add(c.squares(all, s, t.level[0]));
    for (const [k, cells] of ghosts) { // the random contribution graph that clears as the name arrives
      const [lv, col] = k.split('|').map(Number), out = 10 + col, id = `g${out}`;
      if (!c.css.has(id)) c.css.set(id, `@keyframes ${id}{0%{opacity:0}2%,${out}%{opacity:1}${out + 3}%,100%{opacity:0}}.${id}{opacity:0;animation-name:${id}}`);
      c.add(c.squares(cells, s, t.level[lv], `a ${id}`));
    }
    for (const [[x, y], col] of lit) c.add(c.sq(x, y, s, t.level[theme === 'dark' ? 4 : 3], c.at('pop', 11 + (col / cols) * 13)));
    // light sweep across the letters
    c.defs.push(`<clipPath id="n">${lit.map(([[x, y]]) => c.sq(x, y, s)).join('')}</clipPath>`,
      `<linearGradient id="s"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
    c.css.set('sweep', '@keyframes sweep{0%,34%{transform:translateX(0)}48%,60%{transform:translateX(1000px)}60.1%{transform:translateX(0)}74%,100%{transform:translateX(1000px)}}.sweep{animation:sweep 12s linear infinite both}');
    c.add(`<g clip-path="url(#n)"><rect class="sweep" x="${nx - 170}" y="${ny}" width="160" height="${r1(rows * pitch)}" fill="url(#s)"/></g>`);
    c.add(c.text(nx, 346, cfg.role, { size: 23, bold: true, cls: c.at('fade', 22) }),
      `<g class="${c.at('fade', 25)}">${c.sq(nx, 370, 13, t.accent)}${c.text(nx + 24, 383, cfg.location, { size: 19, fill: t.dim })}</g>`);
    return c;
  },
  about(theme) {
    const n = cfg.about.length, H = 46, top = 104;
    const c = new Card(1280, top + (n - 1) * H + 46, theme, `About ${cfg.fullName}: ${cfg.about.map((a) => `${a.message} (${a.date})`).join('; ')}`), t = c.t;
    c.heading('about', 'git log --graph');
    cfg.about.forEach((a, i) => {
      const y = top + i * H, s = 2 + i * 4;
      if (i < n - 1) c.add(`<rect x="46" y="${y}" width="3" height="${H}" fill="${t.level[theme === 'dark' ? 2 : 3]}" class="${c.at('draw', s + 1)}"/>`);
      const hash = createHash('sha1').update(a.message).digest('hex').slice(0, 7), mx = i ? 176 : 347;
      c.add(`<rect x="39" y="${y - 8.5}" width="17" height="17" rx="4" fill="${i ? t.level[3] : t.card}" stroke="${t.level[3]}" stroke-width="3" class="${c.at('pop', s)}"/>`,
        `<g class="${c.at('slide', s + 0.5)}">${c.text(78, y + 6, hash, { size: 19, fill: t.dim })}${i ? '' : c.text(176, y + 6, '(HEAD -> main)', { size: 19, bold: true, fill: t.accent })}`
        + `${c.text(mx, y + 6, a.message, { size: 19 })}${c.text(1240, y + 6, a.date, { size: 17, fill: t.dim, anchor: 'end' })}</g>`);
    });
    return c;
  },
  stack(theme) {
    const n = cfg.stack.length, c = new Card(1280, 80 + Math.ceil(n / 8) * 138 + 22, theme, `Stack: ${cfg.stack.join(', ')}`), t = c.t;
    c.heading('stack', `ls ~/stack | wc -l  ${n}`);
    cfg.stack.forEach((name, i) => {
      const x = 40 + (i % 8) * 151.5, y = 80 + ((i / 8) | 0) * 138;
      c.add(`<g class="${c.at('flip', 2 + i * 1.5)}"><rect x="${x}" y="${y}" width="139.500" height="124" rx="12" fill="${t.level[0]}" stroke="${t.border}"/>`
        + `${icon(name, x + 48.75, y + 24, 42, t)}${c.text(x + 69.75, y + 99, name, { size: 16, anchor: 'middle' })}</g>`);
    });
    return c;
  },
  stats(theme) {
    const items = [['commits', 'commits'], ['PRs', 'prs'], ['issues', 'issues'], ['stars', 'stars'], ['repos', 'repos']].map(([l, k]) => [l, data.stats[k]]);
    const c = new Card(630, 400, theme, `GitHub stats${data.sample ? ' (sample data)' : ''}: ${items.map(([l, v]) => `${v} ${l}`).join(', ')}`), t = c.t;
    c.heading('stats', 'git shortlog -s');
    if (data.sample) c.sample();
    const max = Math.max(1, ...items.map(([, v]) => v)), base = 340;
    items.forEach(([label, v], i) => {
      const x = 46 + i * 112, blocks = v ? 1 + Math.round((9 * Math.log(v)) / Math.max(Math.log(max), 1)) : 0;
      if (!blocks) c.add(`<rect x="${x}" y="${base - 17}" width="90" height="17" rx="4" fill="${t.level[0]}"/>`);
      for (let b = 0; b < blocks; b++) c.add(`<rect x="${x}" y="${base - 17 - b * 21}" width="90" height="17" rx="4" fill="${t.level[Math.min(4, 1 + Math.floor((b / 10) * 4))]}" class="${c.at('drop', 2 + i * 2 + b * 1.5)}"/>`);
      c.add(c.text(x + 45, base - 17 - Math.max(0, blocks - 1) * 21 - 12, v.toLocaleString('en-US'), { size: 23, bold: true, anchor: 'middle', cls: c.at('fade', 4 + i * 2 + blocks * 1.5) }),
        c.text(x + 45, base + 28, label, { size: 17, fill: t.dim, anchor: 'middle' }));
    });
    return c;
  },
  languages(theme) {
    const c = new Card(630, 400, theme, `Languages${data.sample ? ' (sample data)' : ''}: ${langs.map((l) => `${l.name} ${l.pct}%`).join(', ')}`), t = c.t;
    c.heading('languages', '1 square = 1%');
    if (data.sample) c.sample();
    const colors = langs.flatMap((l) => Array(l.pct).fill(l.color));
    for (let i = 0; i < 100; i++) c.add(c.sq(40 + (i % 10) * 27, 80 + ((i / 10) | 0) * 27, 23, t.level[0]));
    colors.forEach((col, i) => c.add(c.sq(40 + (i % 10) * 27, 80 + ((i / 10) | 0) * 27, 23, col, c.at('pop', 2 + i * 0.24))));
    langs.forEach((l, i) => {
      const y = 100 + i * 35, s = 3 + colors.indexOf(l.color) * 0.24;
      c.add(`<g class="${c.at('fade', s)}">${c.sq(342, y - 14, 16, l.color)}${c.text(368, y, l.name, { size: 18 })}${c.text(590, y, `${l.pct}%`, { size: 18, bold: true, anchor: 'end' })}</g>`);
    });
    c.add(c.text(40, 376, cfg.languages.note, { size: 15, fill: t.dim }));
    return c;
  },
  streak(theme) {
    const range = (d) => (d.length ? (d.length === 1 ? fmtDate(d[0].date) : `${fmtDate(d[0].date)} to ${fmtDate(d.at(-1).date)}`) : 'none right now');
    const c = new Card(1280, 310, theme, `${data.sample ? 'Sample data. ' : ''}${plural(data.total, 'contribution')} in the last year. Current streak ${plural(current.length, 'day')}. Longest streak ${plural(longest.length, 'day')}${longest.length ? `, ${range(longest)}` : ''}.`), t = c.t;
    c.heading('streak', 'git log --since="1 year ago"');
    if (data.sample) c.sample();
    const P = 17, S = 14, ox = 40, oy = 118, groups = new Map(), where = new Map();
    const monthOf = (w) => data.weeks[w]?.[0].date.slice(0, 7);
    data.weeks.forEach((week, w) => {
      if (w < data.weeks.length - 2 && monthOf(w) !== monthOf(w - 1) && monthOf(w) === monthOf(w + 2)) {
        c.add(c.text(ox + w * P, 104, MONTHS[Number(week[0].date.slice(5, 7)) - 1], { size: 15, fill: t.dim }));
      }
      week.forEach((d) => {
        const pos = [ox + w * P, oy + new Date(`${d.date}T00:00:00Z`).getUTCDay() * P], key = `${Math.round(2 + (w / 53) * 20)}|${d.level}`;
        where.set(d.date, pos);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(pos);
      });
    });
    c.add(c.squares([...where.values()], S, t.level[0]));
    for (const [key, cells] of groups) { const [s, lv] = key.split('|').map(Number); if (lv) c.add(c.squares(cells, S, t.level[lv], c.at('fade', s))); }
    longest.forEach((d, i) => {
      const [x, y] = where.get(d.date);
      c.add(`<rect x="${x - 1}" y="${y - 1}" width="${S + 2}" height="${S + 2}" rx="3.500" fill="${t.accent}" stroke="${t.text}" stroke-width="2" class="${c.at('pop', 27 + (i / Math.max(longest.length, 8)) * 14)}"/>`);
    });
    c.add(c.text(ox, 272, 'less', { size: 15, fill: t.dim }), ...t.level.map((f, i) => c.sq(ox + 46 + i * P, 260, S, f)), c.text(ox + 140, 272, 'more', { size: 15, fill: t.dim }),
      `<rect x="${ox + 214}" y="259" width="15" height="15" rx="3.500" fill="${t.accent}" stroke="${t.text}" stroke-width="2"/>`, c.text(ox + 238, 272, 'longest streak', { size: 15, fill: t.dim }));
    [[data.total.toLocaleString('en-US'), 'contributions', 'in the last year'], [plural(current.length, 'day'), 'current streak', range(current)], [plural(longest.length, 'day'), 'longest streak', range(longest)]].forEach(([num, label, sub], i) => {
      const y = 104 + i * 68;
      c.add(`<g class="${c.at('fade', 22 + i * 3)}">${c.text(980, y, num, { size: 25, bold: true, fill: i === 2 ? t.accent : t.text })}${c.text(980 + num.length * 15 + 14, y, label, { size: 16 })}${c.text(980, y + 25, sub, { size: 15, fill: t.dim })}</g>`);
    });
    return c;
  },
  projects(theme) {
    const c = new Card(1280, 78, theme, 'Projects');
    c.heading('projects', 'click a card to open it');
    return c;
  },
  footer(theme) {
    const c = new Card(1280, 176, theme, 'git push origin main. Everything up-to-date.'), t = c.t, n = 60, P = 20;
    c.add(c.text(40, 52, '$', { size: 20, fill: t.accent, bold: true }), c.text(64, 52, 'git push origin main', { size: 20, cls: c.at('fade', 1) }));
    const all = Array.from({ length: n }, (_, i) => [40 + i * P, 80]);
    c.add(c.squares(all, 17, t.level[0]));
    all.forEach(([x, y], i) => c.add(c.sq(x, y, 17, t.level[1 + Math.floor((i / n) * 4)], c.at('pop', 5 + (i / n) * 26))));
    c.add(c.text(40, 140, 'Everything up-to-date', { size: 20, bold: true, cls: c.at('fade', 34) }));
    return c;
  },
};
const LANG_COLOR = { Python: '#3572A5', TypeScript: '#3178c6', Java: '#b07219', JavaScript: '#f1e05a' };
function projectCard(p, i) {
  return (theme) => {
    const c = new Card(630, 236, theme, `${p.name}: ${p.description} ${p.language}. ${p.tags.join(', ')}.`), t = c.t, d = i * 3;
    const lines = [''];
    for (const w of p.description.split(' ')) (lines.at(-1) + w).length > 50 ? lines.push(w) : (lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + w);
    c.add(c.sq(32, 32, 14, t.accent, c.at('pop', 1 + d)), c.text(58, 46, p.name, { size: 22, bold: true, cls: c.at('slide', 2 + d) }),
      c.text(598, 46, p.action, { size: 16, fill: t.accent, anchor: 'end', cls: c.at('fade', 4 + d) }));
    lines.forEach((l, k) => c.add(c.text(32, 86 + k * 28, l, { size: 18, fill: t.dim, cls: c.at('fade', 4 + d + k * 2) })));
    c.add(`<g class="${c.at('fade', 11 + d)}"><circle cx="40" cy="198" r="7" fill="${LANG_COLOR[p.language] ?? t.accent}"/>${c.text(56, 204, p.language, { size: 17 })}</g>`);
    let x = 598;
    [...p.tags].reverse().forEach((tag, k) => {
      const w = tag.length * 9.6 + 22; x -= w;
      c.add(`<g class="${c.at('pop', 13 + d + (p.tags.length - k) * 1.5)}"><rect x="${r1(x)}" y="182" width="${r1(w)}" height="32" rx="7" fill="${t.level[0]}" stroke="${t.border}"/>${c.text(x + w / 2, 203.500, tag, { size: 16, anchor: 'middle' })}</g>`);
      x -= 8;
    });
    return c;
  };
}
function linkCard(l, i) {
  return (theme) => {
    const c = new Card(300, 84, theme, l.label), w = 34 + 16 + l.label.length * 13.2, x = (300 - w) / 2;
    c.add(`<g class="${c.at('pop', 2 + i * 3)}">${icon(l.icon, x, 25, 34, c.t, true)}</g>`, c.text(x + 50, 50, l.label, { size: 22, bold: true, cls: c.at('slide', 4 + i * 3) }));
    return c;
  };
}
cfg.projects.forEach((p, i) => { cards[`project-${i + 1}`] = projectCard(p, i); });
cfg.links.forEach((l, i) => { cards[`link-${i + 1}`] = linkCard(l, i); });

// ---------- write files ----------
const out = new URL('cards/', here), alt = {};
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
for (const [name, draw] of Object.entries(cards)) for (const theme of ['light', 'dark']) {
  const c = draw(theme);
  alt[name] = c.title;
  await writeFile(new URL(`${name}-${theme}.svg`, out), await c.svg());
}
const pic = (name, width, url) => {
  const p = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt[name])}"></picture>`;
  return url ? `<a href="${esc(url)}">${p}</a>` : p;
};
const row = (...items) => `<p align="center">\n${items.join('\n')}\n</p>`;
const proj = cfg.projects.map((p, i) => pic(`project-${i + 1}`, '49%', p.url)), pairs = [];
for (let i = 0; i < proj.length; i += 2) pairs.push(row(...proj.slice(i, i + 2)));
const readme = [
  '<!-- Made by profile/render.mjs. Edit profile/config.json instead of this file. -->',
  row(pic('header', '100%')), row(pic('about', '100%')), row(pic('stack', '100%')),
  row(pic('stats', '49%'), pic('languages', '49%')), row(pic('streak', '100%')),
  row(pic('projects', '100%')), ...pairs,
  row(...cfg.links.map((l, i) => pic(`link-${i + 1}`, '23%', l.url))), row(pic('footer', '100%')),
].join('\n\n') + '\n';
await writeFile(new URL('README.md', root), readme);

// Local preview, ignored by git: both themes at GitHub's README width
const side = (theme) => `<section class="${theme}"><h2>${theme}</h2><div>${readme.replace(/<picture>.*?<img src="profile\/cards\/([\w-]+)-light\.svg"/g, `<picture><img src="cards/$1-${theme}.svg"`)}</div></section>`;
await writeFile(new URL('preview.html', here), `<!doctype html><meta charset="utf-8"><title>Profile preview</title><style>body{margin:0;font:14px system-ui}section{padding:24px}section div{width:830px;margin:auto}.light{background:#fff;color:#222}.dark{background:#0d1117;color:#eee}p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}</style>${side('dark')}${side('light')}`);
console.log(`Wrote ${Object.keys(cards).length * 2} cards${data.sample ? ' (sample data)' : ''}, README.md and profile/preview.html`);

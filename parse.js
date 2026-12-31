import { ROSTER, ALIAS } from './data.js';

// 이름 맞추기: 띄어쓰기·가운뎃점이 달라도 같은 캐릭터로 본다.
// "루크 헤르센", "루크헤르센", "루크·헤르센" → 루크·헤르센
const DOTS = /[ㆍ・•‧∙･]/g;
export const keyOf = (s) => s.replace(DOTS, '·').replace(/[\s·]/g, '').toLowerCase();

const TABLE = new Map();
for (const n of ROSTER) TABLE.set(keyOf(n), n);
for (const [a, n] of Object.entries(ALIAS)) TABLE.set(keyOf(a), n);

export function canon(name) {
  const clean = name.replace(DOTS, '·').trim().replace(/\s+/g, ' ');
  return TABLE.get(keyOf(clean)) || clean;
}

// 띄어 쓰는 이름(여우의 별자리, 루크 헤르센, 방랑자 전도)은 한 덩어리로 묶어 둔다.
const GLUE = '\u0001';
const PHRASES = [...new Set([
  ...ROSTER.filter((n) => /\s/.test(n)),
  ...ROSTER.filter((n) => n.includes('·')).map((n) => n.replace(/·/g, ' ')),
  ...Object.keys(ALIAS).filter((a) => /\s/.test(a)),
])]
  .sort((a, b) => b.length - a.length)
  .map((p) => new RegExp(p.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'g'));

// "에이메스 데니아 치사/수수" → { slots: [[에이메스],[데니아],[치사,수수]], count: 3 }
// 자리가 세 개가 아니면 slots 는 null.
export function parseLine(text) {
  let t = ' ' + text.replace(DOTS, '·') + ' ';
  for (const re of PHRASES) t = t.replace(re, (m) => m.replace(/\s+/g, GLUE));
  t = t
    .replace(/\s+(혹은|또는|or)\s+/g, '/')
    .replace(/\s*\(\s*/g, '/')
    .replace(/\)/g, ' ')
    .replace(/\s*[\/|,\-]\s*/g, '/');
  const toks = t.trim().split(/\s+/).filter(Boolean);
  const slots = toks.map((tok) => [...new Set(
    tok.split('/').map((s) => s.split(GLUE).join(' ').trim()).filter(Boolean).map(canon),
  )]);
  const ok = toks.length === 3 && slots.every((s) => s.length);
  return { slots: ok ? slots : null, all: slots, count: toks.length };
}

export const lineOf = (slots) => slots.map((s) => s.join('/')).join(' ');

// 이름마다 맞춰 볼 글자열(정식 이름 + 줄임말)
const KEYS = new Map(ROSTER.map((n) => [n, [keyOf(n)]]));
for (const [a, n] of Object.entries(ALIAS)) KEYS.get(n)?.push(keyOf(a));

// 치다 만 글자에 맞는 캐릭터. 앞글자가 맞는 것이 먼저.
export function matchNames(partial) {
  const k = keyOf(partial);
  if (!k) return [];
  const starts = [];
  const has = [];
  for (const n of ROSTER) {
    const keys = KEYS.get(n);
    if (keys.some((x) => x.startsWith(k))) starts.push(n);
    else if (keys.some((x) => x.includes(k))) has.push(n);
  }
  return [...starts, ...has];
}

// 지금 치고 있는 마지막 토막
export const lastWord = (text) => text.match(/[^\s\/]*$/)[0];

// 치다 만 글자가 이미 다 친 이름(또는 줄임말)인가
export const isWhole = (word) => TABLE.has(keyOf(word));

// 글 끝에 캐릭터 이름을 넣는다. 그 이름을 치다 만 글자가 있으면 그것을 바꿔 넣는다.
export function insertName(text, name) {
  if (text === '' || /[\s\/]$/.test(text)) return text + name + ' ';
  const keys = KEYS.get(name) || [keyOf(name)];
  for (let len = Math.min(text.length, 16); len >= 1; len--) {
    const start = text.length - len;
    if (start > 0 && !/[\s\/]/.test(text[start - 1])) continue;
    const tail = text.slice(start);
    if (tail.includes('/')) continue;
    const k = keyOf(tail);
    if (k && keys.some((x) => x.startsWith(k))) return text.slice(0, start) + name + ' ';
  }
  const word = lastWord(text);
  const k = keyOf(word);
  if (k && keys.some((x) => x.includes(k))) return text.slice(0, text.length - word.length) + name + ' ';
  return text + ' ' + name + ' ';
}

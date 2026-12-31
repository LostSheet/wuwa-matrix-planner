import { solve, poolOf } from './solver.js';
import { ICON, BOARD, UNRELEASED, RENAMED, STANDARD, FOUR_STAR, MALE, TWICE, PHASE, PAST_BONUS, DEFAULT_TEAMS, SOURCES, FRAGMENT, SURVEY_DATE } from './data.js';
import { parseLine, matchNames, insertName, lastWord, isWhole } from './parse.js';
import { bundleSteps, rescoreSteps } from './bundles.js';
import { altRows } from './alts.js';

const KEY = 'wuwa-matrix-v3';
const SLOT_NAMES = ['메인', '서브', '서폿'];
const SLOT_ROLE = ['main', 'sub', 'sup'];
const GROUPS = [['main', '메인 딜러'], ['sub', '서브 딜러'], ['sup', '서포터']];
const ROVER = '방랑자';
const ROVER_IN_DIALOG = '방랑자·전도';   // 창에서는 방랑자를 이 자리에 한 번만 보여 준다
const BUNDLE_SHOW = 10;     // 없는 캐릭터 묶음은 위·아래(안 뽑음 포함) 각각 처음에 이만큼만 보여 준다
// 루시엘을 넣기 전의 기본 2회. 그 뒤에 TWICE 에 더한 이름은 저장값이 있는 사람에게도 한 번 켠다.
const TWICE_BEFORE = ['설지', '복링', '파수인', '벨리나', '모니에', '수수', '릴리', '루실라'];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n);
const dec = (v) => (v === undefined || v === null ? '–' : Number(v).toFixed(1));

// 판 밖에서는 방랑자를 속성 없이 '방랑자'로만 보여 준다
const show = (name) => (poolOf(name) === ROVER ? ROVER : name);
const poolKey = (t) => t.map(poolOf).sort().join('|');
const keyOf = (team) => poolKey(team.t);

const DEF = new Map(DEFAULT_TEAMS.map(([a, b, c, w, src]) => [poolKey([a, b, c]), { t: [a, b, c], w, src: src || {} }]));
const BOARD_NAMES = [...BOARD.main, ...BOARD.sub, ...BOARD.sup];
const BOARD_POOLS = new Set(BOARD_NAMES.map(poolOf));
const ORDER = new Map();   // 출시순 자리(같은 캐릭터는 처음 나온 자리)
BOARD_NAMES.forEach((n, i) => { const p = poolOf(n); if (!ORDER.has(p)) ORDER.set(p, i); });
const byOrder = (a, b) => (ORDER.get(a) ?? 9999) - (ORDER.get(b) ?? 9999) || a.localeCompare(b, 'ko');
// 안 뽑음으로 고를 수 없는 캐릭터와 창에서 얼굴에 얹는 글자(한정 5성만 고를 수 있다)
const NO_SKIP = new Map([...STANDARD.map((n) => [n, '상시']), ...FOUR_STAR.map((n) => [n, '4성']), [ROVER, '기본']]);
const NO_SKIP_TITLE = { 상시: '상시 5성', '4성': '4성', 기본: '기본 캐릭터' };
const skippable = (p) => !NO_SKIP.has(p);
// "남캐 추가"가 안 뽑음에 넣는 캐릭터: 판에 있고 고를 수 있는(한정 5성) 남자 캐릭터
const MALE_SKIP = [...new Set(MALE.map(poolOf))].filter((p) => BOARD_POOLS.has(p) && skippable(p));
// 판 위 "4성", "상시" 스위치가 한 번에 켜고 끄는 무리(방랑자는 어느 쪽에도 들지 않는다)
const GROUP_POOLS = {
  four: [...new Set(FOUR_STAR.map(poolOf))].filter((p) => BOARD_POOLS.has(p)),
  std: [...new Set(STANDARD.map(poolOf))].filter((p) => BOARD_POOLS.has(p)),
};
const GROUP_LABEL = { four: '4성', std: '상시' };
// 판·피로도 창 얼굴의 왼쪽 위 표시: 4성 · 상시 · 기본(방랑자). 한정 5성은 붙이지 않는다.
const gradeMark = (p) => (NO_SKIP.has(p) ? `<i class="xg">${NO_SKIP.get(p)}</i>` : '');
const ROLES = new Map();   // 보여 주는 이름 → 역할군들
for (const [role] of GROUPS) for (const n of BOARD[role]) {
  const s = show(n);
  if (!ROLES.has(s)) ROLES.set(s, new Set());
  ROLES.get(s).add(role);
}

/* ---------- 상태 ---------- */
// teams:      조합 { t: [메인, 서브, 서폿], w: 점수, user?: 직접 넣었거나 점수를 바꾼 조합, off?: 안 씀 }
//             user 가 없는 조합은 data.js 의 기본 조합을 그대로 따른다(점수가 바뀌면 같이 바뀐다).
//             안 씀(off)인 조합은 목록에 남지만 계산에서 빠진다. 기본 조합은 지우지 않고 안 씀으로만 둔다.
// seen:       한 번 넣은 기본 조합(예전에 지운 기본 조합은 안 씀으로 되살린다)
// missing:    없는 캐릭터. skip: 안 뽑음(늘 없는 것으로 친다). twice: 2회 쓸 수 있는 캐릭터.
// planned:    뽑을 예정(없는 캐릭터지만 뽑았다고 치고 계산한다). missing · skip 과 겹치지 않는다.
// hidden:     숨긴 묶음 줄(줄의 캐릭터 묶음 키)
// introduced: 꺼진 채로 한 번 넣은 미출시 캐릭터
// twiceSeen:  한 번 켠 기본 2회 캐릭터(사용자가 끈 2회가 다시 켜지지 않게)
// phase:      2회 목록을 맞춰 둔 매트릭스 단계(data.js 의 PHASE). 다르면 이번 단계로 한 번 맞춘다.
// (캐릭터는 pool 이름으로 적는다. 방랑자는 속성이 달라도 '방랑자' 하나.)
const fresh = () => ({
  teams: DEFAULT_TEAMS.map(([a, b, c, w]) => ({ t: [a, b, c], w })),
  seen: [...DEF.keys()],
  missing: UNRELEASED.map(poolOf),
  skip: [],
  planned: [],
  hidden: [],
  twice: [...TWICE],
  twiceSeen: [...TWICE],
  phase: PHASE.id,
  introduced: [...UNRELEASED],
});

// 기본 점수가 바뀌기 전의 값. 옛 저장값(v2)에서 이 값이면 손대지 않은 기본 조합으로 본다.
// (v2 때 반올림을 달리해 1점 낮았던 6줄, 실전 측정 반영으로 84 → 73 이 된 루시 · 레베카 · 모니에)
const PAST_SCORES = new Map([
  [['여우의 별자리', '쇄명', '수수'], [92]], [['여우의 별자리', '쇄명', '벨리나'], [82]], [['양양·현령', '레베카', '치사'], [78]],
  [['여우의 별자리', '방랑자·전도', '수수'], [78]], [['청초', '데니아', '파수인'], [76]], [['여우의 별자리', '방랑자·전도', '치사'], [74]],
  [['루시', '레베카', '모니에'], [84]],
].map(([t, w]) => [poolKey(t), w]));

function fromV2(s) {
  const st = {
    teams: [],
    missing: Array.isArray(s.missing) ? [...s.missing] : [],
    skip: [],
    twice: Array.isArray(s.twice) ? [...s.twice] : [...TWICE],
    introduced: [],
  };
  for (const x of s.teams || []) {
    if (!x || !Array.isArray(x.t) || x.t.length !== 3) continue;
    const k = keyOf(x);
    const d = DEF.get(k);
    const w = Number(x.w) || 0;
    const same = d && (w === d.w || (PAST_SCORES.get(k) || []).includes(w));
    st.teams.push(same ? { t: [...d.t], w: d.w } : { t: [...x.t], w, user: true });
  }
  // v2 때 이미 있던 기본 조합(미출시 캐릭터가 없는 것)은 본 것으로 친다. 지운 것은 다시 넣지 않는다.
  st.seen = [...DEF].filter(([, d]) => !d.t.some((n) => UNRELEASED.includes(n))).map(([k]) => k);
  return st;
}

// 더 이전 판(v1: 티어 바 + 대체 후보 방식). 직접 넣었던 조합만 살린다.
function fromV1(s) {
  const st = fresh();
  if (Array.isArray(s.excluded)) st.missing.push(...s.excluded);
  for (const [p, n] of Object.entries(s.uses || {})) {
    const has = st.twice.includes(p);
    if (n >= 2 && !has) st.twice.push(p);
    if (n < 2 && has) st.twice = st.twice.filter((x) => x !== p);
  }
  const rows = Array.isArray(s.rows) ? s.rows : Array.isArray(s.teams) ? [{ w: 100 }, ...s.teams.map((slots) => ({ slots }))] : [];
  const known = new Set(st.teams.map(keyOf));
  let w = 0;
  for (const row of rows) {
    if (row && 'w' in row) { w = Number(row.w) || 0; continue; }
    for (const t of expand((row && row.slots) || [])) {
      const k = poolKey(t);
      if (!known.has(k)) { known.add(k); st.teams.push({ t, w, user: true }); }
    }
  }
  return st;
}

// 자리마다 후보가 여럿인 조합을 한 명씩으로 펼친다
function expand(slots) {
  const out = [];
  for (const a of slots[0] || []) for (const b of slots[1] || []) for (const c of slots[2] || []) {
    if (new Set([a, b, c].map(poolOf)).size === 3) out.push([a, b, c]);
  }
  return out;
}

// 저장값을 지금의 data.js 에 맞춘다
function sync(raw) {
  const st = { teams: [], seen: [], missing: [], skip: [], planned: [], hidden: [], twice: [...TWICE], introduced: [], ...raw };
  // 이름이 바뀐 캐릭터는 새 이름으로
  const rn = (n) => RENAMED[n] || n;
  for (const x of st.teams) if (x && Array.isArray(x.t)) x.t = x.t.map(rn);
  for (const f of ['missing', 'skip', 'planned', 'twice', 'introduced']) if (Array.isArray(st[f])) st[f] = st[f].map(rn);
  if (Array.isArray(st.hidden)) st.hidden = st.hidden.map((k) => k.split('|').map(rn).sort().join('|'));
  if (Array.isArray(st.seen)) st.seen = st.seen.map((k) => k.split('|').map(rn).sort().join('|'));
  // 손대지 않은 기본 조합은 data.js 값을 따르고, data.js 에서 빠진 기본 조합은 지운다
  st.teams = st.teams.filter((x) => x && Array.isArray(x.t) && x.t.length === 3 && (x.user || DEF.has(keyOf(x))));
  for (const x of st.teams) {
    if (x.user) continue;
    const d = DEF.get(keyOf(x));
    x.t = [...d.t];
    x.w = d.w;
  }
  // 새로 생긴 기본 조합은 한 번 넣는다
  const have = new Set(st.teams.map(keyOf));
  const seen = new Set(st.seen);
  for (const [k, d] of DEF) {
    // 본 적이 있는데 없으면 예전에 지운 것: 안 씀으로 되살려 다시 쓸 수 있게 한다
    if (!have.has(k)) st.teams.push(seen.has(k) ? { t: [...d.t], w: d.w, off: true } : { t: [...d.t], w: d.w });
    seen.add(k);
  }
  st.seen = [...seen];
  // 미출시 캐릭터는 처음 한 번 꺼진 채로 들어간다
  const intro = new Set(st.introduced);
  for (const n of UNRELEASED) {
    if (intro.has(n)) continue;
    st.missing.push(poolOf(n));
    intro.add(n);
  }
  st.introduced = [...intro];
  // 기본 2회에 새로 넣은 캐릭터는 한 번 켠다
  const tseen = new Set(Array.isArray(st.twiceSeen) ? st.twiceSeen : TWICE_BEFORE);
  for (const n of TWICE) {
    if (tseen.has(n)) continue;
    if (!st.twice.includes(n)) st.twice.push(n);
    tseen.add(n);
  }
  st.twiceSeen = [...tseen];
  // 매트릭스 단계가 바뀌었으면 지난 단계의 +1 을 거두고 이번 단계의 +1 을 켠다
  if (st.phase !== PHASE.id) {
    st.twice = [...st.twice.filter((n) => !PAST_BONUS.includes(n) || TWICE.includes(n)), ...PHASE.bonus];
    st.phase = PHASE.id;
  }
  delete st.plan;
  delete st.rover;
  return st;
}

function load() {
  let st = null;
  try {
    const v3 = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v3 && Array.isArray(v3.teams)) st = v3;
    if (!st) {
      const v2 = JSON.parse(localStorage.getItem('wuwa-matrix-v2') || 'null');
      if (v2 && Array.isArray(v2.teams)) st = fromV2(v2);
    }
    if (!st) {
      const v1 = JSON.parse(localStorage.getItem('wuwa-matrix-v1') || 'null');
      if (v1) st = fromV1(v1);
    }
  } catch { st = null; /* 저장된 값이 깨졌으면 기본값 */ }
  return sync(st || fresh());
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 저장 못 해도 계산은 됨 */ }
}

let state = load();
const history = [];
let editKey = null;      // 고치는 중인 조합
let resetArmed = false;
let tried = false;
let ownedNames = new Set();

function normalize() {
  state.teams.forEach((x, i) => { x.w = Math.max(0, Math.min(999, Math.round(Number(x.w) || 0))); x.i = i; });
  state.teams.sort((a, b) => b.w - a.w || a.i - b.i);
  state.teams.forEach((x) => { delete x.i; });
  const ks = new Set();
  state.teams = state.teams.filter((x) => { const k = keyOf(x); if (ks.has(k)) return false; ks.add(k); return true; });
  const known = new Set([...BOARD_POOLS, ...state.teams.flatMap((x) => x.t.map(poolOf))]);
  // 안 뽑음은 한정 5성만. 그 밖의 캐릭터는 안 뽑음에서 빼고 없는 캐릭터로 남긴다.
  const skipAll = [...new Set(state.skip)].filter((p) => known.has(p));
  state.skip = skipAll.filter(skippable);
  const sk = new Set(state.skip);
  // 뽑을 예정은 안 뽑음과 겹치지 않고, 없는 캐릭터 목록에서는 빠진다
  state.planned = [...new Set(Array.isArray(state.planned) ? state.planned : [])].filter((p) => known.has(p) && !sk.has(p));
  const pl = new Set(state.planned);
  state.missing = [...new Set([...state.missing, ...skipAll.filter((p) => !skippable(p))])].filter((p) => known.has(p) && !sk.has(p) && !pl.has(p));
  state.hidden = [...new Set(Array.isArray(state.hidden) ? state.hidden : [])];
  state.twice = [...new Set(state.twice)];
}
normalize();

// 캐릭터 하나의 상태: 'skip' 안 뽑음 · 'miss' 없음 · 'plan' 뽑을 예정 · 'own' 보유
const stateOf = (p) => (state.skip.includes(p) ? 'skip' : state.planned.includes(p) ? 'plan' : state.missing.includes(p) ? 'miss' : 'own');
function setState(p, st) {
  state.missing = state.missing.filter((x) => x !== p);
  state.planned = state.planned.filter((x) => x !== p);
  if (st === 'miss') state.missing.push(p);
  if (st === 'plan') state.planned.push(p);
}
// 판에서 누르면 한 칸씩: 없음 → 뽑을 예정 → 보유 → (다시) 없음. 우클릭은 반대로.
const LEVELS = ['miss', 'plan', 'own'];
const stepState = (p, dir) => LEVELS[(LEVELS.indexOf(stateOf(p)) + dir + LEVELS.length) % LEVELS.length];
const STATE_LABEL = { own: '보유', plan: '뽑을 예정', miss: '없음', skip: '안 뽑음' };

const face = (name) => {
  const id = ICON[name];
  return id
    ? `<img class="fc" src="img/${id}.webp" alt="" draggable="false" />`
    : `<span class="fc none">${esc([...name][0] || '?')}</span>`;
};
const who = (name, extra = '') => `<span class="who">${face(show(name))}${esc(show(name))}${extra}</span>`;
const nameOfPool = (p) => (p === ROVER ? ROVER : p);

/* ---------- 계산 ---------- */

function compute() {
  const teams = state.teams;
  // 안 씀인 조합은 자리를 비워 넘긴다(편성에 들지 않고, 번호는 조합 목록과 같게 남는다)
  const slots = teams.map((x) => (x.off ? [[], [], []] : x.t.map((n) => [n])));
  const live = teams.filter((x) => !x.off);
  const weights = teams.map((x) => x.w);
  const twice = new Set(state.twice);
  const usesOf = (p) => (twice.has(p) ? 2 : 1);
  const skip = new Set(state.skip);
  const planned = new Set(state.planned);
  // off: 계산에서 없는 것으로 치는 캐릭터(뽑을 예정은 가진 것으로 친다). offNow: 실제로 없는 캐릭터.
  const off = new Set([...state.missing, ...state.skip]);
  const offNow = new Set([...off, ...planned]);
  const res = solve(slots, usesOf, off, weights);
  const resNow = planned.size ? solve(slots, usesOf, offNow, weights) : res;
  // 뽑으면 오르는 점수는 묶음으로 따로 계산한다(bundles.js, 안 뽑음 포함 묶음도 거기서)
  const inTeams = new Set(live.flatMap((x) => x.t.map(poolOf)));

  // 팀 없는 딜러, 남는 횟수
  const mainSet = new Set(live.map((x) => poolOf(x.t[0])));
  const idle = [...mainSet].filter((p) => !off.has(p) && !(res.used[p] > 0)).sort(byOrder);
  const pools = [...inTeams].sort(byOrder);
  const spare = pools
    .filter((p) => !off.has(p) && !(mainSet.has(p) && !(res.used[p] > 0)) && usesOf(p) - (res.used[p] || 0) > 0)
    .map((p) => ({ pool: p, left: usesOf(p) - (res.used[p] || 0) }));

  return { res, resNow, idle, spare, off, offNow, planned, skip, twice, usesOf };
}

/* ---------- 화면 틀 ---------- */

const $ = (id) => document.getElementById(id);

// 마우스 그림(왼쪽 또는 오른쪽 단추를 칠한다)
const mouse = (side) => `<svg class="ms" viewBox="0 0 12 17" aria-hidden="true">
  <path d="${side === 'l' ? 'M6 1 A5 5 0 0 0 1 6 V7.2 H6 Z' : 'M6 1 A5 5 0 0 1 11 6 V7.2 H6 Z'}" fill="currentColor" />
  <rect x="1" y="1" width="10" height="15" rx="5" fill="none" stroke="currentColor" stroke-width="1.1" />
  <path d="M1 7.2 H11 M6 1 V7.2" fill="none" stroke="currentColor" stroke-width="1.1" />
</svg>`;
// 되살리기 그림(돌아가는 화살표)
const RELOAD = `<svg class="rl" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 8 A5.2 5.2 0 1 1 11.6 4.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /><path d="M12.3 1.4 L12 4.6 L8.8 4.3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>`;

const dialog = (id, title, hint, buttons, bodyId, cls = '') => `
  <dialog id="${id}" class="dlg ${cls}" aria-labelledby="${id}Title">
    <div class="dlghead">
      <h2 id="${id}Title">${title}${hint ? ` <small>${hint}</small>` : ''}</h2>
      <div class="dlgbtns">${buttons}<button class="btn dark" type="button" data-close>닫기</button></div>
    </div>
    <div class="dlgbody" id="${bodyId}"></div>
  </dialog>`;

$('app').innerHTML = `
  <header class="top">
    <h1>매트릭스 조합 계산기</h1>
    <div class="opts">
      <button class="btn" id="undo" type="button">되돌리기</button>
      <button class="btn" id="reset" type="button">초기화</button>
      <button class="btn qbtn" id="helpBtn" type="button" title="점수 기준" aria-label="점수 기준">?</button>
    </div>
  </header>

  <div class="cols">
    <section class="mine">
      <div class="bar">
        <h2>내 캐릭터</h2>
        <div class="sws">
          <button class="sw" id="allSwitch" type="button" role="switch" aria-checked="true"><span class="swlabel">전체</span><span class="track"><span class="knob"></span></span></button>
          ${Object.keys(GROUP_POOLS).map((g) => `<button class="sw" id="${g}Switch" data-group="${g}" type="button" role="switch" aria-checked="true"><span class="swlabel">${GROUP_LABEL[g]}</span><span class="track"><span class="knob"></span></span></button>`).join('')}
        </div>
      </div>
      <div class="legend">
        <span class="chain"><i class="sv miss"></i>없음<em>→</em><i class="sv plan"></i>뽑을 예정<em>→</em><i class="sv own"></i>보유</span>
        <span class="how">얼굴을 ${mouse('l')} 누르면 → 한 칸, ${mouse('r')} 우클릭하면 ← 한 칸</span>
      </div>
      <div class="setrows">
        <button class="btn" id="fatBtn" type="button">피로도</button>
        <span class="setline" id="fatLine"></span>
        <button class="btn" id="skipBtn" type="button">안 뽑음</button>
        <span class="setline" id="skipLine"></span>
      </div>
      <div id="board"></div>
    </section>

    <section class="out">
      <div class="sum" id="sum"></div>
      <div id="planBox"></div>
      <div id="result"></div>
      <div id="cands"></div>
    </section>
  </div>

  <details class="listbox" id="listBox">
    <summary>조합 목록 <span id="listCount"></span><small>점수 높은 순 · 점수 = 1위 조합 대비 %</small></summary>
    <form class="composer" id="composer" autocomplete="off">
      <div class="bar"><h2 id="compTitle">조합 추가</h2><span class="keys">메인 서브 서폿 점수 · Tab 이름 완성 · / 대체</span></div>
      <div class="inrow">
        <input class="line" id="line" placeholder="예: 에이메스 데니아 치사/수수 75" spellcheck="false" />
        <button class="btn dark" id="submit">추가</button>
        <button class="btn" id="cancel" type="button" hidden>취소</button>
      </div>
      <div class="sug" id="sug"></div>
      <div class="preview" id="preview"></div>
    </form>
    <table class="list">
      <thead><tr><th>메인</th><th>서브</th><th>서폿</th><th class="r">점수</th><th></th></tr></thead>
      <tbody id="list"></tbody>
    </table>
  </details>

  ${dialog('fat', '피로도', '누르면 2회 · 다시 누르면 1회', '<button class="btn" id="fatDefault" type="button">기본값으로</button>', 'fatBody')}
  ${dialog('skipDlg', '안 뽑음', '누르면 안 뽑음 · 다시 누르면 풀기', `<button class="btn" id="skipMale" type="button" title="${MALE_SKIP.map(esc).join(' · ')}">남캐 추가</button>`, 'skipBody')}
  ${dialog('help', '점수 기준', '', '', 'helpBody', 'wide')}`;

const input = $('line');

/* ---------- 그리기 ---------- */

// 판의 "목록에 없음" 칸: 조합에 직접 적었지만 판에 없는 이름
const unknownNames = () => [...new Set(state.teams.flatMap((x) => x.t))].filter((n) => !BOARD_POOLS.has(poolOf(n)));
// 전체 스위치가 켜고 끄는 캐릭터: 미출시와 안 뽑음은 뺀다
const UNREL_POOLS = new Set(UNRELEASED.map(poolOf));
const switchPools = () => [...BOARD_POOLS, ...unknownNames().map(poolOf)].filter((p) => !state.skip.includes(p) && !UNREL_POOLS.has(p));

function boardHtml(c) {
  const tile = (name) => {
    const p = poolOf(name);
    const sk = c.skip.has(p);
    const pl = c.planned.has(p);
    const off = c.off.has(p);
    const st = sk ? 'skip' : pl ? 'plan' : off ? 'miss' : 'own';
    const attr = sk ? 'data-skipopen="1"' : `data-own="${esc(p)}" aria-pressed="${st === 'own'}"`;
    return `<button type="button" class="tile${off ? ' off' : ''}${sk ? ' skip' : ''}${pl ? ' plan' : ''}" ${attr} data-fid="b:${esc(name)}" title="${esc(name)} · ${STATE_LABEL[st]}">
      <span class="face">${face(name)}${gradeMark(p)}${c.twice.has(p) ? '<i class="x2">×2</i>' : ''}${sk ? '<i class="xk" aria-hidden="true">✕</i>' : ''}</span>
      <span class="tname">${esc(name)}</span>
    </button>`;
  };
  const unknown = unknownNames();
  return GROUPS.map(([role, label]) => `<h3>${label}</h3><div class="tiles">${BOARD[role].map(tile).join('')}</div>`).join('')
    + (unknown.length ? `<h3>목록에 없음</h3><div class="tiles">${unknown.map(tile).join('')}</div>` : '');
}

// 피로도·안 뽑음 창의 얼굴 판. 판과 같은 자리, 방랑자는 한 번만.
// 피로도 창은 2회가 거의 서포터라 서포터부터 보여 준다.
function pickHtml(kind, c) {
  const groups = kind === 'tw' ? [...GROUPS].reverse() : GROUPS;
  const on = (p) => (kind === 'tw' ? c.twice.has(p) : c.skip.has(p));
  const tile = (name) => {
    const p = poolOf(name);
    const label = show(name);
    const fixed = kind === 'sk' ? NO_SKIP.get(p) : null;
    if (fixed) {
      // 한정 5성이 아니면 안 뽑음으로 고를 수 없다: 얼굴을 흐리게 하고 이유를 얹는다
      return `<button type="button" class="tile fixed" disabled aria-disabled="true" title="${esc(label)} · ${NO_SKIP_TITLE[fixed]}">
      <span class="face">${face(label)}<i class="fx">${fixed}</i></span>
      <span class="tname">${esc(label)}</span>
    </button>`;
    }
    const yes = on(p);
    const mark = yes ? (kind === 'tw' ? '<i class="x2">×2</i>' : '<i class="xk" aria-hidden="true">✕</i>') : '';
    return `<button type="button" class="tile${yes ? ' on' : ''}" data-${kind}="${esc(p)}" data-fid="${kind}:${esc(name)}" aria-pressed="${yes}" title="${esc(label)}">
      <span class="face">${face(label)}${kind === 'tw' ? gradeMark(p) : ''}${mark}</span>
      <span class="tname">${esc(label)}</span>
    </button>`;
  };
  const keep = (n) => poolOf(n) !== ROVER || n === ROVER_IN_DIALOG;
  const unknown = unknownNames();
  return groups.map(([role, label]) => `<h3>${label}</h3><div class="tiles dtiles ${kind}">${BOARD[role].filter(keep).map(tile).join('')}</div>`).join('')
    + (unknown.length ? `<h3>목록에 없음</h3><div class="tiles dtiles ${kind}">${unknown.map(tile).join('')}</div>` : '');
}

// 편성 줄을 누르면 바로 아래에 같은 메인 딜러의 조합이 펼쳐진다(한 번에 한 줄).
// openAlt: { p: 메인 딜러(pool), k: 누른 조합 }. 점수를 고치거나 끄면 편성이 다른 조합으로 바뀔 수 있어
// 딜러를 기준으로 따라가고, 그 딜러에게 팀이 없어지면 "팀 없음" 줄로 남겨 바로 되돌릴 수 있게 한다.
let openAlt = null;
let lastC = null;
const CHEV = '<svg class="chev" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 L6 8 L9.5 4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>';

function formedHtml(c) {
  const formed = state.teams.map((x, i) => ({ x, i })).filter((r) => c.res.picks[r.i]);
  let openRow = null;
  let stray = false;
  if (openAlt && (c.off.has(openAlt.p) || !state.teams.some((x) => poolOf(x.t[0]) === openAlt.p))) openAlt = null;
  if (openAlt) {
    openRow = formed.find((r) => keyOf(r.x) === openAlt.k) || formed.find((r) => poolOf(r.x.t[0]) === openAlt.p) || null;
    if (openRow) openAlt.k = keyOf(openRow.x); else stray = true;
  }
  if (!formed.length && !stray) return '<p class="nil">완성된 조합 없음</p>';
  const member = (n) => {
    const pl = c.planned.has(poolOf(n));
    return `<span class="m${pl ? ' pl' : ''}"${pl ? ' title="뽑을 예정"' : ''}>${face(show(n))}<span>${esc(show(n))}</span></span>`;
  };
  const line = ({ x, i }) => {
    const on = openRow && openRow.i === i;
    return `<li class="${on ? 'open' : ''}">
        <button type="button" class="fr" data-alt="${esc(keyOf(x))}" data-fid="fr:${esc(keyOf(x))}" aria-expanded="${!!on}">${x.t.map(member).join('')}<b>${x.w}</b>${CHEV}</button>
        ${on ? altsHtml(c, openAlt.p, i) : ''}
      </li>`;
  };
  return `<ol class="formed">${formed.map(line).join('')}${stray ? `<li class="open stray">
        <button type="button" class="fr" data-alt="" data-fid="fr:" aria-expanded="true">${member(nameOfPool(openAlt.p))}<span class="noteam">팀 없음</span>${CHEV}</button>
        ${altsHtml(c, openAlt.p, -1)}
      </li>` : ''}</ol>`;
}

function altsHtml(c, p, open) {
  const rows = altRows({ teams: state.teams, res: c.res, usesOf: c.usesOf, lacking: c.off, skip: c.skip, main: p, open });
  const names = (list) => list.map((q) => esc(show(nameOfPool(q)))).join(' · ');
  const status = (r) => {
    if (r.st === 'off') return '안 씀';
    if (r.st === 'cur') return '편성 중';
    if (r.st === 'ok') return '쓸 수 있음';
    if (r.st === 'busy') return `사용 중 ${r.busy.map((b) => `<em>${names([b.p])} → ${names(b.by)}</em>`).join(', ')}`;
    return [r.lack.length ? `없음 <em>${names(r.lack)}</em>` : '', r.skip.length ? `안 뽑음 <em>${names(r.skip)}</em>` : ''].filter(Boolean).join(', ');
  };
  return `<div class="alts">
      <h5>${esc(show(nameOfPool(p)))} 조합<i>${rows.length}</i></h5>
      <table><tbody>${rows.map((r) => {
        const x = state.teams[r.i];
        const k = keyOf(x);
        const d = DEF.get(k);
        const edited = d && x.user;
        return `<tr class="a-${r.st}">
          <td class="who2"><span class="duo">${x.t.slice(1).map((n) => `<span class="c">${face(show(n))}<span>${esc(show(n))}</span></span>`).join('')}</span></td>
          <td class="sc"><input class="w" type="number" min="0" max="999" value="${x.w}" data-w="${esc(k)}" data-fid="aw:${esc(k)}" aria-label="${esc(x.t.map(show).join(' · '))} 점수" /></td>
          <td class="st"><span>${status(r)}</span>${edited ? `<span class="edited">수정 · 기본 ${d.w}<button type="button" data-act="base" data-k="${esc(k)}" title="기본 점수로" aria-label="기본 점수로">↺</button></span>` : ''}</td>
          <td class="act"><button type="button" data-act="use" data-k="${esc(k)}" data-fid="au:${esc(k)}">${x.off ? '다시 쓰기' : '안 씀'}</button></td>
        </tr>`;
      }).join('')}</tbody></table>
    </div>`;
}

function renderAll() {
  const c = compute();
  const { res, resNow, idle, spare } = c;
  ownedNames = new Set(BOARD_NAMES.filter((n) => !c.off.has(poolOf(n))).map(show));
  const hasPlan = c.planned.size > 0;

  // 요약(뽑을 예정이 있으면 예정 포함 값)
  $('sum').innerHTML = `
    <div class="headline"><b>${res.count}</b><span>팀</span><b class="pts">${res.score}</b><span>점</span>${hasPlan ? '<u>예정 포함</u>' : ''}</div>
    ${res.approx || resNow.approx ? '<p class="note">조합이 많아 근삿값</p>' : ''}`;

  // 뽑을 예정 상자
  const plannedNames = [...c.planned].sort(byOrder).map(nameOfPool);
  const dC = res.count - resNow.count;
  const dS = res.score - resNow.score;
  $('planBox').innerHTML = hasPlan ? `<div class="planbox">
      <div class="prow">
        <span class="plbl">뽑을 예정</span>
        <span class="pchips">${plannedNames.map((n) => `<span class="pc">${face(show(n))}<span>${esc(show(n))}</span><button type="button" data-unplan="${esc(poolOf(n))}" title="${esc(show(n))} 빼기" aria-label="${esc(show(n))} 빼기">×</button></span>`).join('')}</span>
      </div>
      <div class="prow">
        <span class="pcmp">지금 <b>${resNow.count}</b>팀 <b>${resNow.score}</b>점<em>→</em>예정 포함 <b>${res.count}</b>팀 <b>${res.score}</b>점</span>
        <span class="pdelta ${dS > 0 ? 'pos' : 'zero'}">${dS || dC ? `${dC ? `${signed(dC)}팀 ` : ''}${signed(dS)}점` : '변화 없음'}</span>
        <span class="pbtns"><button class="btn" id="planClear" type="button">비우기</button><button class="btn" id="planOwn" type="button">보유로 옮기기</button></span>
      </div>
    </div>` : '';

  // 편성
  lastC = c;
  $('result').innerHTML = `
    <h3>편성</h3>
    ${formedHtml(c)}
    <dl class="rest">
      <div><dt>팀 없는 딜러</dt><dd>${idle.length ? idle.map((p) => who(nameOfPool(p))).join('') : '<span class="nil">없음</span>'}</dd></div>
      <div><dt>남는 횟수</dt><dd>${spare.length ? spare.map((d) => who(nameOfPool(d.pool), ` <i>${d.left}</i>`)).join('') : '<span class="nil">없음</span>'}</dd></div>
    </dl>`;

  // 없는 캐릭터 묶음: 편성을 먼저 그리고 바로 뒤에 채운다
  scheduleBundles(c);

  // 내 캐릭터 판
  $('board').innerHTML = boardHtml(c);
  const allOn = switchPools().every((p) => !c.offNow.has(p));
  $('allSwitch').setAttribute('aria-checked', allOn ? 'true' : 'false');
  $('allSwitch').title = allOn ? '전체 끄기' : '전체 켜기 (미출시 · 안 뽑음 빼고)';
  for (const g of Object.keys(GROUP_POOLS)) {
    const on = GROUP_POOLS[g].every((p) => !c.offNow.has(p));
    $(`${g}Switch`).setAttribute('aria-checked', on ? 'true' : 'false');
    $(`${g}Switch`).title = `${GROUP_LABEL[g]} ${on ? '끄기' : '켜기'}`;
  }

  // 피로도·안 뽑음 줄과 창
  const twiceNames = [...c.twice].sort(byOrder).map(nameOfPool);
  $('fatLine').innerHTML = `<b>2회</b>${twiceNames.length ? twiceNames.map((n) => `<span>${esc(n)}</span>`).join('') : '<span class="nil">없음</span>'}`;
  const skipNames = [...c.skip].sort(byOrder).map(nameOfPool);
  $('skipLine').innerHTML = skipNames.length ? skipNames.map((n) => `<span>${esc(n)}</span>`).join('') : '<span class="nil">없음</span>';
  $('fatBody').innerHTML = pickHtml('tw', c);
  $('skipBody').innerHTML = pickHtml('sk', c);
  $('skipMale').disabled = MALE_SKIP.every((p) => c.skip.has(p));

  // 조합 목록
  $('listCount').textContent = state.teams.length;
  let band = null;
  $('list').innerHTML = state.teams.map((x, i) => {
    const b = Math.min(100, Math.floor(x.w / 10) * 10);
    const head = b !== band ? `<tr class="band"><th colspan="5">${b >= 100 ? '100 이상' : `${b}점대`}</th></tr>` : '';
    band = b;
    const k = keyOf(x);
    const done = !!res.picks[i];
    return `${head}<tr class="${done ? 'done' : 'miss'}${x.off ? ' unused' : ''}${editKey === k ? ' editing' : ''}">
      ${x.t.map((n) => `<td><span class="c${c.off.has(poolOf(n)) ? ' out' : ''}">${face(show(n))}<span>${esc(show(n))}</span></span></td>`).join('')}
      <td class="r"><input class="w" type="number" min="0" max="999" value="${x.w}" data-w="${esc(k)}" data-fid="lw:${esc(k)}" aria-label="점수" /></td>
      <td class="tools">
        <button type="button" data-act="edit" data-k="${esc(k)}">수정</button>
        <button type="button" class="${x.off ? 'on' : ''}" data-act="use" data-k="${esc(k)}" data-fid="lu:${esc(k)}">${x.off ? '다시 쓰기' : '안 씀'}</button>
        ${DEF.has(k) ? '' : `<button type="button" data-act="del" data-k="${esc(k)}">삭제</button>`}
      </td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="nil">조합 없음</td></tr>';

  // 버튼들
  $('undo').disabled = history.length === 0;
  $('reset').textContent = resetArmed ? '한 번 더 누르면 초기화' : '초기화';
  $('compTitle').textContent = editKey ? '조합 수정' : '조합 추가';
  $('submit').textContent = editKey ? '저장' : '추가';
  $('cancel').hidden = !editKey;
  if ($('help').open) $('helpBody').innerHTML = helpHtml();

  refreshComposer();
}

/* ---------- 없는 캐릭터 묶음 ---------- */

let bundleToken = 0;
let lastBundles = null;
let showAllBundles = false;
let showAllSkipBundles = false;
// 마우스가 묶음 표 위에 있는 동안은 줄과 순서를 그대로 두고 값만 다시 구한다(나가면 새로 짠다).
// 터치 기기는 "위에 있다"가 없으니 늘 새로 짠다.
const CAN_HOVER = window.matchMedia('(hover: hover)').matches;
let overCands = false;
let frozenDirty = false;
const setKey = (pull) => [...pull].sort().join('|');

const bundleHead = (hiddenCount) => `<div class="bhead">
    <h3>없는 캐릭터 묶음 <small>같이 뽑았을 때 · 1명당 점수 증가 순 · 캐릭터를 누르면 뽑을 예정</small></h3>
    ${hiddenCount ? `<button type="button" class="unhide" id="unhide" title="숨긴 줄 모두 다시 보기">${RELOAD}<span>${hiddenCount}개 숨겨짐</span></button>` : ''}
  </div>`;

function bundlesHtml(b) {
  const hid = new Set(state.hidden);
  const shown = (list) => list.filter((r) => !hid.has(setKey(r.pull)));
  const rows = shown(b.rows);
  const skipRows = shown(b.skipRows);
  const hiddenCount = b.rows.length - rows.length + b.skipRows.length - skipRows.length;
  const planned = new Set(state.planned);
  const teamText = (i) => {
    const x = b.teams[i];
    return `<span class="mt">${x.t.map((n) => esc(show(n))).join(' · ')}&nbsp;<b>${x.w}</b></span>`;
  };
  // 위쪽 줄의 캐릭터는 누르면 뽑을 예정으로 들어간다(이미 예정이면 ✓, 다시 누르면 뺀다)
  const chip = (p) => {
    const name = show(nameOfPool(p));
    const on = planned.has(p);
    return `<button type="button" class="pk${on ? ' on' : ''}" data-pp="${esc(p)}" data-fid="pp:${esc(p)}" aria-pressed="${on}" title="${esc(name)} · ${on ? '뽑을 예정에서 빼기' : '뽑을 예정에 넣기'}">${face(name)}<span>${esc(name)}</span>${on ? '<i class="ck" aria-hidden="true">✓</i>' : ''}</button>`;
  };
  // 안 뽑음 캐릭터는 판과 같은 ✕ 를 얼굴에 붙인다(같은 묶음의 다른 캐릭터에는 붙이지 않는다)
  const person = (p) => {
    const name = show(nameOfPool(p));
    if (!b.skip.has(p)) return who(nameOfPool(p));
    return `<span class="who sk" title="${esc(name)} · 안 뽑음"><span class="fw">${face(name)}<i class="xk" aria-hidden="true">✕</i></span>${esc(name)}</span>`;
  };
  const head = '<thead><tr><th>같이 뽑을 캐릭터<span class="th2">완성되는 조합</span></th><th class="r">인원</th><th class="r">점수 증가</th><th class="r">팀 증가</th><th class="hx"></th></tr></thead>';
  const table = (list, all, moreId, cls, withHead, clickable) => `<table class="cand bund${cls}">
      ${withHead ? head : ''}
      <tbody>${(all ? list : list.slice(0, BUNDLE_SHOW)).map((r) => {
        const k = setKey(r.pull);
        const left = r.rem ? r.rem.length : r.size;
        return `<tr class="${r.done ? 'done' : ''}">
        <td>
          <div class="pull">${[...r.pull].sort(byOrder).map(clickable ? chip : person).join('')}</div>
          <div class="made">${r.done ? '<span class="moved">모두 뽑을 예정</span>' : r.made.map(teamText).join('')}${!r.done && r.moved ? `<span class="moved">그 밖에 바뀌는 조합 ${r.moved}</span>` : ''}</div>
        </td>
        <td class="r n">${r.done ? '–' : left}</td>
        <td class="r n ${r.dScore > 0 ? 'pos' : 'zero'}">${r.done ? '–' : r.dScore ? signed(r.dScore) : '0'}</td>
        <td class="r n ${r.dCount > 0 ? 'pos' : r.dCount < 0 ? 'loss' : 'zero'}">${r.done ? '–' : r.dCount ? signed(r.dCount) : '0'}</td>
        <td class="hx"><button type="button" data-hide="${esc(k)}" title="이 줄 숨기기" aria-label="이 줄 숨기기">×</button></td>
      </tr>`;
      }).join('')}</tbody>
    </table>
    ${list.length > BUNDLE_SHOW ? `<button type="button" class="more" id="${moreId}">${all ? '접기' : `${list.length - BUNDLE_SHOW}줄 더 보기`}</button>` : ''}`;
  const flat = [...b.flat].sort(byOrder);
  return `${bundleHead(hiddenCount)}
    ${rows.length ? table(rows, showAllBundles, 'moreBundles', '', true, true) : ''}
    ${skipRows.length ? `<div class="skgroup"><h4>안 뽑음 포함</h4>${table(skipRows, showAllSkipBundles, 'moreSkipBundles', ' skb', !rows.length, false)}</div>` : ''}
    ${flat.length ? `<p class="flat"><b>변화 없음</b>${flat.map((p) => `<span>${esc(nameOfPool(p))}</span>`).join('')}</p>` : ''}
    ${!rows.length && !skipRows.length && !flat.length ? '<p class="nil">없음</p>' : ''}
    ${b.approx ? '<p class="note">조합이 많아 근삿값</p>' : ''}`;
}

// 묶음 표만 다시 그린다(누르던 단추에 초점을 돌려준다)
const redrawBundles = () => { if (lastBundles) keepFocus(() => { $('cands').innerHTML = bundlesHtml(lastBundles); }); };

// 묶음 계산은 편성을 그린 뒤에 한다(캐릭터를 누르면 판과 편성이 먼저 바뀐다).
// 계산은 조금씩 나눠 해서, 도는 동안 다시 눌러도 바로 받는다(새로 누르면 하던 계산은 버린다).
function scheduleBundles(c) {
  const token = ++bundleToken;
  const box = $('cands');
  if (!lastBundles) box.innerHTML = bundleHead(0);
  // 줄이 가리키는 조합은 계산할 때의 목록 기준(더 보기를 눌러 다시 그릴 때도 같게)
  const teams = state.teams.filter((x) => !x.off).map((x) => ({ t: x.t.slice(), w: x.w }));
  const now = { ...c.res, picks: c.res.picks.filter((_, i) => !state.teams[i].off) };
  const frozen = overCands && lastBundles;
  if (frozen) frozenDirty = true; else box.classList.add('busy');
  const args = { teams: teams.map((x) => x.t), weights: teams.map((x) => x.w), usesOf: c.usesOf, off: c.off, now };
  let it = null;
  const step = () => {
    if (token !== bundleToken) return;
    const t0 = performance.now();
    let r;
    do { r = it.next(); } while (!r.done && performance.now() - t0 < 12);
    if (!r.done) { setTimeout(step, 0); return; }
    const b = r.value;
    b.teams = teams;
    b.skip = new Set(c.skip);
    lastBundles = b;
    keepFocus(() => { box.innerHTML = bundlesHtml(b); });
    box.classList.remove('busy');
  };
  // 보던 줄은 그대로, 값만 지금 상태로
  function* rescore(prev) {
    const up = yield* rescoreSteps({ ...args, rows: prev.rows });
    const down = yield* rescoreSteps({ ...args, rows: prev.skipRows });
    return { rows: up.rows, skipRows: down.rows, flat: prev.flat.filter((p) => c.off.has(p) && !c.skip.has(p)), approx: up.approx || down.approx, now: c.res };
  }
  const start = () => {
    if (it || token !== bundleToken) return;
    it = frozen ? rescore(lastBundles) : bundleSteps({ ...args, skip: c.skip });
    step();
  };
  requestAnimationFrame(() => setTimeout(start, 0));
  setTimeout(start, 80);   // 창이 가려져 그림 차례가 오지 않을 때
}

$('cands').addEventListener('pointerenter', (e) => { if (CAN_HOVER && e.pointerType === 'mouse') overCands = true; });
$('cands').addEventListener('pointerleave', () => {
  overCands = false;
  if (frozenDirty) { frozenDirty = false; scheduleBundles(compute()); }
});

/* ---------- ? 창 ---------- */

function helpHtml() {
  const src = (x) => {
    const d = DEF.get(keyOf(x));
    if (!d) return { vals: {}, note: '직접 입력' };
    if (x.user) return { vals: d.src, note: `점수 수정 · 기본 ${d.w}` };
    const note = d.src.tag === '가정' ? assumedNote(d.t)
      : d.src.tag === '실전' ? `실전 측정 반영 · 계산 ${calcOf(d.src)}`
      : d.src.tag || (d.src.mx ? `조각 ×${d.src.mx}` : '');
    return { vals: d.src, note };
  };
  // 계산대로라면의 점수: 자료별 값의 가운데 값(둘이면 평균) × 조각 배율, 반올림
  const calcOf = (s) => {
    const v = SOURCES.map((o) => s[o.key]).filter((x) => typeof x === 'number').sort((a, b) => a - b);
    const k = v.length >> 1;
    const med = v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2;
    return Math.round(med * (s.mx || 1) + 1e-9);
  };
  // 미출시 조합: 베타 계산값 / 수치 없는 가정 값
  const unreleased = (t) => t.some((n) => UNRELEASED.includes(n));
  const assumedNote = (t) => (unreleased(t) ? '미출시 · 수치 없음(가정 값)' : '수치 없음(가정 값)');
  const trio = ([a, b, c]) => [a, b, c].map(show).join(' · ');
  const rows = (f) => DEFAULT_TEAMS.filter((r) => r[4] && f(r[4], r.slice(0, 3))).map(trio);
  const beta = rows((s) => s.tag === '베타');
  const practical = rows((s) => s.tag === '실전');
  const assumedUnrel = rows((s, t) => s.tag === '가정' && unreleased(t));
  const assumedOther = rows((s, t) => s.tag === '가정' && !unreleased(t));
  const nameCell = (n) => `<td><span class="c">${face(show(n))}<span>${esc(show(n))}</span></span></td>`;
  return `
    <h3>점수 근거</h3>
    <dl class="facts">
      <div><dt>점수</dt><dd>여우의 별자리 · 쇄명 · 릴리 = 100 기준 상대 성능</dd></div>
      <div><dt>계산</dt><dd>자료 3곳의 "1위 조합 대비 %" 가운데 값 반올림 (2곳뿐이면 평균)</dd></div>
      <div><dt>조건</dt><dd>한정 5성 0돌 · 전용무기 1재련, 4성 · 방랑자 6돌, 단일 보스</dd></div>
      <div><dt>조각 보정</dt><dd>옛 캐릭터 12명이 든 조합 × 매트릭스 조각 배율 (Riley 매트릭스 모드)<span class="sub">${FRAGMENT.map(esc).join(' · ')}</span></dd></div>
      <div><dt>조사일</dt><dd>${SURVEY_DATE}</dd></div>
    </dl>
    <table class="srcs">
      <thead><tr><th>자료</th><th>지표</th><th>갱신</th><th></th></tr></thead>
      <tbody>${SOURCES.map((s) => `<tr><td><b>${esc(s.name)}</b> <span class="sub">${esc(s.full)}</span></td><td>${esc(s.what)}</td><td class="n">${esc(s.date)}</td><td class="r"><a href="${esc(s.url)}" target="_blank" rel="noreferrer">열기</a></td></tr>`).join('')}</tbody>
    </table>
    <h4>한계</h4>
    <ul class="limits">
      <li>계산값 · 실전 점수와 다를 수 있음</li>
      <li>옛 캐릭터 조합: 실전 점수가 계산보다 5~15 높게 나오는 경향</li>
      ${practical.length ? `<li>실전 측정 반영(자료 사이 차이 큼): ${practical.map(esc).join(', ')}</li>` : ''}
      ${beta.length ? `<li>베타 계산값: ${beta.map(esc).join(', ')}</li>` : ''}
      ${assumedUnrel.length ? `<li>미출시 · 수치 없음(가정 값): ${assumedUnrel.map(esc).join(', ')}</li>` : ''}
      ${assumedOther.length ? `<li>수치 없음(가정 값): ${assumedOther.map(esc).join(', ')}</li>` : ''}
      <li>3~5 차이: 자료 사이 오차 범위</li>
    </ul>

    <h3>전체 조합 <span class="cnt">${state.teams.length}</span></h3>
    <table class="all">
      <thead><tr><th>메인</th><th>서브</th><th>서폿</th><th class="r">점수</th>${SOURCES.map((s) => `<th class="r">${esc(s.name)}</th>`).join('')}<th>비고</th></tr></thead>
      <tbody>${state.teams.map((x) => {
        const s = src(x);
        return `<tr>${x.t.map(nameCell).join('')}<td class="r n sc">${x.w}</td>${SOURCES.map((o) => `<td class="r n">${dec(s.vals[o.key])}</td>`).join('')}<td class="note2">${esc([x.off ? '안 씀' : '', s.note].filter(Boolean).join(' · '))}</td></tr>`;
      }).join('')}</tbody>
    </table>`;
}

/* ---------- 조합 넣는 칸 ---------- */

// "메인 서브 서폿[/대체] 점수" 를 읽는다
function readLine(text) {
  const m = text.match(/^(.*?)(?:\s+(\d{1,3}))?\s*$/s);
  const body = m ? m[1] : text;
  const score = m && m[2] !== undefined ? Number(m[2]) : null;
  return { ...parseLine(body), score, body };
}

// 치다 만 글자에 맞는 캐릭터. 지금 치는 자리의 역할군, 가진 캐릭터가 먼저.
const rawHits = (text) => {
  const word = lastWord(text);
  if (!word || /^\d+$/.test(word) || isWhole(word)) return [];
  const role = SLOT_ROLE[parseLine(text).count - 1];
  const score = (n) => (ROLES.get(show(n))?.has(role) ? 2 : 0) + (ownedNames.has(show(n)) ? 1 : 0);
  return matchNames(word)
    .map((n, i) => [n, i])
    .sort((a, b) => score(b[0]) - score(a[0]) || a[1] - b[1])
    .map((x) => x[0]);
};
const hitsFor = (text) => [...new Set(rawHits(text).map(show))];

function putName(text, shown) {
  const raw = rawHits(text).find((n) => show(n) === shown) || shown;
  const out = insertName(text, raw);
  return raw === shown ? out : out.slice(0, out.length - raw.length - 1) + shown + ' ';
}

function refreshComposer() {
  const text = input.value;
  const { all, count, score } = readLine(text);
  const hits = hitsFor(text).slice(0, 7);
  $('sug').innerHTML = hits.map((n, i) => `<button type="button" class="${i ? '' : 'first'}" data-sug="${esc(n)}">${face(n)}<span>${esc(n)}</span></button>`).join('');

  const pv = $('preview');
  if (!text.trim()) { pv.innerHTML = ''; return; }
  let note = '';
  if (count > 3) note = `자리 ${count}개로 읽힘 · 3자리 필요`;
  else if (tried && count < 3) note = `자리 ${count}개 · 3자리 필요`;
  else if (tried && score === null) note = '끝에 점수 필요 (예: 85)';
  pv.innerHTML = all.map((cands, si) => `<div class="pslot${si > 2 ? ' over' : ''}">
      <span class="plabel">${SLOT_NAMES[si] || '?'}</span>
      ${[...new Set(cands.map(show))].map((n) => `<span class="c${ICON[n] || BOARD_POOLS.has(poolOf(n)) ? '' : ' new'}">${face(n)}<span>${esc(n)}</span></span>`).join('<span class="sep">/</span>')}
    </div>`).join('')
    + (score !== null ? `<div class="pslot"><span class="plabel">점수</span><b>${score}</b></div>` : '')
    + (note ? `<p class="note">${note}</p>` : '');
}

/* ---------- 바꾸기 ---------- */

// 다시 그린 뒤 누르던 단추에 초점을 돌려준다(키보드로 쓸 때)
function keepFocus(fn) {
  const fid = document.activeElement?.dataset?.fid;
  fn();
  if (fid) document.querySelector(`[data-fid="${CSS.escape(fid)}"]`)?.focus();
}

function mutate(fn) {
  history.push(JSON.stringify(state));
  if (history.length > 50) history.shift();
  fn();
  normalize();
  if (editKey && !state.teams.some((x) => keyOf(x) === editKey)) { editKey = null; input.value = ''; }
  save();
  resetArmed = false;
  keepFocus(renderAll);
}

// 줄 숨기기처럼 묶음 표만 바뀌는 일: 되돌리기에는 남기고, 계산은 다시 하지 않는다
function mutateLight(fn) {
  history.push(JSON.stringify(state));
  if (history.length > 50) history.shift();
  fn();
  save();
  resetArmed = false;
  $('undo').disabled = false;
  $('reset').textContent = '초기화';
  redrawBundles();
}

function undo() {
  if (!history.length) return;
  state = JSON.parse(history.pop());
  normalize();
  editKey = null;
  save();
  keepFocus(renderAll);
}

const toggleIn = (list, p, on) => (on ? [...new Set([...list, p])] : list.filter((x) => x !== p));
// 점수가 기본 조합과 다르거나 기본 조합에 없는 조합이면 직접 정한 조합
const isUser = (t, w) => { const d = DEF.get(poolKey(t)); return !d || d.w !== w; };

function setInput(text) {
  input.value = text;
  tried = false;
  input.focus();
  input.setSelectionRange(text.length, text.length);
  refreshComposer();
}

function endEdit() {
  editKey = null;
  input.value = '';
  tried = false;
  renderAll();
}

const app = $('app');

// 점수를 고치고 바로 다른 단추를 누르면, 누르는 도중에 화면을 다시 그려 그 누름이 사라진다.
// 그래서 단추를 누르고 있는 동안의 점수 변경은 모아 두었다가, 누름을 처리하기 직전(또는 손을 뗀 직후)에 넣는다.
let pressing = false;
let afterPress = [];
const flushPress = () => { const run = afterPress; afterPress = []; for (const fn of run) fn(); };
document.addEventListener('pointerdown', () => { pressing = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) {
  document.addEventListener(ev, () => { pressing = false; if (afterPress.length) setTimeout(flushPress, 0); }, true);
}

app.addEventListener('click', (e) => {
  flushPress();
  const own = e.target.closest('[data-own]');
  if (own) {
    const p = own.dataset.own;
    mutate(() => { setState(p, stepState(p, 1)); });
    return;
  }

  // 묶음 줄의 캐릭터: 없음 ↔ 뽑을 예정
  const pp = e.target.closest('[data-pp]');
  if (pp) {
    const p = pp.dataset.pp;
    const st = stateOf(p);
    if (st === 'plan') mutate(() => { setState(p, 'miss'); });
    else if (st === 'miss') mutate(() => { setState(p, 'plan'); });
    return;
  }

  const unplan = e.target.closest('[data-unplan]');
  if (unplan) {
    const p = unplan.dataset.unplan;
    mutate(() => { setState(p, 'miss'); });
    return;
  }

  const hide = e.target.closest('[data-hide]');
  if (hide) {
    const k = hide.dataset.hide;
    mutateLight(() => { state.hidden = [...new Set([...state.hidden, k])]; });
    return;
  }

  if (e.target.closest('[data-skipopen]')) { $('skipDlg').showModal(); return; }

  const tw = e.target.closest('[data-tw]');
  if (tw) {
    const p = tw.dataset.tw;
    mutate(() => { state.twice = toggleIn(state.twice, p, !state.twice.includes(p)); });
    return;
  }

  const sk = e.target.closest('[data-sk]');
  if (sk) {
    const p = sk.dataset.sk;
    if (!skippable(p)) return;
    mutate(() => {
      const now = state.skip.includes(p);
      state.skip = toggleIn(state.skip, p, !now);
      // 안 뽑음을 풀어도 없는 캐릭터로 남는다
      state.missing = toggleIn(state.missing, p, now);
    });
    return;
  }

  const close = e.target.closest('[data-close]');
  if (close) { close.closest('dialog')?.close(); return; }

  const sug = e.target.closest('[data-sug]');
  if (sug) { setInput(putName(input.value, sug.dataset.sug)); return; }

  // 편성 줄: 펼치기 / 접기(계산은 그대로라 편성만 다시 그린다)
  const alt = e.target.closest('[data-alt]');
  if (alt) {
    const k = alt.dataset.alt;
    const x = state.teams.find((y) => keyOf(y) === k);
    openAlt = !x || (openAlt && alt.getAttribute('aria-expanded') === 'true') ? null : { p: poolOf(x.t[0]), k };
    const list = $('result').querySelector('.formed');
    if (list && lastC) keepFocus(() => { list.outerHTML = formedHtml(lastC); });
    return;
  }

  const b = e.target.closest('[data-act]');
  if (b) {
    const k = b.dataset.k;
    const team = state.teams.find((x) => keyOf(x) === k);
    if (!team) return;
    if (b.dataset.act === 'edit') {
      editKey = k;
      renderAll();
      setInput(`${team.t.map(show).join(' ')} ${team.w}`);
      $('composer').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } else if (b.dataset.act === 'use') {
      mutate(() => { if (team.off) delete team.off; else team.off = true; });
    } else if (b.dataset.act === 'base') {
      const d = DEF.get(k);
      if (d) mutate(() => { team.w = d.w; delete team.user; });
    } else if (b.dataset.act === 'del' && !DEF.has(k)) {
      // 지우는 것은 직접 넣은 조합만. 기본 조합은 안 씀으로 둔다.
      mutate(() => { state.teams = state.teams.filter((x) => x !== team); });
    }
    return;
  }

  const grp = e.target.closest('[data-group]');
  if (grp) {
    // 4성·상시: 그 무리가 모두 보유면 모두 끄고, 하나라도 꺼져 있으면 모두 켠다. 다른 캐릭터는 그대로.
    const pools = GROUP_POOLS[grp.dataset.group];
    const on = pools.every((p) => stateOf(p) === 'own');
    mutate(() => {
      // 끄면 없음으로(뽑을 예정은 그대로 남는다), 켜면 보유로
      if (on) state.missing = [...new Set([...state.missing, ...pools])];
      else for (const p of pools) setState(p, 'own');
    });
    return;
  }

  if (e.target.closest('#allSwitch')) {
    // 전체 켜기는 미출시·안 뽑음을 빼고 켠다. 전체 끄기는 안 뽑음을 뺀 전부를 끈다.
    const pools = switchPools();
    const allOn = pools.every((p) => stateOf(p) === 'own');
    mutate(() => {
      // 끄기: 안 뽑음을 뺀 전부를 없음으로(뽑을 예정은 그대로). 켜기: 미출시·안 뽑음을 뺀 전부를 보유로.
      if (allOn) state.missing = [...BOARD_POOLS, ...unknownNames().map(poolOf)].filter((p) => !state.skip.includes(p));
      else for (const p of pools) setState(p, 'own');
    });
    return;
  }

  const id = e.target.closest('button')?.id;
  if (id === 'moreBundles' || id === 'moreSkipBundles') {
    if (id === 'moreBundles') showAllBundles = !showAllBundles; else showAllSkipBundles = !showAllSkipBundles;
    if (lastBundles) $('cands').innerHTML = bundlesHtml(lastBundles);
    return;
  }
  if (id === 'unhide') { mutateLight(() => { state.hidden = []; }); return; }
  if (id === 'planClear') { mutate(() => { for (const p of [...state.planned]) setState(p, 'miss'); }); return; }
  if (id === 'planOwn') { mutate(() => { for (const p of [...state.planned]) setState(p, 'own'); }); return; }
  if (id === 'fatBtn') $('fat').showModal();
  else if (id === 'skipBtn') $('skipDlg').showModal();
  else if (id === 'helpBtn') { $('helpBody').innerHTML = helpHtml(); $('help').showModal(); $('helpBody').scrollTop = 0; }
  else if (id === 'fatDefault') mutate(() => { state.twice = [...TWICE]; });
  else if (id === 'skipMale') {
    // 남자 캐릭터를 모두 안 뽑음으로(이미 든 캐릭터와 여자 캐릭터는 그대로). 되돌리기 한 번이면 누르기 전으로.
    const add = MALE_SKIP.filter((p) => !state.skip.includes(p));
    if (!add.length) return;
    mutate(() => {
      state.skip = [...state.skip, ...add];
      state.missing = state.missing.filter((p) => !add.includes(p));
    });
    if ($('skipMale').disabled) $('skipDlg').querySelector('[data-close]')?.focus();
  }
  else if (id === 'cancel') endEdit();
  else if (id === 'undo') undo();
  else if (id === 'reset') {
    if (!resetArmed) { resetArmed = true; renderAll(); return; }
    editKey = null;
    input.value = '';
    mutate(() => { state = fresh(); });
  }
});

// 판에서 우클릭: 한 칸 아래로(보유 → 뽑을 예정 → 없음 → 보유). 얼굴 위에서만 브라우저 메뉴를 막는다.
app.addEventListener('contextmenu', (e) => {
  const own = e.target.closest('[data-own]');
  if (own) {
    e.preventDefault();
    const p = own.dataset.own;
    mutate(() => { setState(p, stepState(p, -1)); });
    return;
  }
  if (e.target.closest('[data-skipopen]')) { e.preventDefault(); $('skipDlg').showModal(); }
});

// 창: 바깥을 누르면 닫는다
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
}


app.addEventListener('change', (e) => {
  const t = e.target;
  if (t.matches('[data-w]')) {
    const k = t.dataset.w;
    const team = state.teams.find((x) => keyOf(x) === k);
    if (!team) return;
    const v = Math.round(Number(t.value));
    if (t.value.trim() === '' || !Number.isFinite(v)) { t.value = team.w; return; }
    const w = Math.max(0, Math.min(999, v));
    const apply = () => {
      const x = state.teams.find((y) => keyOf(y) === k);
      if (!x || x.w === w) return;
      mutate(() => {
        x.w = w;
        if (isUser(x.t, w)) x.user = true; else delete x.user;
      });
    };
    if (pressing) afterPress.push(apply); else apply();
  }
});

app.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('[data-w]')) e.target.blur();
});

input.addEventListener('input', () => { tried = false; refreshComposer(); });

input.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { endEdit(); return; }
  if (e.key !== 'Tab' || e.shiftKey || !lastWord(input.value)) return;
  // 한글을 조합하는 중일 수 있어 한 박자 뒤에 완성한다
  e.preventDefault();
  setTimeout(() => {
    const hits = hitsFor(input.value);
    if (hits.length) setInput(putName(input.value, hits[0]));
  }, 0);
});

$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  // 이름을 치다 만 상태면 먼저 이름을 완성한다
  const hits = hitsFor(input.value);
  if (hits.length) { setInput(putName(input.value, hits[0])); return; }
  const { slots, score } = readLine(input.value);
  if (!slots || score === null) { tried = true; refreshComposer(); return; }
  const trios = expand(slots);
  if (!trios.length) { tried = true; refreshComposer(); return; }
  const editing = editKey;
  editKey = null;
  input.value = '';
  tried = false;
  mutate(() => {
    const wasOff = editing && state.teams.some((x) => keyOf(x) === editing && x.off);
    if (editing) {
      state.teams = state.teams.filter((x) => keyOf(x) !== editing);
      const d = DEF.get(editing);
      if (d && !trios.some((t) => poolKey(t) === editing)) state.teams.push({ t: [...d.t], w: d.w, off: true });
    }
    for (const t of trios) {
      const k = poolKey(t);
      const user = isUser(t, score);
      const team = user ? { t, w: score, user: true } : { t: [...DEF.get(k).t], w: score };
      if (wasOff && k === editing) team.off = true;
      const i = state.teams.findIndex((x) => keyOf(x) === k);
      if (i >= 0) state.teams[i] = team; else state.teams.push(team);
    }
  });
  input.focus();
});

document.addEventListener('keydown', (e) => {
  const el = document.activeElement;
  const typing = el && el.tagName === 'INPUT' && el.type !== 'checkbox';
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
    e.preventDefault();
    undo();
  }
});

renderAll();

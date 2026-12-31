import assert from 'node:assert/strict';
import { solve } from './solver.js';
import { DEFAULT_TEAMS as SCORED, TWICE, UNRELEASED, BOARD, ROSTER, ICON, STANDARD, FOUR_STAR, RENAMED, MALE } from './data.js';
import { existsSync } from 'node:fs';

// 처음 만들 때의 조합 10개(대체 후보가 있는 모양). 계산 규칙 시험용.
const DEFAULT_TEAMS = [
  [['청초'], ['데니아'], ['모니에']],
  [['에이메스'], ['린네'], ['모니에']],
  [['에이메스'], ['데니아'], ['치사', '수수']],
  [['시그리카'], ['구원'], ['릴리']],
  [['여우의 별자리'], ['쇄명'], ['릴리']],
  [['여우의 별자리'], ['방랑자·전도'], ['치사', '수수', '복링']],
  [['경연'], ['유노'], ['파수인']],
  [['아우구스타'], ['유노'], ['파수인']],
  [['양양·현령'], ['치사'], ['수수']],
  [['히유키'], ['루실라'], ['수수', '치사']],
];

const uses = (over = {}) => (p) => over[p] ?? (TWICE.includes(p) ? 2 : 1);
const show = (r) => r.picks.map((p, i) => `${i + 1}. ${p ? p.join(' · ') : '—'}`).join('\n');

// 1) 전부 있을 때: 7팀
let r = solve(DEFAULT_TEAMS, uses(), new Set());
console.log('전부 포함\n' + show(r) + '\n');
assert.equal(r.count, 7);
assert.equal(r.score, 7);

// 2) 쇄명·구원·경연 제외: 6팀, 시그리카만 팀 없음
r = solve(DEFAULT_TEAMS, uses(), new Set(['쇄명', '구원', '경연']));
console.log('쇄명·구원·경연 제외\n' + show(r) + '\n');
assert.equal(r.count, 6);
assert.deepEqual(r.picks[5], ['여우의 별자리', '방랑자·전도', '복링']);
assert.equal(r.picks[3], null);
assert.equal(r.used['모니에'], 2);
assert.equal(r.used['수수'], 2);

// 3) 같은 캐릭터가 두 자리 후보에 있어도 한 팀에 두 번 들어가지 않는다
r = solve([[['가'], ['나', '다'], ['나']]], () => 2, new Set());
assert.deepEqual(r.picks[0], ['가', '다', '나']);

// 4) 방랑자는 속성이 달라도, 이름만 적어도 횟수를 같이 쓴다
r = solve([[['가'], ['방랑자·전도'], ['다']], [['라'], ['방랑자·기류'], ['마']], [['바'], ['방랑자'], ['사']]], () => 1, new Set());
assert.equal(r.count, 1);

// 5) 티어 점수: 위 조합 하나를 살리려면 아래 둘을 버려야 하는 경우
const split = [[['A'], ['X'], ['Y']], [['B'], ['X'], ['P']], [['C'], ['Y'], ['Q']]];
// 100 · 90 · 90 → 아래 두 팀(180)이 위 한 팀(100)을 이긴다
r = solve(split, () => 1, new Set(), [100, 90, 90]);
assert.deepEqual(r.picks.map(Boolean), [false, true, true]);
assert.equal(r.score, 180);
// 4 · 1 · 1 → 위 한 팀(4)이 아래 두 팀(2)을 이긴다
assert.deepEqual(solve(split, () => 1, new Set(), [4, 1, 1]).picks.map(Boolean), [true, false, false]);
// 2 · 1 · 1 → 점수가 같으면 위쪽 조합을 완성한 답
assert.deepEqual(solve(split, () => 1, new Set(), [2, 1, 1]).picks.map(Boolean), [true, false, false]);

// 6) 급이 다른 대체를 줄로 나눈 경우: 윗줄(치사)이 되면 윗줄, 치사를 뺏기면 아랫줄(복링)
const fox = [
  [['여별'], ['방랑자'], ['치사']],
  [['양양'], ['치사'], ['수수']],
  [['여별'], ['방랑자'], ['복링']],
];
r = solve(fox, uses(), new Set(), [100, 100, 90]);
assert.deepEqual(r.picks.map(Boolean), [false, true, true]);
assert.equal(r.score, 190);
r = solve(fox, uses({ 치사: 2 }), new Set(), [100, 100, 90]);
assert.deepEqual(r.picks.map(Boolean), [true, true, false]);

// 7) 앞 후보를 쓰면 뒤 팀이 막힐 때는 뒤 후보로 돌린다
r = solve([[['A'], ['B'], ['S', 'T']], [['C'], ['D'], ['S']]], () => 1, new Set());
assert.equal(r.count, 2);
assert.deepEqual(r.picks[0], ['A', 'B', 'T']);

// 8) 자리가 비었거나 횟수 0이면 완성되지 않는다
assert.equal(solve([[['A'], [], ['C']]], () => 1, new Set()).count, 0);
assert.equal(solve([[['A'], ['B'], ['C']]], (p) => (p === 'B' ? 0 : 1), new Set()).count, 0);

// 9) 조합이 많아도 금방 끝난다
const big = [];
for (let i = 0; i < 60; i++) big.push([[`D${i % 40}`], [`S${i % 7}`, `S${(i + 3) % 7}`], [`H${i % 5}`, `H${(i + 1) % 5}`, `H${(i + 2) % 5}`]]);
const bigW = big.map((_, i) => 100 - Math.floor(i / 12) * 10);
let t0 = performance.now();
r = solve(big, (p) => (p.startsWith('H') ? 2 : p.startsWith('S') ? 2 : 1), new Set(), bigW);
let ms = performance.now() - t0;
console.log(`60개 조합(티어 5개): ${r.count}팀 ${r.score}점, ${ms.toFixed(0)}ms, 근삿값=${r.approx}`);
assert.ok(ms < 3000);

// 기본 조합 데이터: 이름은 모두 판·입력 목록에 있고, 점수 = 자료별 값의 가운데 값 × 조각 배율 반올림
{
  const med = (a) => { a = [...a].sort((x, y) => x - y); const k = a.length >> 1; return a.length % 2 ? a[k] : (a[k - 1] + a[k]) / 2; };
  const keys = new Set();
  for (const [a, b, c, w, src] of SCORED) {
    for (const n of [a, b, c]) assert.ok(ROSTER.includes(n), '목록에 없는 이름 ' + n);
    const k = [a, b, c].map((n) => (n.startsWith('방랑자') ? '방랑자' : n)).sort().join('|');
    assert.ok(!keys.has(k), '겹치는 조합 ' + k);
    keys.add(k);
    const vals = ['B', 'D', 'F'].filter((x) => x in src).map((x) => src[x]);
    if (src.tag === '가정') { assert.equal(vals.length, 0); continue; }
    assert.ok(vals.length >= 2, '자료가 둘 미만 ' + k);
    const calc = Math.round(med(vals) * (src.mx || 1) + 1e-9);
    // 실전 측정으로 정한 줄은 계산값과 다르다(자료 값은 그대로 둔다)
    if (src.tag === '실전') { assert.notEqual(calc, w, '실전 표시인데 계산값과 같음 ' + k); continue; }
    assert.equal(calc, w, '점수 계산이 다름 ' + k);
  }
  for (const n of [...BOARD.main, ...BOARD.sub, ...BOARD.sup]) {
    if (UNRELEASED.includes(n) && !(n in ICON)) continue;
    assert.ok(existsSync(new URL(`./img/${ICON[n]}.webp`, import.meta.url)), '얼굴 그림 없음 ' + n);
  }
  // 안 뽑음으로 고를 수 없는 캐릭터(상시 5성·4성)는 모두 판에 있고 서로 겹치지 않는다
  const onBoard = new Set([...BOARD.main, ...BOARD.sub, ...BOARD.sup]);
  for (const n of [...STANDARD, ...FOUR_STAR]) assert.ok(onBoard.has(n), '판에 없는 이름 ' + n);
  assert.equal(new Set([...STANDARD, ...FOUR_STAR]).size, STANDARD.length + FOUR_STAR.length);
  // 남자 캐릭터: 모두 판에 있고 겹치지 않으며, 방랑자와 성별 자료가 없는 미출시 캐릭터는 넣지 않는다.
  // 고를 수 있는(한정 5성) 남자는 게임 자료로 확인한 6명이다.
  for (const n of MALE) { assert.ok(onBoard.has(n), '판에 없는 이름 ' + n); assert.ok(!n.startsWith('방랑자') && !UNRELEASED.includes(n)); }
  assert.equal(new Set(MALE).size, MALE.length);
  const limitedMale = MALE.filter((n) => !STANDARD.includes(n) && !FOUR_STAR.includes(n));
  assert.deepEqual([...limitedMale].sort(), ['경연', '구원', '기염', '루크·헤르센', '브렌트', '상리요'].sort());
  // 바뀐 이름은 새 이름이 판에 있고 옛 이름은 어디에도 없다
  for (const [o, n] of Object.entries(RENAMED)) { assert.ok(onBoard.has(n)); assert.ok(!ROSTER.includes(o)); }
  // 실전 측정 반영: 루시 · 레베카 · 모니에 = 73(계산 84)
  const lucy = SCORED.find(([a, b, c]) => a === '루시' && b === '레베카' && c === '모니에');
  assert.equal(lucy[3], 73);
  assert.equal(lucy[4].tag, '실전');
  assert.equal(Math.round(med(['B', 'D', 'F'].map((x) => lucy[4][x])) * lucy[4].mx), 84);
  // 점수 높은 순으로 적혀 있다(같은 점수는 위쪽이 먼저 고려된다)
  for (let i = 1; i < SCORED.length; i++) assert.ok(SCORED[i - 1][3] >= SCORED[i][3], '점수 순서 ' + SCORED[i].slice(0, 3).join(' · '));
  console.log(`기본 조합 데이터 ${SCORED.length}줄 확인`);
}

// 기본 조합(조합별 점수): 근삿값 없이 금방 끝나야 하고, 캐릭터를 하나씩 빼 보는 계산까지 합쳐도 빨라야 한다
{
  const teams = SCORED.map(([a, b, c]) => [[a], [b], [c]]);
  const weights = SCORED.map((x) => x[3]);
  const t1 = performance.now();
  const base = solve(teams, uses(), new Set(), weights);
  const one = performance.now() - t1;
  const pools = [...new Set(teams.flat(2).map((n) => (n.startsWith('방랑자') ? '방랑자' : n)))];
  let worst = 0, anyApprox = base.approx;
  const t2 = performance.now();
  for (const p of pools) {
    const t3 = performance.now();
    const r2 = solve(teams, uses(), new Set([p]), weights, 60000);
    worst = Math.max(worst, performance.now() - t3);
    anyApprox = anyApprox || r2.approx;
  }
  const all = performance.now() - t2;
  console.log(`기본 조합 ${teams.length}줄: ${base.count}팀 ${base.score}점, 한 번 ${one.toFixed(0)}ms, 캐릭터 ${pools.length}명 빼 보기 합계 ${all.toFixed(0)}ms(가장 느린 것 ${worst.toFixed(0)}ms), 근삿값=${anyApprox}`);
  console.log(base.picks.map((p, i) => (p ? `  ${weights[i]} ${p.join(' · ')}` : null)).filter(Boolean).join('\n'));
  assert.equal(base.approx, false);
  assert.equal(anyApprox, false);
  // 전부 없는 상태에서 한 명씩 넣어 보는 계산(없는 캐릭터 목록)도 빨라야 한다
  const t4 = performance.now();
  for (const p of pools) assert.equal(solve(teams, uses(), new Set(pools.filter((x) => x !== p)), weights, 60000).approx, false);
  console.log(`  전원 없음에서 한 명씩 넣어 보기 합계 ${(performance.now() - t4).toFixed(0)}ms`);
  assert.ok(one < 1500);

  // 처음 화면(미출시 캐릭터 꺼짐)에서 한 명 더 빼고, 그 상태의 없는 캐릭터마다 다시 넣어 보는 계산(화면 한 번 그리기)
  let slowest = 0;
  let slowestName = '';
  for (const p of [null, ...pools]) {
    const off = new Set(UNRELEASED);
    if (p) off.add(p);
    const t5 = performance.now();
    const r5 = solve(teams, uses(), off, weights);
    assert.equal(r5.approx, false, '근삿값 ' + p);
    for (const q of off) {
      const ex = new Set(off);
      ex.delete(q);
      assert.equal(solve(teams, uses(), ex, weights, 100000).approx, false, `근삿값 ${p} + ${q}`);
    }
    const ms5 = performance.now() - t5;
    if (ms5 > slowest) { slowest = ms5; slowestName = p || '처음 화면'; }
  }
  console.log(`  처음 화면 + 한 명 빼기 ${pools.length + 1}가지: 가장 느린 화면 ${slowest.toFixed(0)}ms (${slowestName})`);
  assert.ok(slowest < 1500);
}

console.log('모두 통과');

// 10) 무작위 작은 문제를 전부 따져 본 답과 비교
function brute(teams, usesOf, w) {
  const optsOf = (slots) => {
    const out = [];
    for (const a of slots[0]) for (const b of slots[1]) for (const c of slots[2]) {
      if (a === b || b === c || a === c) continue;
      out.push([a, b, c]);
    }
    return out;
  };
  const opts = teams.map(optsOf);
  let best = null;
  const cur = [];
  const rem = {};
  const scoreOf = (a) => a.reduce((s, k, i) => s + (k >= 0 ? w[i] : 0), 0);
  const cmp = (a, b) => {
    const sa = scoreOf(a), sb = scoreOf(b);
    if (sa !== sb) return sa > sb;
    for (let i = 0; i < a.length; i++) if ((a[i] >= 0) !== (b[i] >= 0)) return a[i] >= 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
  };
  const go = (i) => {
    if (i === teams.length) {
      const cand = cur.slice();
      if (!best || cmp(cand, best)) best = cand;
      return;
    }
    cur.push(-1); go(i + 1); cur.pop();
    opts[i].forEach((o, k) => {
      if (o.some((x) => (rem[x] ?? usesOf(x)) < 1)) return;
      o.forEach((x) => { rem[x] = (rem[x] ?? usesOf(x)) - 1; });
      cur.push(k); go(i + 1); cur.pop();
      o.forEach((x) => { rem[x]++; });
    });
  };
  go(0);
  return best.map((k, i) => (k >= 0 ? opts[i][k] : null));
}
let seed = 12345;
const rnd = (m) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % m; };
const pickSome = (arr, cnt) => { const s = new Set(); while (s.size < cnt) s.add(arr[rnd(arr.length)]); return [...s]; };
const SCHEMES = [() => 1, (i) => [100, 90, 80, 70][Math.min(3, i >> 1)], (i) => [4, 2, 1][Math.min(2, i >> 1)], () => 1 + rnd(3), (i) => (i % 3 === 0 ? 0 : 5)];
for (let trial = 0; trial < 4000; trial++) {
  const D = ['d1', 'd2', 'd3', 'd4'], S = ['s1', 's2', 's3', 'x'], H = ['h1', 'h2', 'x', 's1'];
  const tn = 2 + rnd(6);
  const teams = [];
  for (let i = 0; i < tn; i++) teams.push([pickSome(D, 1), pickSome(S, 1 + rnd(2)), pickSome(H, 1 + rnd(3))]);
  const u = {}; [...D, ...S, ...H].forEach((p) => { u[p] = 1 + (rnd(3) === 0 ? 1 : 0); });
  const scheme = SCHEMES[trial % SCHEMES.length];
  const w = teams.map((_, i) => scheme(i));
  const got = solve(teams, (p) => u[p], new Set(), w).picks;
  const want = brute(teams, (p) => u[p], w);
  assert.deepEqual(got, want, `trial ${trial}\n${JSON.stringify(teams)}\n${JSON.stringify(u)}\n${JSON.stringify(w)}`);
}
console.log('무작위 4000건 일치');

// 11) 실제 조합처럼 자리마다 한 명뿐인 조합 12개(캐릭터가 겹치게)를 전부 따져 본 답과 비교
for (let trial = 0; trial < 1500; trial++) {
  const M = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'], S = ['s1', 's2', 's3', 's4', 'm5'], H = ['h1', 'h2', 'h3', 's4'];
  const tn = 6 + rnd(7);
  const teams = [];
  for (let i = 0; i < tn; i++) teams.push([[M[rnd(M.length)]], [S[rnd(S.length)]], [H[rnd(H.length)]]]);
  const u = {}; [...M, ...S, ...H].forEach((p) => { u[p] = 1 + (rnd(3) === 0 ? 1 : 0); });
  const w = teams.map(() => 60 + rnd(45));
  const got = solve(teams, (p) => u[p], new Set(), w).picks;
  const want = brute(teams, (p) => u[p], w);
  assert.deepEqual(got, want, `real-like trial ${trial}\n${JSON.stringify(teams)}\n${JSON.stringify(u)}\n${JSON.stringify(w)}`);
}
console.log('실제 모양 무작위 1500건 일치');

import assert from 'node:assert/strict';
import { findBundles, bundleSteps } from './bundles.js';
import { solve, poolOf } from './solver.js';
import { DEFAULT_TEAMS, TWICE, BOARD } from './data.js';

const teams = DEFAULT_TEAMS.map(([a, b, c]) => [a, b, c]);
const weights = DEFAULT_TEAMS.map((x) => x[3]);
const twice = new Set(TWICE);
const usesOf = (p) => (twice.has(p) ? 2 : 1);
const pools = [...new Set([...BOARD.main, ...BOARD.sub, ...BOARD.sup].map(poolOf))];
const ownOnly = (...names) => new Set(pools.filter((p) => !names.includes(p)));
const setKey = (a) => [...a].sort().join('|');
const findRow = (rows, names) => rows.find((r) => setKey(r.pull) === setKey(names));
const teamName = (i) => teams[i].join(' · ');

// 1) 사용자 예: 에이메스만 있을 때 린네 + 모니에 + 데니아 + 청초 4명이
//    에이메스 · 린네 · 모니에 와 청초 · 데니아 · 모니에 두 조합을 완성한다(모니에 2회)
{
  const off = ownOnly('에이메스');
  const { rows, approx } = findBundles({ teams, weights, usesOf, off });
  assert.equal(approx, false);
  const r = findRow(rows, ['린네', '모니에', '데니아', '청초']);
  assert.ok(r, '4명 묶음이 없음');
  assert.equal(r.size, 4);
  assert.deepEqual(r.made.map(teamName).sort(), ['에이메스 · 린네 · 모니에', '청초 · 데니아 · 모니에'].sort());
  assert.equal(r.dScore, 82 + 94);
  assert.equal(r.dCount, 2);
  // 두 기본 묶음도 따로 올라온다
  assert.ok(findRow(rows, ['린네', '모니에']));
  assert.ok(findRow(rows, ['청초', '데니아', '모니에']));
  console.log(`에이메스만: 묶음 ${rows.length}줄, 4명 묶음 +${r.dScore} (+${r.dCount}팀)`);
}

// 2) 서로 상관없는 두 묶음은 합쳐서 올리지 않는다
//    에이메스·히유키만 있을 때 {린네, 모니에}(에이메스 82)와 {루실라, 수수}(히유키 90)는 각각만
{
  const off = ownOnly('에이메스', '히유키');
  const { rows } = findBundles({ teams, weights, usesOf, off });
  assert.ok(findRow(rows, ['린네', '모니에']));
  assert.ok(findRow(rows, ['루실라', '수수']));
  assert.equal(findRow(rows, ['린네', '모니에', '루실라', '수수']), undefined, '무관한 두 묶음이 합쳐져 올라옴');
}

// 2-1) 다른 조합을 거쳐 이어진 묶음이라도, 따로 뽑는 것과 같은 값이면 올리지 않는다
//      {A, B}(A 조합)와 {C, D}(C 조합)가 서로 무관하고, {B, C, D}(가운데 조합)가 둘을 잇는 경우
{
  const t = [['a0', 'A', 'B'], ['c0', 'C', 'D'], ['x0', 'B', 'C']];
  const w = [80, 70, 40];
  const { rows } = findBundles({ teams: t, weights: w, usesOf: (p) => (p === 'B' || p === 'C' ? 2 : 1), off: new Set(['A', 'B', 'C', 'D']) });
  assert.ok(findRow(rows, ['A', 'B']));
  assert.ok(findRow(rows, ['C', 'D']));
  // {A,B,C,D} 는 세 조합(80+70+40)을 다 완성하므로 A+B 따로(80) + C+D 따로(70)보다 크다 → 올라온다
  assert.ok(findRow(rows, ['A', 'B', 'C', 'D']));
}

// 2-2) 캐릭터를 공유하는 두 묶음으로 이어졌어도, 결과가 따로 뽑는 두 묶음의 합과 같으면 올리지 않는다
//      (화면에서 본 실제 모양: {루시, 레베카} + {양양·현령, 레베카, 치사} → {루시, 레베카, 양양·현령, 치사}
//       = 루시·레베카 조합(당시 84) + 양양·현령·치사 조합(92)을 따로 뽑은 것과 같다)
{
  const t = [['L', 'R', 'm0'], ['Y', 'C', 's0'], ['Y', 'R', 'C']];
  const { rows } = findBundles({ teams: t, weights: [84, 92, 79], usesOf: () => 1, off: new Set(['L', 'R', 'Y', 'C']) });
  assert.ok(findRow(rows, ['L', 'R']));
  assert.ok(findRow(rows, ['Y', 'C']));
  assert.equal(findRow(rows, ['L', 'R', 'Y', 'C']), undefined, '따로 뽑은 것과 같은 4명 묶음이 올라옴');
}

// 3) 안 뽑음 캐릭터가 든 묶음은 위쪽(rows)에 없고 "안 뽑음 포함"(skipRows)에만 나온다
{
  const skip = new Set(['린네']);
  const off = ownOnly('에이메스');   // 안 뽑음도 없는 캐릭터로 off 에 들어 있다
  const { rows, skipRows, flat } = findBundles({ teams, weights, usesOf, off, skip });
  assert.ok(rows.length > 0);
  for (const r of rows) assert.ok(!r.pull.includes('린네'), '위쪽에 안 뽑음이 든 묶음: ' + r.pull.join(','));
  assert.ok(skipRows.length > 0, '안 뽑음 포함 묶음이 없음');
  for (const r of skipRows) assert.ok(r.pull.includes('린네'), '안 뽑음이 없는 묶음이 아래쪽에: ' + r.pull.join(','));
  // 에이메스 · 린네 · 모니에(82)를 완성하는 {린네, 모니에}는 아래쪽에 있다(안 뽑음도 가진 것으로 치고 계산)
  const lm = findRow(skipRows, ['린네', '모니에']);
  assert.ok(lm, '{린네, 모니에}가 아래쪽에 없음');
  assert.equal(lm.dScore, 82);
  assert.ok(!flat.includes('린네'), '안 뽑음은 변화 없음 줄에도 넣지 않는다');
}

// 3-1) 사용자 예에서 청초를 안 뽑음으로 두면 4명 묶음 {린네, 모니에, 데니아, 청초}는 아래쪽에만, 같은 값으로 나온다
{
  const skip = new Set(['청초']);
  const off = ownOnly('에이메스');
  const { rows, skipRows } = findBundles({ teams, weights, usesOf, off, skip });
  for (const r of rows) assert.ok(!r.pull.includes('청초'), '위쪽에 청초가 든 묶음: ' + r.pull.join(','));
  const r = findRow(skipRows, ['린네', '모니에', '데니아', '청초']);
  assert.ok(r, '4명 묶음이 아래쪽에 없음');
  assert.equal(r.dScore, 82 + 94);
  assert.equal(r.dCount, 2);
}

// 3-2) 위쪽은 안 뽑음 조합을 아예 빼고 구한 결과와 같다(아래쪽이 생겨도 위쪽은 그대로)
{
  const skip = new Set(['쇄명', '구원', '경연', '루크·헤르센', '갈브레나', '아우구스타']);
  const off = ownOnly('에이메스', '히유키', '카르티시아', '린네', '모니에', '루실라', '수수', '샤콘', '방랑자');
  for (const p of skip) off.add(p);
  const keep = teams.map((t, i) => i).filter((i) => !teams[i].some((n) => skip.has(poolOf(n))));
  const a = findBundles({ teams, weights, usesOf, off, skip });
  const b = findBundles({ teams: keep.map((i) => teams[i]), weights: keep.map((i) => weights[i]), usesOf, off, skip });
  const view = (rows, names) => rows.map((r) => [setKey(r.pull), r.dScore, r.dCount, r.made.map(names).sort().join('/'), r.moved].join(' '));
  assert.deepEqual(view(a.rows, teamName), view(b.rows, (i) => teams[keep[i]].join(' · ')));
  assert.ok(a.skipRows.length > 0);
  assert.equal(b.skipRows.length, 0);
  console.log(`안 뽑음 6명: 위쪽 ${a.rows.length}줄(안 뽑음 조합을 빼고 구한 것과 같음), 안 뽑음 포함 ${a.skipRows.length}줄`);
}

// 4) 줄의 값은 편성 전체를 다시 구한 값과 같고, 1명당 점수 증가가 큰 순(같으면 인원이 적은 순)
{
  const off = ownOnly('에이메스', '청초', '모니에', '쇄명', '여우의 별자리', '파수인', '유노');
  const slots = teams.map((t) => t.map((n) => [n]));
  const now = solve(slots, usesOf, off, weights);
  const { rows, flat } = findBundles({ teams, weights, usesOf, off, now });
  for (const r of rows) {
    const ex = new Set(off);
    for (const p of r.pull) ex.delete(p);
    const s = solve(slots, usesOf, ex, weights);
    assert.equal(r.dScore, s.score - now.score);
    assert.equal(r.dCount, s.count - now.count);
    assert.ok(r.dScore > 0);
    assert.ok(r.made.length > 0);
    for (const i of r.made) {
      assert.ok(s.picks[i] && !now.picks[i]);
      assert.ok(s.picks[i].some((n) => r.pull.includes(poolOf(n))), '완성되는 조합에 뽑은 캐릭터가 없음');
    }
    const fresh = s.picks.filter((p, i) => p && !now.picks[i]).length;
    assert.equal(r.made.length + r.moved, fresh);
  }
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    assert.ok(a.dScore / a.size > b.dScore / b.size || (a.dScore / a.size === b.dScore / b.size && a.size <= b.size), '순서');
  }
  // 변화 없음 줄: 어느 줄에도 없는 없는 캐릭터
  const inRows = new Set(rows.flatMap((r) => r.pull));
  for (const p of flat) assert.ok(off.has(p) && !inRows.has(p));
  for (const p of off) assert.ok(inRows.has(p) || flat.includes(p));
}

// 4-1) 안 뽑음 포함 묶음도 값은 편성 전체를 다시 구한 값(안 뽑음도 가진 것으로 침)이고, 순서도 같은 규칙
{
  const skip = new Set(['경연', '구원', '쇄명']);
  const off = ownOnly('에이메스', '청초', '모니에', '여우의 별자리', '파수인', '유노');
  for (const p of skip) off.add(p);
  const slots = teams.map((t) => t.map((n) => [n]));
  const now = solve(slots, usesOf, off, weights);
  const { rows, skipRows, flat } = findBundles({ teams, weights, usesOf, off, skip, now });
  assert.ok(skipRows.length > 0);
  for (const r of rows) assert.ok(!r.pull.some((p) => skip.has(p)));
  for (const r of skipRows) {
    assert.ok(r.pull.some((p) => skip.has(p)));
    const ex = new Set(off);
    for (const p of r.pull) ex.delete(p);
    const s = solve(slots, usesOf, ex, weights);
    assert.equal(r.dScore, s.score - now.score);
    assert.equal(r.dCount, s.count - now.count);
    assert.ok(r.dScore > 0 && r.size <= 4);
    for (const i of r.made) assert.ok(s.picks[i] && !now.picks[i] && s.picks[i].some((n) => r.pull.includes(poolOf(n))));
  }
  for (let i = 1; i < skipRows.length; i++) {
    const a = skipRows[i - 1], b = skipRows[i];
    assert.ok(a.dScore / a.size > b.dScore / b.size || (a.dScore / a.size === b.dScore / b.size && a.size <= b.size), '아래쪽 순서');
  }
  // 변화 없음 줄: 위·아래 어느 줄에도 없는 없는 캐릭터(안 뽑음 제외)
  const inRows = new Set([...rows, ...skipRows].flatMap((r) => r.pull));
  for (const p of flat) assert.ok(off.has(p) && !skip.has(p) && !inRows.has(p));
  for (const p of off) assert.ok(skip.has(p) || inRows.has(p) || flat.includes(p));
}

// 5) 캐릭터를 공유하지 않아도 같이 뽑아야 오르는 경우는 올린다
//    Z(이미 완성, 100점)가 R1·R2 를 쓰는데, X(a 필요)는 R1, Y(b 필요)는 R2 를 쓴다.
//    a 만 / b 만 뽑으면 Z 를 깨는 게 손해라 0, 둘 다 뽑으면 X + Y = 120 > 100
{
  const t = [['z', 'r1', 'r2'], ['x', 'r1', 'a'], ['y', 'r2', 'b']];
  const w = [100, 60, 60];
  const { rows } = findBundles({ teams: t, weights: w, usesOf: () => 1, off: new Set(['a', 'b']) });
  assert.equal(findRow(rows, ['a']), undefined);
  assert.equal(findRow(rows, ['b']), undefined);
  const r = findRow(rows, ['a', 'b']);
  assert.ok(r, '같이 뽑아야 오르는 묶음이 없음');
  assert.equal(r.dScore, 20);
}

// 6) 캐릭터를 공유하는데 합쳐도 한쪽보다 나아지지 않으면 올리지 않는다
//    {p, q} 와 {q, r} 은 q 를 다투는데 q 는 1회뿐이라 합쳐도 큰 쪽과 같다
{
  const t = [['m1', 'p', 'q'], ['m2', 'q', 'r']];
  const { rows } = findBundles({ teams: t, weights: [80, 70], usesOf: () => 1, off: new Set(['p', 'q', 'r']) });
  assert.ok(findRow(rows, ['p', 'q']));
  assert.ok(findRow(rows, ['q', 'r']));
  assert.equal(findRow(rows, ['p', 'q', 'r']), undefined);
}

// 7) 전원 보유면 묶음이 없고, 전원 없음이면 근삿값 없이 끝난다
{
  const none = findBundles({ teams, weights, usesOf, off: new Set() });
  assert.equal(none.rows.length + none.skipRows.length, 0);
  const all = findBundles({ teams, weights, usesOf, off: new Set(pools), skip: new Set(['쇄명', '구원', '경연', '루크·헤르센', '갈브레나', '아우구스타']) });
  assert.equal(all.approx, false);
  assert.ok([...all.rows, ...all.skipRows].every((r) => r.size <= 4));
}


// 8) 나눠 하는 계산(bundleSteps)도 한 번에 한 계산과 같은 값을 낸다
{
  const off = new Set(['쇄명', '청초', '데니아', '루시', '레베카', '시그리카', '릴리', '경연']);
  const args = { teams, weights, usesOf, off, skip: new Set(['경연']) };
  const it = bundleSteps(args);
  let r;
  let steps = 0;
  do { r = it.next(); steps++; } while (!r.done);
  assert.ok(steps > 1, '나눠지지 않음');
  const once = findBundles(args);
  assert.deepEqual(JSON.stringify(r.value.rows), JSON.stringify(once.rows));
  assert.deepEqual(JSON.stringify(r.value.skipRows), JSON.stringify(once.skipRows));
  assert.ok(once.skipRows.length > 0);
}

// 뽑을 예정: 줄의 캐릭터 일부를 가진 것으로 친 뒤 같은 줄의 값을 다시 구한다
//   사용자 예: 청초 + 모니에 줄에서 청초만 예정으로 넣으면 남은 모니에 한 명의 값이 나온다
{
  const { rescoreSteps } = await import('./bundles.js');
  const run = (args) => { const it = rescoreSteps(args); for (;;) { const r = it.next(); if (r.done) return r.value; } };
  const off = ownOnly('여우의 별자리', '양양·현령', '히유키', '루미', '치샤', '방랑자', '루실라', '린네', '연무', '단근',
    '모르테피', '알토', '산화', '양양', '수수', '복링', '치사', '파수인', '유호', '감심', '벨리나', '설지', '도기',
    '카카루', '능양', '앙코');
  const { rows } = findBundles({ teams, weights, usesOf, off });
  const row = findRow(rows, ['청초', '모니에']);
  assert.ok(row, '청초 + 모니에 줄이 없음');
  // 줄의 값과 다시 구한 값이 같다(아무것도 넣지 않았을 때)
  const same = run({ teams, weights, usesOf, off, rows: [row] }).rows[0];
  assert.equal(same.dScore, row.dScore);
  assert.equal(same.done, false);
  assert.deepEqual(same.rem.sort(), ['모니에', '청초'].sort());
  // 청초를 예정으로 넣으면 남은 것은 모니에, 값은 모니에 한 명을 더 뽑았을 때
  const off2 = new Set(off); off2.delete('청초');
  const after = run({ teams, weights, usesOf, off: off2, rows: [row] }).rows[0];
  assert.deepEqual(after.rem, ['모니에']);
  const base = solve(teams.map((t) => t.map((n) => [n])), usesOf, off2, weights);
  const off3 = new Set(off2); off3.delete('모니에');
  const full = solve(teams.map((t) => t.map((n) => [n])), usesOf, off3, weights);
  assert.equal(after.dScore, full.score - base.score);
  // 둘 다 넣으면 끝난 줄
  const done = run({ teams, weights, usesOf, off: off3, rows: [row] }).rows[0];
  assert.equal(done.done, true);
  assert.deepEqual(done.rem, []);
  console.log(`뽑을 예정: 청초 + 모니에 ${signedN(row.dScore)} → 청초 넣은 뒤 모니에 ${signedN(after.dScore)}`);
}
function signedN(n) { return (n > 0 ? '+' : '') + n; }

console.log('묶음 시험 통과');

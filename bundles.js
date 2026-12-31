// 없는 캐릭터 묶음: 같이 뽑으면 조합이 완성되는 캐릭터 묶음과 그 값.
// 화면 코드와 떼어 두어 시험할 수 있게 한다(test-bundles.mjs).
import { solve, bestScore, poolOf } from './solver.js';

const keyOf = (set) => [...set].sort().join('|');

// 모든 나눔(두 덩이 이상). 4명까지라 많아야 14가지.
function splits(arr) {
  const out = [];
  const walk = (i, blocks) => {
    if (i === arr.length) { if (blocks.length > 1) out.push(blocks.map((b) => b.slice())); return; }
    for (const b of blocks) { b.push(arr[i]); walk(i + 1, blocks); b.pop(); }
    blocks.push([arr[i]]);
    walk(i + 1, blocks);
    blocks.pop();
  };
  walk(0, []);
  return out;
}

// teams:   조합 [[메인, 서브, 서폿], ...] (이름)
// weights: 조합마다의 점수
// usesOf:  캐릭터(pool) → 쓸 수 있는 횟수
// off:     지금 없는 캐릭터(pool, 안 뽑음 포함). skip: 안 뽑음(pool)
// now:     지금 편성(solve 결과). 없으면 여기서 구한다.
// 돌려주는 값:
//   rows: [{ pull: [pool...], size, dScore, dCount, made: [조합 번호...], moved }] 안 뽑음이 없는 묶음
//         made:  새로 편성에 드는 조합 가운데 뽑은 캐릭터가 든 것(그 묶음이 완성하는 조합)
//         moved: 그 밖에 편성이 다시 짜이며 새로 드는 조합 수
//         1명당 점수 증가가 큰 순, 같으면 인원이 적은 순
//   skipRows: 안 뽑음 캐릭터가 한 명이라도 든 묶음(같은 규칙, 같은 순서). 안 뽑음도 가진 것으로 치고 계산한다.
//   flat: 어느 묶음에도 들지 않은 없는 캐릭터(안 뽑음 제외)
//   approx: 계산 한도에 걸린 적이 있으면 true
export function findBundles(args) {
  const it = bundleSteps(args);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

// 같은 계산을 조금씩 나눠 한다(화면은 사이사이 클릭을 받을 수 있다). 다 끝나면 findBundles 와 같은 값을 돌려준다.
export function* bundleSteps({ teams, weights, usesOf, off, skip = new Set(), now = null, budget = 200000 }) {
  const slots = teams.map((t) => t.map((n) => [n]));
  let approx = false;
  const cur = now || solve(slots, usesOf, off, weights, budget);
  approx = approx || cur.approx;
  const offWithout = (set) => {
    const ex = new Set(off);
    for (const p of set) ex.delete(p);
    return ex;
  };

  // 1) 기본 묶음: 조합 하나를 완성하는 데 모자란 캐릭터들(1~3명).
  //    안 뽑음이 든 조합도 만들되, 그 묶음은 아래쪽(skipRows)으로 따로 모은다.
  const base = new Map();
  for (const t of teams) {
    const pools = t.map(poolOf);
    const lack = [...new Set(pools.filter((p) => off.has(p)))];
    if (!lack.length) continue;
    const set = new Set(lack);
    base.set(keyOf(set), set);
  }

  // 2) 묶음을 가진 것으로 쳤을 때의 가장 큰 점수. floor 보다 큰지만 빠르게 본다.
  const exact = new Map();    // 묶음 → 가장 큰 점수
  const atMost = new Map();   // 묶음 → 이 값 이하인 것이 확인됨
  const bestAbove = (set, floor) => {
    const k = keyOf(set);
    if (exact.has(k)) return exact.get(k) > floor ? exact.get(k) : null;
    if (atMost.has(k) && atMost.get(k) <= floor) return null;
    const r = bestScore(slots, usesOf, offWithout(set), weights, floor, budget);
    approx = approx || r.approx;
    if (r.score !== null) { exact.set(k, r.score); return r.score; }
    atMost.set(k, Math.min(atMost.get(k) ?? Infinity, floor));
    return null;
  };
  const gainOf = (set) => {
    const s = bestAbove(set, cur.score);
    return s === null ? 0 : s - cur.score;
  };
  const bases = [];
  for (const set of base.values()) {
    bases.push({ set, gain: gainOf(set) });
    yield;
  }

  // 3) 올릴 묶음: 점수가 오르는 기본 묶음 + 조건을 채우는 합친 묶음(4명까지)
  //    캐릭터를 공유하면: 합친 묶음의 점수 증가 > 두 묶음 각각
  //    공유하지 않으면:   합친 묶음의 점수 증가 > 두 묶음의 합
  const cand = new Map();
  for (const b of bases) if (b.gain > 0) cand.set(keyOf(b.set), b.set);
  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const A = bases[i];
      const B = bases[j];
      const U = new Set([...A.set, ...B.set]);
      // 한쪽이 다른 쪽을 품으면 합친 묶음이 아니다
      if (U.size > 4 || U.size === A.set.size || U.size === B.set.size) continue;
      const k = keyOf(U);
      if (cand.has(k)) continue;
      const shared = A.set.size + B.set.size > U.size;
      const need = shared ? Math.max(A.gain, B.gain) : A.gain + B.gain;
      if (bestAbove(U, cur.score + need) !== null) cand.set(k, U);
      yield;
    }
  }

  // 3-1) 여러 명 묶음은 따로 뽑는 어떤 나눔보다도 나을 때만 올린다
  //      (예: A+B 를 같이 뽑은 값이 A 따로 + B 따로와 같으면 두 줄을 더한 것일 뿐이다)
  for (const [k, set] of cand) {
    if (set.size < 2) continue;
    const g = gainOf(set);
    for (const parts of splits([...set])) {
      let sum = 0;
      for (const part of parts) sum += gainOf(new Set(part));
      if (sum >= g) { cand.delete(k); break; }
    }
    yield;
  }

  // 4) 올릴 묶음마다 편성 전체를 다시 구해 점수·팀 증가와 새로 완성되는 조합을 얻는다
  const rows = [];
  const skipRows = [];
  for (const set of cand.values()) {
    const r = solve(slots, usesOf, offWithout(set), weights, budget);
    approx = approx || r.approx;
    const dScore = r.score - cur.score;
    if (dScore <= 0) { yield; continue; }
    const made = [];
    let moved = 0;
    r.picks.forEach((p, i) => {
      if (!p || cur.picks[i]) return;
      if (p.some((n) => set.has(poolOf(n)))) made.push(i); else moved++;
    });
    const row = { pull: [...set], size: set.size, dScore, dCount: r.count - cur.count, made, moved };
    ([...set].some((p) => skip.has(p)) ? skipRows : rows).push(row);
    yield;
  }
  const order = (a, b) => b.dScore / b.size - a.dScore / a.size || a.size - b.size || b.dScore - a.dScore
    || keyOf(a.pull).localeCompare(keyOf(b.pull), 'ko');
  rows.sort(order);
  skipRows.sort(order);

  const inRows = new Set([...rows, ...skipRows].flatMap((r) => r.pull));
  const flat = [...off].filter((p) => !skip.has(p) && !inRows.has(p));
  return { rows, skipRows, flat, approx, now: cur };
}

// 이미 보여 준 줄의 값을 지금 상태로 다시 구한다(줄과 순서는 그대로).
// 줄의 캐릭터 가운데 일부를 뽑을 예정으로 넣은 뒤에도 보던 줄이 제자리에 남게 할 때 쓴다.
// rows: [{ pull, ... }]. 돌려주는 줄에는 아래가 더 붙는다.
//   rem:  아직 없는 캐릭터(pull 가운데 off 에 남은 것)
//   done: rem 이 비었으면 true(줄의 캐릭터를 모두 가진 것으로 친다)
//   dScore · dCount · made · moved: rem 을 뽑았을 때의 값(findBundles 와 같은 뜻)
export function* rescoreSteps({ teams, weights, usesOf, off, now = null, rows, budget = 200000 }) {
  const slots = teams.map((t) => t.map((n) => [n]));
  const cur = now || solve(slots, usesOf, off, weights, budget);
  let approx = !!cur.approx;
  const out = [];
  for (const row of rows) {
    const rem = row.pull.filter((p) => off.has(p));
    if (!rem.length) {
      out.push({ ...row, rem, done: true, dScore: 0, dCount: 0, made: [], moved: 0 });
      yield;
      continue;
    }
    const ex = new Set(off);
    for (const p of rem) ex.delete(p);
    const r = solve(slots, usesOf, ex, weights, budget);
    approx = approx || r.approx;
    const rs = new Set(rem);
    const made = [];
    let moved = 0;
    r.picks.forEach((p, i) => {
      if (!p || cur.picks[i]) return;
      if (p.some((n) => rs.has(poolOf(n)))) made.push(i); else moved++;
    });
    out.push({ ...row, rem, done: false, dScore: r.score - cur.score, dCount: r.count - cur.count, made, moved });
    yield;
  }
  return { rows: out, approx };
}

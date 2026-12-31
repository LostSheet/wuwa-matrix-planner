// 조합 계산.
// teams: [[자리1 후보들], [자리2 후보들], [자리3 후보들]] 의 배열. 위쪽이 높은 티어.
// usesOf(pool): 그 캐릭터를 쓸 수 있는 횟수.
// excluded: 제외한 캐릭터(pool) Set.
// weights: 조합마다의 점수(티어 점수). 없으면 전부 1점 = 팀 수가 가장 많은 답.
// 답을 고르는 순서: 점수 합이 큰 쪽 → 위쪽 조합을 완성한 쪽 → 앞에 적은 후보를 쓴 쪽.
// floor 를 주면 가장 큰 점수만 구한다: floor 보다 크면 그 점수, 아니면 null(그만큼 빠르다).

// 방랑자는 속성이 달라도 횟수를 같이 쓴다.
export function poolOf(name) {
  return name.startsWith('방랑자') ? '방랑자' : name;
}

export function solve(teams, usesOf, excluded, weights = null, budget = 300000, floor = null) {
  const n = teams.length;
  const w = teams.map((_, i) => Math.max(0, Number(weights ? weights[i] : 1) || 0));
  const pools = [];
  const index = new Map();
  const pid = (name) => {
    const p = poolOf(name);
    if (!index.has(p)) { index.set(p, pools.length); pools.push(p); }
    return index.get(p);
  };

  // 팀마다 가능한 채우기 방법(앞 후보 우선 순서)
  const opts = teams.map((slots) => {
    if (slots.length !== 3 || slots.some((s) => s.length === 0)) return [];
    const out = [];
    const walk = (k, chosen) => {
      if (k === slots.length) { out.push(chosen.slice()); return; }
      for (const name of slots[k]) {
        const p = pid(name);
        if (excluded.has(pools[p])) continue;
        if (chosen.some((c) => c.p === p)) continue;
        chosen.push({ name, p });
        walk(k + 1, chosen);
        chosen.pop();
      }
    };
    walk(0, []);
    return out;
  });
  // 자리별 후보(중복 없이)
  const slotPools = opts.map((os) => [0, 1, 2].map((k) => [...new Set(os.map((o) => o[k].p))]));

  const rem = pools.map((p) => Math.max(0, usesOf(p) | 0));
  let nodes = 0;
  let approx = false;

  const fits = (o) => {
    for (const c of o) if (rem[c.p] < 1) return false;
    return true;
  };
  const take = (o) => { for (const c of o) rem[c.p]--; };
  const giveBack = (o) => { for (const c of o) rem[c.p]++; };

  // 지금 순서(order)에서 pos 뒤에 남은 조합으로 더 얻을 수 있는 점수의 상한.
  // (1) 자리마다 남은 횟수의 합으로 더 만들 수 있는 팀 수의 상한 k 를 구한다.
  // (2) 어느 한 자리를 같은 캐릭터 하나로만 채우는 조합들은 그 캐릭터의 남은 횟수만큼만 고를 수 있다.
  //     자리마다 이 제한을 지키며 점수 높은 조합부터 k 개까지 더하고, 세 자리 값 가운데 가장 작은 것을 쓴다.
  const byW = [...Array(n).keys()].sort((a, b) => w[b] - w[a] || a - b);
  const only = slotPools.map((sp) => sp.map((ps) => (ps.length === 1 ? ps[0] : -1)));
  const posOf = new Int32Array(n);
  const setOrder = (order) => {
    posOf.fill(-1);
    order.forEach((i, q) => { posOf[i] = q; });
  };
  const mark = new Int32Array(pools.length * 3);
  const cnt = new Int32Array(pools.length);
  const cntStamp = new Int32Array(pools.length);
  let stamp = 0;
  let cstamp = 0;
  const alive = [];
  const shares = [];
  const touched = [];
  const top1 = new Float64Array(pools.length);
  const top2 = new Float64Array(pools.length);
  const topStamp = new Int32Array(pools.length);
  const upper = (pos) => {
    stamp++;
    alive.length = 0;
    let c0 = 0, c1 = 0, c2 = 0;
    for (const i of byW) {
      if (posOf[i] < pos) continue;
      const sp = slotPools[i];
      let ok = sp[0].length > 0;
      for (let k = 0; k < 3 && ok; k++) {
        let any = false;
        for (const p of sp[k]) if (rem[p] > 0) { any = true; break; }
        ok = any;
      }
      if (!ok) continue;
      alive.push(i);
      for (let k = 0; k < 3; k++) {
        for (const p of sp[k]) {
          if (mark[p * 3 + k] !== stamp) {
            mark[p * 3 + k] = stamp;
            if (k === 0) c0 += rem[p]; else if (k === 1) c1 += rem[p]; else c2 += rem[p];
          }
        }
      }
    }
    const k = Math.min(alive.length, c0, c1, c2);
    if (k <= 0) return 0;
    let best = Infinity;
    for (let s = 0; s < 3; s++) {
      cstamp++;
      let sum = 0;
      let taken = 0;
      for (const i of alive) {
        const p = only[i][s];
        if (p >= 0) {
          if (cntStamp[p] !== cstamp) { cntStamp[p] = cstamp; cnt[p] = 0; }
          if (cnt[p] >= rem[p]) continue;
          cnt[p]++;
        }
        sum += w[i];
        if (++taken === k) break;
      }
      if (sum < best) best = sum;
    }
    // (3) 조합 점수를 그 조합의 "모자라는" 캐릭터(남은 횟수보다 찾는 조합이 많은 캐릭터)에게 나눠 준다고 치면,
    //     캐릭터마다 남은 횟수만큼의 몫만 받을 수 있다. 모자라는 캐릭터가 없는 조합은 점수를 다 센다.
    //     캐릭터별로 받을 수 있는 몫을 다 더한 값도 상한이다.
    cstamp++;
    for (const i of alive) {
      for (let s = 0; s < 3; s++) {
        const p = only[i][s];
        if (p < 0) continue;
        if (cntStamp[p] !== cstamp) { cntStamp[p] = cstamp; cnt[p] = 0; }
        cnt[p]++;
      }
    }
    // 캐릭터마다 받은 몫 가운데 큰 것부터 남은 횟수만큼만 센다(대개 1~2회라 위의 두 개만 기억한다).
    let split = 0;
    touched.length = 0;
    shares.length = 0;
    for (const i of alive) {
      let c = 0;
      for (let s = 0; s < 3; s++) { const p = only[i][s]; if (p >= 0 && cnt[p] > rem[p]) c++; }
      if (c === 0) { split += w[i]; continue; }
      const part = w[i] / c;
      for (let s = 0; s < 3; s++) {
        const p = only[i][s];
        if (p < 0 || cnt[p] <= rem[p]) continue;
        if (rem[p] > 2) { shares.push(part, p); continue; }
        if (topStamp[p] !== cstamp) { topStamp[p] = cstamp; top1[p] = -1; top2[p] = -1; touched.push(p); }
        if (part > top1[p]) { top2[p] = top1[p]; top1[p] = part; } else if (part > top2[p]) top2[p] = part;
      }
    }
    for (const p of touched) {
      if (top1[p] > 0) split += top1[p];
      if (rem[p] === 2 && top2[p] > 0) split += top2[p];
    }
    if (shares.length) {
      const idx = [];
      for (let q = 0; q < shares.length; q += 2) idx.push(q);
      idx.sort((a, b) => shares[b] - shares[a]);
      const used2 = new Map();
      for (const q of idx) {
        const p = shares[q + 1];
        const u = used2.get(p) || 0;
        if (u >= rem[p]) continue;
        used2.set(p, u + 1);
        split += shares[q];
      }
    }
    if (split < best) best = split;
    return best;
  };

  // 1) 얻을 수 있는 가장 큰 점수
  const maximize = () => {
    const order = [];
    for (let i = 0; i < n; i++) if (opts[i].length) order.push(i);
    // 점수 높은 조합부터 넣어 봐야 좋은 답을 빨리 찾는다
    order.sort((a, b) => w[b] - w[a] || a - b);
    setOrder(order);
    const cur = new Array(n).fill(-1);
    let best = floor === null ? -1 : floor;
    let found = false;
    let bestAssign = cur.slice();
    const dfs = (pos, score) => {
      if (score > best) { best = score; found = true; bestAssign = cur.slice(); }
      if (pos === order.length) return;
      if (++nodes > budget) { approx = true; return; }
      if (score + upper(pos) <= best) return;
      const i = order[pos];
      for (let k = 0; k < opts[i].length; k++) {
        const o = opts[i][k];
        if (!fits(o)) continue;
        take(o); cur[i] = k;
        dfs(pos + 1, score + w[i]);
        giveBack(o); cur[i] = -1;
        if (approx) return;
      }
      dfs(pos + 1, score);
    };
    dfs(0, 0);
    return { best: Math.max(best, 0), assign: bestAssign, found };
  };

  // 2) 정해 둔 조건(fixed)을 지키면서 target 점 이상을 얻을 수 있는가
  // fixed[i]: undefined 자유, -1 빼기, 'in' 넣기(후보는 아무거나), 숫자 = 그 채우기 방법으로 넣기
  const search = (fixed, target) => {
    const forced = [];
    const free = [];
    for (let i = 0; i < n; i++) {
      if (fixed[i] === -1 || !opts[i].length) {
        if (fixed[i] !== undefined && fixed[i] !== -1) return null;
        continue;
      }
      (fixed[i] === undefined ? free : forced).push(i);
    }
    free.sort((a, b) => w[b] - w[a] || a - b);
    const order = forced.concat(free);
    setOrder(order);
    const cur = new Array(n).fill(-1);
    const dfs = (pos, score) => {
      if (pos >= forced.length && score >= target) return true;
      if (pos === order.length) return false;
      if (++nodes > budget) { approx = true; return false; }
      if (score + upper(pos) < target) return false;
      const i = order[pos];
      const f = fixed[i];
      const lo = typeof f === 'number' ? f : 0;
      const hi = typeof f === 'number' ? f + 1 : opts[i].length;
      for (let k = lo; k < hi; k++) {
        const o = opts[i][k];
        if (!fits(o)) continue;
        take(o); cur[i] = k;
        const ok = dfs(pos + 1, score + w[i]);
        giveBack(o);
        if (ok) return true;
        cur[i] = -1;
        if (approx) return false;
      }
      if (f === undefined) return dfs(pos + 1, score);
      return false;
    };
    return dfs(0, 0) ? cur : null;
  };

  const m = maximize();
  if (floor !== null) return { score: m.found ? m.best : null, approx, nodes };
  const target = m.best;
  let sol = m.assign;

  // 위쪽 조합부터 넣을 수 있는지 차례로 확정
  const fixed = new Array(n).fill(undefined);
  for (let i = 0; i < n; i++) {
    if (sol[i] >= 0) { fixed[i] = 'in'; continue; }
    if (!opts[i].length) { fixed[i] = -1; continue; }
    fixed[i] = 'in';
    const found = search(fixed, target);
    if (found) sol = found; else fixed[i] = -1;
  }
  // 넣기로 한 조합마다 앞 후보부터 확정
  for (let i = 0; i < n; i++) {
    if (fixed[i] !== 'in') continue;
    let chosen = sol[i];
    for (let k = 0; k < sol[i]; k++) {
      fixed[i] = k;
      const found = search(fixed, target);
      if (found) { sol = found; chosen = k; break; }
    }
    fixed[i] = chosen;
  }

  const picks = [];
  const used = {};
  const usedBy = {};
  let count = 0;
  let score = 0;
  for (let i = 0; i < n; i++) {
    const k = fixed[i];
    if (typeof k !== 'number' || k < 0) { picks.push(null); continue; }
    const o = opts[i][k];
    picks.push(o.map((c) => c.name));
    count++;
    score += w[i];
    for (const c of o) {
      const p = pools[c.p];
      used[p] = (used[p] || 0) + 1;
      (usedBy[p] = usedBy[p] || []).push(i);
    }
  }
  return { count, score, picks, used, usedBy, approx, nodes };
}

// 가장 큰 점수가 floor 보다 크면 그 점수, 아니면 null. 편성(누가 어디에)은 구하지 않는다.
export function bestScore(teams, usesOf, excluded, weights, floor, budget = 300000) {
  return solve(teams, usesOf, excluded, weights, budget, floor);
}

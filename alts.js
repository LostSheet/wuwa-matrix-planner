// 편성 줄을 펼쳤을 때 보여 주는 "같은 메인 딜러의 조합"과 그 상태.
// 화면 코드와 떼어 두어 시험할 수 있게 한다(test-alts.mjs).
import { poolOf } from './solver.js';

// teams:   조합 { t: [메인, 서브, 서폿], w, off?: 안 씀 } (화면의 조합 목록 순서 = 점수 높은 순)
// res:     지금 편성(solve 결과. 번호는 teams 와 같다)
// usesOf:  캐릭터(pool) → 쓸 수 있는 횟수
// lacking: 없는 캐릭터(pool, 안 뽑음 포함). skip: 그중 안 뽑음
// main:    펼친 메인 딜러(pool). open: 펼친 편성 줄의 조합 번호(그 딜러에게 팀이 없으면 -1)
// 돌려주는 줄: { i: 조합 번호, st, lack, skip, busy }
//   st: 'off'  안 씀
//       'cur'  편성 중
//       'no'   없는 캐릭터가 있음(lack: 없음, skip: 안 뽑음)
//       'busy' 다른 팀이 횟수를 다 씀(busy: [{ p, by: [그 팀의 메인...] }])
//       'ok'   바꿔 넣을 수 있음. 펼친 줄이 쓰는 캐릭터는 그 줄이 비켜 준다고 보고 센다.
export function altRows({ teams, res, usesOf, lacking, skip = new Set(), main, open = -1 }) {
  const out = [];
  teams.forEach((x, i) => {
    if (poolOf(x.t[0]) !== main) return;
    const row = { i, st: 'ok', lack: [], skip: [], busy: [] };
    out.push(row);
    if (x.off) { row.st = 'off'; return; }
    if (res.picks[i]) { row.st = 'cur'; return; }
    const pools = [...new Set(x.t.map(poolOf))];
    for (const p of pools) if (lacking.has(p)) (skip.has(p) ? row.skip : row.lack).push(p);
    if (row.lack.length || row.skip.length) { row.st = 'no'; return; }
    for (const p of pools) {
      const by = (res.usedBy[p] || []).filter((j) => j !== open);
      if (by.length >= usesOf(p)) row.busy.push({ p, by: by.map((j) => poolOf(teams[j].t[0])) });
    }
    if (row.busy.length) row.st = 'busy';
  });
  return out;
}

import assert from 'node:assert/strict';
import { altRows } from './alts.js';
import { solve, poolOf } from './solver.js';
import { findBundles } from './bundles.js';
import { DEFAULT_TEAMS, BOARD } from './data.js';

// 사용자 예(12/13 캡처): 여우의 별자리 · 방랑자 · 파수인 66 이 편성에 든 상태. 그때처럼 루실라 2회.
const own = ['여우의 별자리', '양양·현령', '히유키', '루미', '카카루', '치샤', '방랑자', '루실라', '린네', '양양', '연무', '단근',
  '모르테피', '알토', '산화', '수수', '복링', '치사', '파수인', '유호', '감심', '벨리나', '설지', '도기'];
const all = [...new Set([...BOARD.main, ...BOARD.sub, ...BOARD.sup].map(poolOf))];
const lacking = new Set(all.filter((p) => !own.includes(p)));
const two = new Set(['설지', '복링', '파수인', '벨리나', '모니에', '수수', '릴리', '루실라']);
const usesOf = (p) => (two.has(p) ? 2 : 1);
const run = (edit = () => {}, skip = new Set()) => {
  const teams = DEFAULT_TEAMS.map(([a, b, c, w]) => ({ t: [a, b, c], w }));
  const find = (...n) => teams.find((x) => x.t.map(poolOf).join('|') === n.join('|'));
  edit(find);
  teams.sort((a, b) => b.w - a.w);
  const res = solve(teams.map((x) => (x.off ? [[], [], []] : x.t.map((n) => [n]))), usesOf, lacking, teams.map((x) => x.w));
  const open = teams.findIndex((x, i) => res.picks[i] && x.t[0] === '여우의 별자리');
  const rows = altRows({ teams, res, usesOf, lacking, skip, main: '여우의 별자리', open });
  return { teams, res, rows, row: (...n) => rows.find((r) => teams[r.i].t.slice(1).map(poolOf).join('|') === n.join('|')) };
};

// 1) 처음: 파수인 버전이 편성, 복링 버전은 바꿔 넣을 수 있음
{
  const r = run();
  assert.equal(r.rows.length, DEFAULT_TEAMS.filter((x) => x[0] === '여우의 별자리').length);
  assert.equal(r.row('방랑자', '파수인').st, 'cur');
  assert.equal(r.row('방랑자', '복링').st, 'ok');
  assert.deepEqual(r.row('쇄명', '릴리').lack, ['쇄명', '릴리']);
  assert.equal(r.row('쇄명', '파수인').st, 'no');
  const susu = r.row('방랑자', '수수');
  assert.equal(susu.st, 'busy');
  assert.deepEqual(susu.busy, [{ p: '수수', by: ['양양·현령', '히유키'] }]);
  assert.deepEqual(r.row('방랑자', '치사').busy, [{ p: '치사', by: ['양양·현령'] }]);
}

// 2) 복링 점수를 67로 고치면 편성이 복링으로
{
  const r = run((find) => { find('여우의 별자리', '방랑자', '복링').w = 67; });
  assert.equal(r.row('방랑자', '복링').st, 'cur');
  assert.equal(r.row('방랑자', '파수인').st, 'ok');
}

// 3) 파수인 버전을 안 씀으로 끄면 그 조합 없이 가장 높은 편성을 다시 짠다.
//    이 상태에서는 복링(전체 247)보다 양양·현령이 린네로 바뀌고 여우의 별자리가 수수를 쓰는 편성(248)이 높다.
{
  const r = run((find) => { find('여우의 별자리', '방랑자', '파수인').off = true; });
  assert.equal(r.row('방랑자', '파수인').st, 'off');
  assert.equal(r.row('방랑자', '수수').st, 'cur');
  assert.equal(r.row('방랑자', '복링').st, 'ok');
  assert.equal(r.res.score, 248);
}

// 4) 안 뽑음은 없는 캐릭터와 따로
{
  const r = run(() => {}, new Set(['쇄명']));
  assert.deepEqual(r.row('쇄명', '릴리').skip, ['쇄명']);
  assert.deepEqual(r.row('쇄명', '릴리').lack, ['릴리']);
}

// 5) 안 씀인 조합은 묶음 추천에도 나오지 않는다(화면은 안 씀을 뺀 목록으로 묶음을 구한다)
{
  const teams = DEFAULT_TEAMS.map((x) => x.slice(0, 3)).filter((t) => t.join('|') !== '시그리카|루실라|파수인');
  const weights = DEFAULT_TEAMS.filter((x) => x.slice(0, 3).join('|') !== '시그리카|루실라|파수인').map((x) => x[3]);
  const { rows } = findBundles({ teams, weights, usesOf, off: lacking });
  assert.ok(rows.every((r) => r.made.every((i) => teams[i].join('|') !== '시그리카|루실라|파수인')));
}

console.log('같은 딜러 조합 시험 통과');

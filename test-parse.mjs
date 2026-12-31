import assert from 'node:assert/strict';
import { parseLine, lineOf, canon } from './parse.js';

const P = (t) => parseLine(t).slots;
assert.deepEqual(P('루크 헤르센   린네/데니아   모니에'), [['루크·헤르센'], ['린네', '데니아'], ['모니에']]);
assert.deepEqual(P('루크헤르센 린네 모니에'), [['루크·헤르센'], ['린네'], ['모니에']]);
assert.deepEqual(P('루크 린네 모니에'), [['루크·헤르센'], ['린네'], ['모니에']]);
assert.deepEqual(P('여우의 별자리 방랑자·전도 치사/수수/복링'), [['여우의 별자리'], ['방랑자·전도'], ['치사', '수수', '복링']]);
assert.deepEqual(P('여우의별자리 방랑자 전도 치사-수수-복링'), [['여우의 별자리'], ['방랑자·전도'], ['치사', '수수', '복링']]);
assert.deepEqual(P('여별 전랑자 치사 / 수수'), [['여우의 별자리'], ['방랑자·전도'], ['치사', '수수']]);
assert.deepEqual(P('에이메스 데니아 치사(수수)'), [['에이메스'], ['데니아'], ['치사', '수수']]);
assert.deepEqual(P('에이메스 데니아 치사 혹은 수수'), [['에이메스'], ['데니아'], ['치사', '수수']]);
assert.deepEqual(P('양양 현령 치사 수수'), [['양양·현령'], ['치사'], ['수수']]);
assert.deepEqual(P('양양ㆍ현령, 양양 치사 수수'), [['양양·현령', '양양'], ['치사'], ['수수']]);
assert.deepEqual(P('  조화딜러   안나   루시엘/모니에 '), [['조화딜러'], ['안나'], ['루시엘', '모니에']]);
assert.deepEqual(P('조화도 유지 딜러 안나 루시엘'), [['조화도 유지 딜러'], ['안나'], ['루시엘']]);
assert.deepEqual(P('여별 방랑자 수수'), [['여우의 별자리'], ['방랑자'], ['수수']]);
assert.equal(P('시그리카 구원'), null);
assert.equal(parseLine('시그리카 구원').count, 2);
assert.equal(P('가 나 다 라'), null);
assert.equal(canon('루크 헤르센'), '루크·헤르센');
// 화면에 다시 적어 준 글을 그대로 읽어도 같은 조합이 나온다
for (const t of ['여우의 별자리 방랑자·전도 치사/수수/복링', '루크 헤르센 린네/데니아 모니에', '양양 현령 치사 수수']) {
  const s = P(t);
  assert.deepEqual(P(lineOf(s)), s);
}
console.log('입력 시험 통과');

// 치다 만 글자 맞추기와 이름 넣기
const { matchNames, insertName, lastWord, isWhole } = await import('./parse.js');
assert.deepEqual(matchNames('루크'), ['루크·헤르센']);
assert.ok(matchNames('루').includes('루실라') && matchNames('루').includes('루시'));
assert.equal(matchNames('여별')[0], '여우의 별자리');
assert.equal(matchNames('전랑')[0], '방랑자·전도');
assert.deepEqual(matchNames('루시엘'), ['루시엘']);
assert.equal(matchNames('조화')[0], '조화도 유지 딜러');
assert.equal(insertName('', '청초'), '청초 ');
assert.equal(insertName('청초 ', '데니아'), '청초 데니아 ');
assert.equal(insertName('청초 데', '데니아'), '청초 데니아 ');
assert.equal(insertName('청초 데니아 치사/', '수수'), '청초 데니아 치사/수수 ');
assert.equal(insertName('청초 데니아 치사/수', '수수'), '청초 데니아 치사/수수 ');
assert.equal(insertName('여우의 별', '여우의 별자리'), '여우의 별자리 ');
assert.equal(insertName('여별', '여우의 별자리'), '여우의 별자리 ');
assert.equal(insertName('루크 헤', '루크·헤르센'), '루크·헤르센 ');
assert.equal(insertName('경연 유노', '파수인'), '경연 유노 파수인 ');
assert.equal(insertName('경연 별', '여우의 별자리'), '경연 여우의 별자리 ');
assert.equal(lastWord('청초 데니아 치사/수'), '수');
assert.ok(isWhole('여별') && isWhole('루크 헤르센') && !isWhole('루'));
assert.deepEqual(parseLine('청초 데니아').all, [['청초'], ['데니아']]);
console.log('이름 넣기 시험 통과');

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { suggest } from '../src/lib/suggest.ts';
import { getSettlement } from '../src/server/api.ts';
import { readSeed } from '../src/server/setup.ts';
import { as } from './fixtures.ts';

const names = ['김민수', '이영희', '한빛제약', '누리바이오', '해솔바이오', '서울연세내과'].map((label) => ({ label, kind: '이름' }));
const labels = (typed: string) => suggest(typed, names).map((s) => s.label);

test('자동완성: 이름의 앞, 가운데, 덜 친 글자, 첫소리로 찾는다', () => {
  assert.deepEqual(labels('한빛'), ['한빛제약']);
  assert.deepEqual(labels('바이오'), ['누리바이오', '해솔바이오']);
  for (const typed of ['기', '김', '김ㅁ', '김미', '김민', 'ㄱㅁ', 'ㄱㅁㅅ']) assert.deepEqual(labels(typed), ['김민수'], typed);
  // 앞부터 맞는 이름이 먼저다
  assert.deepEqual(labels('ㅎ'), ['한빛제약', '해솔바이오', '이영희']);
});

test('자동완성: 여러 낱말이면 마지막 낱말만 채우고 앞의 낱말은 둔다', () => {
  assert.deepEqual(suggest('이영희 한', names), [{ label: '한빛제약', kind: '이름', value: '이영희 한빛제약' }]);
  // 첫소리만 친 낱말로는 찾을 수 없다. 남기면 고른 뒤 결과가 빈다
  assert.equal(suggest('ㅇㅇ 한', names)[0]?.value, '한빛제약');
});

test('자동완성: 빈 글자와 없는 이름에는 나오지 않고, 다 친 이름은 고를 수 있게 남는다. 특수 문자에도 멈추지 않는다', () => {
  for (const typed of ['', '  ', '이영희 ', '없는이름', '.*', '[', '\\', '😀']) assert.deepEqual(labels(typed), [], typed);
  // 골라야 찾으므로 이름을 끝까지 쳐도 후보가 있어야 한다
  assert.deepEqual(labels('김민수'), ['김민수']);
  assert.equal(suggest('가', Array.from({ length: 50 }, (_, i) => ({ label: `가${i}`, kind: '' }))).length, 6);
});

test('자동완성 후보: 그 역할이 볼 수 있는 이름만 준다', async () => {
  const data = readSeed();
  const options = async (headers: ReturnType<typeof as>, q?: string) => JSON.parse((await getSettlement({ month: '2026-11', headers, q }, () => data)).body).options;
  const all = new Set(data.prescriptions.filter((p) => p.month === '2026-11' && p.verified).map((p) => p.hospital));
  assert.deepEqual(new Set((await options(as('owner'))).hospitals), all);
  assert.deepEqual((await options(as('owner'), '한빛')).hospitals, (await options(as('owner'))).hospitals);
  // 보기 전용은 거래처를 못 본다. 칸도 없다
  assert.deepEqual(Object.keys(await options(as('viewer'))), ['dealers', 'pharmas']);
  const mine = new Set(data.prescriptions.filter((p) => p.month === '2026-11' && p.verified && p.dealerId === 'd-02').map((p) => p.hospital));
  assert.deepEqual(new Set((await options(as('dealer', 'd-02'))).hospitals), mine);
});

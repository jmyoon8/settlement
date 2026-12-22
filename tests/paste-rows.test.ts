import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_AMOUNT } from '../src/domain/settle.ts';
import { pasteRows } from '../src/lib/paste-rows.ts';

const names = {
  dealers: [{ id: 'd-1', name: '김민수' }, { id: 'd-2', name: '이영희' }, { id: 'd-3', name: '박철수' }, { id: 'd-4', name: '박철수' }],
  pharmas: [{ id: 'p-1', name: '한빛제약' }, { id: 'p-2', name: 'ABC 바이오' }, { id: 'p-3', name: '두리' }, { id: 'p-4', name: '두리' }],
};
const read = (text: string) => pasteRows(text, names);
/** 줄마다 [몇째 줄, 딜러, 제약사, 거래처, 금액, 확인] 이나 [몇째 줄, 코드] */
const brief = (text: string) => read(text).map((r) => ('code' in r ? [r.row, r.code] : [r.row, ...Object.values(r.input)]));
const amount = (cell: string) => brief(`김민수\t한빛제약\t하늘의원\t${cell}`)[0]!;

test('붙여 넣기: 엑셀에서 복사한 줄을 읽는다. 머리글과 빈 줄은 건너뛰고 몇째 줄인지는 그대로 센다', () => {
  const text = '딜러\t제약사\t거래처\t처방 금액\t확인 여부\r\n김민수\t한빛제약\t하늘의원\t1,200,000\t확인\r\n\r\n\t\t\t\t\r\n 이영희 \t abc  바이오\t 새길 약국 \t 5000원 \t\r\n김민수\t한빛제약\t하늘의원\t0\r\n';
  assert.deepEqual(brief(text), [
    [2, 'd-1', 'p-1', '하늘의원', 1_200_000, true],
    [5, 'd-2', 'p-2', '새길 약국', 5000, false],
    [6, 'd-1', 'p-1', '하늘의원', 0, false],
  ]);
  assert.deepEqual(read(text)[1], { row: 5, cells: ['이영희', 'abc  바이오', '새길 약국', '5000원', ''], input: { dealerId: 'd-2', pharmaId: 'p-2', hospital: '새길 약국', amount: 5000, verified: false } });
  for (const nothing of ['', ' ', '\r\n\r\n', '\t\t\t']) assert.deepEqual(read(nothing), []);
});

test('붙여 넣기: 머리글은 금액 칸의 이름으로 알아본다. 금액을 잘못 적은 줄을 머리글로 보고 버리지 않는다', () => {
  for (const head of ['담당자\t회사\t병원\t금액', '딜러명\t제약사명\t거래처명\t처방금액(원)\t확인', '딜러\t제약사\t거래처\t처방액']) assert.deepEqual(brief(`${head}\n김민수\t한빛제약\t하늘의원\t1`), [[2, 'd-1', 'p-1', '하늘의원', 1, false]], head);
  // 여러 표를 이어 붙이면 머리글이 가운데에도 있다
  assert.equal(brief('김민수\t한빛제약\t가\t1\n딜러\t제약사\t거래처\t금액\n김민수\t한빛제약\t나\t2').length, 2);
  assert.deepEqual([amount('없음'), amount('금액 1000')], [[1, 'amount_invalid'], [1, 'amount_invalid']]);
});

test('붙여 넣기: 금액은 쉼표와 원과 빈칸만 받고, 소수나 음수나 다른 글자는 틀린 줄이다', () => {
  for (const [cell, want] of [['1', 1], [' 1,000 ', 1000], ['1,234,567원', 1_234_567], ['1000 원', 1000], ['007', 7], ['0원', 0], ['100,000,000,000', 100_000_000_000]] as const) assert.equal(amount(cell)[4], want, cell);
  for (const cell of ['', ' ', '원', '-1', '(1,000)', '1.0', '1,000.00', '1,00', '1000,000', '1 000', '만원', '10만원', '1000원정', '₩1,000', '1e3', '0x10', '+1', '１０００', '100,000,000,001', '9'.repeat(400)]) assert.deepEqual(amount(cell), [1, 'amount_invalid'], cell);
  assert.equal(amount(String(MAX_AMOUNT))[4], MAX_AMOUNT);
  assert.equal(amount(String(MAX_AMOUNT + 1))[1], 'amount_invalid');
});

test('붙여 넣기: 이름으로 찾고, 없는 이름과 둘인 이름은 고르지 않고 알린다', () => {
  const row = (dealer: string, pharma: string, hospital = '하늘의원') => brief(`${dealer}\t${pharma}\t${hospital}\t1`)[0]![1];
  assert.deepEqual([row('김민수', '한빛제약'), row('김민수'.normalize('NFD'), '한빛제약')], ['d-1', 'd-1']);
  assert.deepEqual([row('김민', '한빛제약'), row('', '한빛제약'), row('__proto__', '한빛제약'), row('d-1', '한빛제약')], Array(4).fill('dealer_unknown'));
  assert.deepEqual([row('박철수', '한빛제약'), row('김민수', '한빛'), row('김민수', '두리')], ['dealer_ambiguous', 'pharma_unknown', 'pharma_ambiguous']);
  assert.deepEqual([row('김민수', '한빛제약', ''), row('김민수', '한빛제약', '가'.repeat(101)), row('김민수', '한빛제약', '하늘\u200B의원')], Array(3).fill('hospital_invalid'));
  assert.equal(row('김민수', '한빛제약', '가'.repeat(100)), 'd-1');
});

test('붙여 넣기: 확인 여부는 비었으면 미확인이고, 모르는 말은 추측하지 않는다', () => {
  const verified = (cell: string) => brief(`김민수\t한빛제약\t하늘의원\t1\t${cell}`)[0]!.at(-1);
  for (const cell of ['확인', ' 확인 ', '확인 완료', '확인됨', 'O', 'o', 'Y', 'yes', 'TRUE', '1']) assert.equal(verified(cell), true, cell);
  for (const cell of ['', ' ', '미확인', 'X', 'n', 'No', 'FALSE', '0']) assert.equal(verified(cell), false, cell);
  for (const cell of ['확인 안 됨', '확인 예정', '?', '2', '확인?']) assert.equal(verified(cell), 'verified_invalid', cell);
});

test('붙여 넣기: 칸이 모자라거나 남는 줄은 틀린 줄이다. 뒤의 빈칸은 세지 않는다', () => {
  assert.deepEqual(brief('김민수\t한빛제약\t하늘의원'), [[1, 'columns_invalid']]);
  assert.deepEqual(brief('김민수 한빛제약 하늘의원 1000'), [[1, 'columns_invalid']]);
  assert.deepEqual(brief('김민수\t한빛제약\t하늘의원\t1\t확인\t메모'), [[1, 'columns_invalid']]);
  assert.deepEqual(brief('김민수\t한빛제약\t하늘의원\t1\t확인\t\t '), [[1, 'd-1', 'p-1', '하늘의원', 1, true]]);
});

test('붙여 넣기: 따옴표로 감싼 칸 안의 탭과 줄바꿈과 따옴표를 읽는다. 짝이 없는 따옴표가 뒤의 줄을 삼키지 않는다', () => {
  assert.deepEqual(brief('김민수\t한빛제약\t"하늘 ""본점"" 의원"\t"1,000"\r이영희\t한빛제약\t새길의원\t2'), [[1, 'd-1', 'p-1', '하늘 "본점" 의원', 1000, false], [2, 'd-2', 'p-1', '새길의원', 2, false]]);
  // 감싼 칸의 줄바꿈은 줄을 나누지 않는다. 거래처 이름에는 쓸 수 없다
  assert.deepEqual(brief('김민수\t한빛제약\t"하늘\n의원"\t1\n이영희\t한빛제약\t"새길\t의원"\t2\n김민수\t한빛제약\t가\t3'), [[1, 'hospital_invalid'], [2, 'hospital_invalid'], [3, 'd-1', 'p-1', '가', 3, false]]);
  assert.deepEqual(brief('김민수\t한빛제약\t"하늘의원\t1\n이영희\t한빛제약\t"새길"의원\t2\n김민수\t한빛제약\t나"래\t3'), [[1, 'd-1', 'p-1', '"하늘의원', 1, false], [2, 'd-2', 'p-1', '"새길"의원', 2, false], [3, 'd-1', 'p-1', '나"래', 3, false]]);
  assert.deepEqual(brief('김민수\t한빛제약\t""\t1'), [[1, 'hospital_invalid']]);
});

test('붙여 넣기: 큰 글자도 곧바로 읽는다', () => {
  const started = performance.now();
  assert.equal(read('김민수\t한빛제약\t"하늘의원\t1\n'.repeat(20_000)).length, 20_000);
  assert.equal(read(`"${'""'.repeat(500_000)}`).length, 1);
  assert.ok(performance.now() - started < 3_000);
});

test('붙여 넣기: 빈칸, 전각, 대소문자만 다른 거래처가 있으면 알린다. 막거나 이름을 바꾸지는 않는다', () => {
  const saved = (...hospitals: string[]) => ({ ...names, prescriptions: hospitals.map((hospital, i) => ({ id: String(i), version: 1, dealerId: 'd-1', pharmaId: 'p-1', hospital, amount: 1, verified: true })) });
  const similar = (hospitals: string[], known: Parameters<typeof pasteRows>[1] = names) => pasteRows(hospitals.map((h) => `김민수\t한빛제약\t${h}\t1`).join('\n'), known).map((r) => ('input' in r ? [r.input.hospital, r.similar] : r.code));
  // 붙여 넣은 줄끼리는 서로를 가리킨다
  assert.deepEqual(similar(['하늘의원', '하늘 의원', '바다약국']), [['하늘의원', '하늘 의원'], ['하늘 의원', '하늘의원'], ['바다약국', undefined]]);
  // 이미 있는 처방의 이름이 먼저다
  assert.deepEqual(similar(['하늘 의원', '하늘  의원', '하늘의원'], saved('바다약국', '하늘의원')), [['하늘 의원', '하늘의원'], ['하늘  의원', '하늘의원'], ['하늘의원', '하늘 의원']]);
  assert.deepEqual(similar(['abc의원', '바다（본점）'], saved('ＡＢＣ 의원', '바다(본점)')), [['abc의원', 'ＡＢＣ 의원'], ['바다（본점）', '바다(본점)']]);
  // 같은 이름과 정말 다른 이름은 알리지 않고, 칸도 없다. 한글을 풀어 쓴 것은 계산에서도 같은 이름이다
  const same = pasteRows('김민수\t한빛제약\t하늘의원\t1\n김민수\t한빛제약\t하늘의원\t2', saved('하늘의원', ' 하늘의원 ', '하늘의원'.normalize('NFD'), '하늘의원2'));
  assert.deepEqual(same.map((r) => ['input' in r, 'similar' in r]), [[true, false], [true, false]]);
  // 저장되지 않을 틀린 줄의 이름은 보지 않는다
  const wrong = pasteRows('없는딜러\t한빛제약\t하늘 의원\t1\n김민수\t한빛제약\t하늘의원\t1', names);
  assert.deepEqual(wrong.map((r) => ['input' in r, 'similar' in r]), [[false, false], [true, false]]);
});

test('붙여 넣기: 비슷한 거래처는 줄이 많아도 곧바로 찾는다', () => {
  const started = performance.now();
  const rows = read(Array.from({ length: 20_000 }, (_, i) => `김민수\t한빛제약\t의원 ${i >> 1}${i % 2 ? ' ' : ''}호\t1`).join('\n'));
  assert.equal(rows.filter((r) => 'similar' in r).length, 20_000);
  assert.ok(performance.now() - started < 3_000);
});

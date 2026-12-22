import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TEXT_SIZE_SCRIPT, toggleTextSize } from '../src/lib/text-size.ts';

/** 브라우저에서 페이지를 여는 것을 흉내 낸다 */
function open(pathname: string, storage: Storage): DOMStringMap {
  const dataset: DOMStringMap = {};
  Object.assign(globalThis, { document: { documentElement: { dataset } }, location: { pathname } });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  new Function(TEXT_SIZE_SCRIPT)();
  return dataset;
}
function memory(): Storage {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as Storage;
}

test('글자 크기: 딜러만 처음부터 크게다', () => {
  const s = memory();
  for (const path of ['/dealer/d-02/2026-11', '/dealer/dashboard/d-02/2026-11']) assert.equal(open(path, s).text, 'large');
  for (const path of ['/owner/2026-11', '/owner/d-02/2026-11', '/accountant/dashboard/2026-11', '/viewer/2026-11', '/login', '/']) assert.equal(open(path, s).text, undefined, path);
});

test('글자 크기: 마지막에 고른 값을 다시 열어도 쓰고, 다른 계정에는 옮지 않는다', () => {
  const s = memory();
  open('/dealer/dashboard/d-02/2026-11', s);
  toggleTextSize();
  assert.equal(open('/dealer/d-02/2026-10', s).text, undefined);
  assert.equal(open('/dealer/d-01/2026-11', s).text, 'large');
  open('/owner/2026-11', s);
  toggleTextSize();
  assert.equal(open('/owner/dashboard/2026-11', s).text, 'large');
  assert.equal(open('/viewer/2026-11', s).text, undefined);
  toggleTextSize();
  toggleTextSize();
  assert.equal(open('/viewer/2026-11', s).text, undefined);
});

test('글자 크기: 저장을 막은 브라우저에서도 기본값이 나오고 바꿀 수 있다', () => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } } as unknown as Storage;
  const dataset = open('/dealer/d-02/2026-11', blocked);
  assert.equal(dataset.text, 'large');
  toggleTextSize();
  assert.equal(dataset.text, undefined);
});

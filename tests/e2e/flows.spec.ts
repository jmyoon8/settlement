import { expect, test, type Page } from '@playwright/test';

// 사람이 실제로 하는 일을 처음부터 끝까지 눌러 본다. 금액은 예시 자료를 따로 계산해 확인한 값이다
const OWNER = { prescription: '46,745,170', received: '15,300,173', payout: '10,398,573', margin: '4,901,600' };

async function login(page: Page, id: string, password: string) {
  // 로그인한 채로 열면 자기 화면으로 가므로 먼저 로그아웃한다
  await page.request.delete('/api/session');
  await page.goto('/login');
  await page.getByLabel('아이디', { exact: true }).fill(id);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await page.waitForURL(/\/dashboard\//);
}
const main = (page: Page) => page.locator('main:visible');
test('딜러 목록에서 월별 추이를 열고 돌아온다', async ({ page }) => {
  await login(page, 'owner', 'owner1234');
  await page.getByRole('link', { name: '딜러', exact: true }).click();
  await main(page).locator('tbody a').first().click();
  await expect(main(page)).toContainText('최대 6개월');
  await main(page).getByText('딜러 목록', { exact: false }).click();
  await expect(main(page)).toContainText('딜러별 정산');
});
const ready = async (page: Page) => {
  await expect(main(page)).toHaveAttribute('aria-busy', 'false');
};
const open = async (page: Page, to: string) => {
  await page.goto(to);
  await ready(page);
};
// 자동완성이 열린 동안 나머지 화면은 읽기 프로그램에서 감춰져 역할로는 찾을 수 없다
const title = (page: Page) => page.locator('main:visible h2').first();

test.describe('1. 권한별 화면', () => {
  for (const [id, password, home, seen, hidden] of [
    ['owner', 'owner1234', '/owner', Object.values(OWNER), []],
    ['accountant', 'accountant1234', '/accountant', [OWNER.received, OWNER.payout], [OWNER.margin, '회사 수익']],
    ['viewer', 'viewer1234', '/viewer', [OWNER.payout], [OWNER.prescription, OWNER.received, OWNER.margin, '회사 수익', '받은 수수료', '처방 금액', '수수료율', '서울연세내과']],
    ['dealer2', 'dealer2234', '/dealer', ['1,236,192'], [...Object.values(OWNER), '회사 수익', '받은 수수료', '제약사 수수료율']],
  ] as const)
    test(`${id}: 두 탭에 볼 값만 있다`, async ({ page }) => {
      await login(page, id, password);
      await ready(page);
      for (const tab of ['대시보드', '정산 내역']) {
        await page.getByRole('navigation', { name: '메뉴' }).getByRole('link', { name: tab }).click();
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(tab);
        await ready(page);
        expect(new URL(page.url()).pathname.startsWith(home)).toBe(true);
        if (id === 'accountant' && tab === '정산 내역') await expect(main(page)).toContainText(OWNER.prescription);
        for (const value of seen) await expect(main(page)).toContainText(value);
        const html = await page.content();
        for (const value of hidden) expect(html).not.toContain(value);
      }
    });
});

test('2. 정보 보호: 딜러는 주소, 응답, 화면 어디에서도 다른 딜러를 못 본다', async ({ page }) => {
  await login(page, 'dealer2', 'dealer2234');
  const others = ['김민수', '박정호', '한지우', '강도윤', '서울연세내과'];
  for (const to of ['/dealer/d-01/2026-11', '/owner/2026-11', '/owner/dashboard/2026-11']) {
    await page.goto(to);
    await expect(page).toHaveURL(/\/dealer\/(dashboard\/)?d-02\//);
  }
  for (const url of ['/api/settlements/2026-11?dealer=d-01', '/api/settlements/2026-11?format=csv&dealer=d-01', '/api/dashboard/2026-11']) {
    const body = await (await page.request.get(url, { headers: { 'x-role': 'owner', 'x-dealer-id': 'd-01' } })).text();
    for (const name of others) expect(body).not.toContain(name);
  }
  await open(page, '/dealer/d-02/2026-11');
  for (const name of others) expect(await page.content()).not.toContain(name);
});

test('3. 검색: 첫소리로 이름을 보이고, 골라야 찾고, 초기화하면 돌아온다', async ({ page }) => {
  await login(page, 'owner', 'owner1234');
  await open(page, '/owner/2026-11');
  let asked = 0;
  page.on('request', (r) => r.url().includes('/api/settlements/') && asked++);
  await main(page).getByRole('combobox').pressSequentially('ㄱㅁㅅ', { delay: 50 });
  await expect(page.getByRole('option', { name: /김민수/ })).toBeVisible();
  await expect(title(page)).toContainText('25건');
  expect(asked).toBe(0);
  await page.getByRole('option', { name: /김민수/ }).click();
  await expect(title(page)).toContainText('4건');
  expect(asked).toBe(1);
  await expect(main(page)).toContainText('「김민수」 검색');
  await main(page).getByRole('button', { name: '초기화' }).click();
  await expect(title(page)).toContainText('25건');
  expect(new URL(page.url()).search).toBe('');
});

test('4. 필터·정렬: 여러 조건, 합계, 주소, 뒤로 가기, 건네받은 주소', async ({ page, browser }) => {
  await login(page, 'owner', 'owner1234');
  await open(page, '/owner/2026-11');
  await main(page).getByRole('button', { name: '필터' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('김민수', { exact: true }).click();
  await dialog.getByText('충족', { exact: true }).click();
  await dialog.getByRole('button', { name: '적용' }).click();
  await expect(title(page)).toContainText('2건');
  // 433,333 + 217,600
  await expect(main(page)).toContainText('650,933');
  await expect(main(page)).toContainText('검색 결과 2건 합계');
  await main(page).getByRole('columnheader').getByRole('button', { name: /^딜러 지급액/ }).click();
  await expect(page).toHaveURL(/dealer=d-01.*met=yes.*sort=-payout/);
  const shared = page.url();
  await page.goBack();
  await expect(title(page)).toContainText('25건');

  const other = await (await browser.newContext()).newPage();
  await other.goto(shared);
  await expect(other).toHaveURL(/\/login\?to=/);
  await other.getByLabel('아이디', { exact: true }).fill('accountant');
  await other.getByLabel('비밀번호', { exact: true }).fill('accountant1234');
  await other.getByRole('button', { name: '로그인', exact: true }).click();
  await other.waitForURL(/\/accountant\//);
  await ready(other);
  expect(await other.content()).not.toContain('회사 수익');
  await other.context().close();
});

test('5. 상세: 줄과 합계의 계산 근거가 목록의 금액과 같다', async ({ page }) => {
  await login(page, 'owner', 'owner1234');
  await open(page, '/owner/2026-11');
  const row = main(page).getByRole('row').filter({ hasText: '라온제약' }).first();
  const margin = (await row.getByRole('cell').nth(-2).innerText()).trim();
  await row.getByRole('button', { name: /상세 보기/ }).click();
  await expect(page.getByRole('dialog')).toContainText(margin);
  await page.getByRole('dialog').getByRole('button', { name: '닫기' }).click();
  await main(page).getByRole('button', { name: /전체 25건 합계 상세 보기/ }).click();
  for (const value of Object.values(OWNER)) await expect(page.getByRole('dialog')).toContainText(value);
});

test('6. 반응형: 320px 부터 넓은 화면까지 가로로 넘치거나 금액이 잘리지 않는다', async ({ page }) => {
  test.setTimeout(180_000);
  for (const [id, password, paths] of [
    ['owner', 'owner1234', ['/owner/2026-11', '/owner/dashboard/2026-11']],
    ['dealer2', 'dealer2234', ['/dealer/d-02/2026-11', '/dealer/dashboard/d-02/2026-11']],
  ] as const) {
    await login(page, id, password);
    for (const path of paths) {
      await open(page, path);
      // 글꼴을 받기 전에는 글자 폭이 다르다
      await page.evaluate(() => document.fonts.ready.then(() => null));
      for (const size of ['normal', 'large']) {
        await page.evaluate((s) => (s === 'large' ? (document.documentElement.dataset.text = 'large') : delete document.documentElement.dataset.text), size);
        for (const width of [320, 375, 430, 768, 1024, 1280, 1440, 1920]) {
          await page.setViewportSize({ width, height: 800 });
          const bad = await page.evaluate(() => {
            const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
            // 금액 글자를 담은 칸에서 글자가 칸보다 넓으면 잘린 것이다
            const cut = [...document.querySelectorAll<HTMLElement>('main td, main dd, main button span')].filter((e) => e.offsetParent && /\d원$/.test(e.innerText.trim()) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible');
            return { over: Math.max(0, over), cut: cut.map((e) => e.innerText) };
          });
          expect(bad, `${path} ${width}px ${size}`).toEqual({ over: 0, cut: [] });
        }
      }
    }
  }
});

test('7. 예외: 불러오는 중, 오류, 다시 시도, 로그인 만료', async ({ page, context }) => {
  await login(page, 'owner', 'owner1234');
  let mode: 'slow' | 'fail' | 'ok' = 'fail';
  // 시간을 재지 않고, 「불러오는 중」을 본 뒤에 시험이 직접 답을 풀어 준다
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route('**/api/settlements/**', async (route) => {
    if (mode === 'fail') return route.abort();
    if (mode === 'slow') await held;
    return route.continue();
  });
  await page.goto('/owner/2026-11');
  await expect(main(page).getByRole('alert')).toContainText('정산을 불러오지 못했습니다');
  mode = 'slow';
  await main(page).getByRole('button', { name: '다시 시도' }).click();
  await expect(main(page)).toHaveAttribute('aria-busy', 'true');
  release();
  await ready(page);
  await expect(main(page)).toContainText(OWNER.margin);
  mode = 'ok';
  const names = async () => (await context.cookies()).map((c) => c.name).toSorted();
  const both = ['settlement_access', 'settlement_refresh'];
  // 액세스 토큰만 끝났으면 로그인 화면을 거치지 않는다. 쓰는 중에도, 주소로 바로 열 때도 같다
  await context.clearCookies({ name: 'settlement_access' });
  await main(page).getByRole('link', { name: '이전 달' }).click();
  await expect(page).toHaveURL(/\/owner\/2026-10/);
  await ready(page);
  expect(await names()).toEqual(both);
  await context.clearCookies({ name: 'settlement_access' });
  await open(page, '/owner/2026-11');
  await expect(page).toHaveURL(/\/owner\/2026-11/);
  await expect(main(page)).toContainText(OWNER.margin);
  expect(await names()).toEqual(both);
  // 로그아웃하면 복사해 둔 쿠키를 되돌려 놓아도 열리지 않는다
  const copied = await context.cookies();
  await page.request.delete('/api/session');
  expect(await names()).toEqual([]);
  await context.addCookies(copied);
  expect((await page.request.get('/api/settlements/2026-11')).status()).toBe(401);
  // 리프레시 토큰까지 없으면 로그인 화면으로 간다
  await context.clearCookies();
  await main(page).getByRole('link', { name: '이전 달' }).click();
  await expect(page).toHaveURL(/\/login/);
  // 숨겨 둔 앞 화면은 로그인 화면이 뜬 바로 뒤에 비워진다. 끝내 남으면 실패한다
  await expect.poll(() => page.content(), { timeout: 5_000 }).not.toContain(OWNER.margin);
});

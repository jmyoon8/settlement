// 시험은 앱의 자료를 쓰지 않는다. npm test 가 시험보다 먼저 이 파일을 읽고, DB 를 쓰는 시험도 tests/db.ts 로 읽는다
const { DATABASE_URL: app, TEST_DATABASE_URL: test } = process.env;
const place = (url: string) => {
  const { hostname, port, pathname } = new URL(url);
  return `${hostname}:${port || 5432}${pathname}`;
};
if (app && test && place(app) === place(test)) throw new Error('TEST_DATABASE_URL 이 앱의 DATABASE_URL 과 같은 데이터베이스입니다. 시험용을 따로 만들어 주십시오.');
delete process.env.DATABASE_URL;

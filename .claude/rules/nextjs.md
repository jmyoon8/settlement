---
paths:
  - "src/app/**"
  - "src/components/**/*.tsx"
  - "src/proxy.ts"
  - "next.config.ts"
---

# Next.js 16

- 기억으로 쓰지 말고 먼저 찾는다: `grep -i '주제' node_modules/next/dist/docs/llms.txt` 로 문서를 골라 읽는다.
- 서버 컴포넌트가 기본이다. `'use client'` 는 상태·이벤트·브라우저 API 를 쓰는 가장 작은 잎에만 붙인다.
- `params`·`searchParams`·`cookies()`·`headers()` 는 Promise 라서 `await` 한다. 라우트 타입은 전역 `PageProps`·`LayoutProps`·`RouteContext` 를 쓴다.
- Cache Components 가 켜져 있다. `dynamic`·`revalidate`·`fetchCache` 를 export 하면 오류가 난다. 캐시할 것은 `'use cache'` 와 `cacheLife`, 요청마다 달라지는 것은 `<Suspense>` 안에 둔다.
- 요청을 가로채는 파일은 `middleware.ts` 가 아니라 `proxy.ts` 다. 권한 검사를 여기에만 맡기지 않는다.
- 정산 화면은 클라이언트 컴포넌트에서 API 를 호출한다(요구사항). 요청은 `src/lib/settlement-api.ts` 와 `session-api.ts` 의 axios 함수로만 하고 `fetch` 를 쓰지 않는다. 로그인한 사람의 요청은 `api.ts` 의 `getAsUser` 로 한다. 401 이면 한 번만 갱신하고 한 번만 다시 묻는다. 날짜 글자는 `src/views/format.ts` 의 day.js 함수로 만든다. 서버 컴포넌트에서는 우리 API 를 `fetch` 하지 않고 함수를 바로 부른다.
- Route Handler 는 얇게 쓴다. 요청을 읽어 `src/server/answer.ts` 의 `respond` 안에서 `api.ts` 의 함수에 넘기기만 한다. 토큰과 로그인이 살아 있는지는 `respond` 가 확인한다. `proxy.ts` 는 토큰만 보고 DB 를 보지 않으니, 값을 주는 곳은 모두 `respond` 를 거친다.
- 서버 액션도 공개된 주소다. 액션마다 입력을 검사하고 권한을 다시 확인한다.

## 정산 값이 새지 않게

- 클라이언트 컴포넌트에 넘긴 props 는 화면에 안 그려도 브라우저로 전부 간다. `SettlementView` 에서 나온 값만 넘긴다. `Dataset`·`Settlement`·`SettlementRow` 는 넘기지 않는다.
- DB 를 읽거나 가리기 전 값을 다루는 새 모듈은 클라이언트에서 import 하지 않는다.
- 역할에 따라 달라지는 결과를 `'use cache'` 에 넣으려면 역할과 딜러 ID 를 모두 인자로 받아 캐시 키에 들어가게 한다. 확신이 없으면 캐시하지 않는다.

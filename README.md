# Settlement · 역할별 월 정산 대시보드

[포트폴리오 PDF](docs/portfolio/settlement-portfolio.pdf) · [원본](docs/portfolio/index.html)

제약사별 수수료와 딜러 지급액을 계산하고, 로그인한 사람의 역할에 따라 대시보드와 정산 내역을 다르게 보여 주는 Next.js 프로젝트입니다.

Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · PostgreSQL · Playwright

**[로컬에서 실행하기](#로컬에서-실행하기) · [공개 정책](src/domain/policy.ts) · [검증 기록](문서/ERROR_PREVENTION.md) · [AI 협업 과정](문서/AI_WORKFLOW.md)**

## 네 건 중 두 건만 지급된 이유

11월 예시 데이터에서 딜러 1의 지급액은 **1,230,133원**입니다. 정산 내역에서 행별 상세 보기를 열면 어떤 계산을 거쳐 이 금액이 나왔는지 확인할 수 있습니다.

| 제약사 | 지급 기준 | 딜러 지급액 |
| --- | --- | ---: |
| 누리바이오 | 충족 | 833,333원 |
| 다온약품 | 미충족 | 0원 |
| 라온제약 | 충족 | 396,800원 |
| 한빛제약 | 미충족 | 0원 |

**회사 전체에서 확인한 처방액을 제약사별로 합산**하고, 그 합계가 해당 제약사의 월 기준액을 초과한 경우에만 지급합니다. 딜러 한 명을 검색할 때마다 그 딜러의 처방액만으로 다시 계산하면, 같은 거래의 지급액이 검색 조건에 따라 달라질 수 있습니다.

그래서 [정산 API](src/server/api.ts)는 한 달 전체를 먼저 계산한 뒤 조회 조건으로 행을 좁힙니다. 필터를 바꾸면 목록과 합계가 함께 바뀌고, 각 거래의 지급액은 그대로 유지됩니다.

## 같은 정산을 네 역할로 보기

11월 전체 예시 데이터에 [공개 정책](src/domain/policy.ts)을 적용한 결과입니다. 대시는 응답에서 제외한 금액입니다.

| 로그인 계정 | 조회 범위 | 회사 수령액 | 딜러 지급액 | 회사 몫 |
| --- | --- | ---: | ---: | ---: |
| 대표 `owner` | 전체 25건 | 15,300,173원 | 10,398,573원 | 4,901,600원 |
| 정산 담당 `accountant` | 전체 25건 | 15,300,173원 | 10,398,573원 | — |
| 보기 전용 `viewer` | 전체 25건 | — | 10,398,573원 | — |
| 딜러 1 `dealer1` | 본인 4건 | — | 1,230,133원 | — |

대표, 정산 담당, 보기 전용은 **딜러** 탭에서 월별 목록과 딜러별 최근 자료가 있는 최대 6개월의 추이를 봅니다. 정산 담당은 처방 금액과 수수료율도 확인할 수 있습니다.

제약사별 최소 정산 금액을 설정하면 거래처별 월 합계가 그 금액에 못 미치는 처방은 제외합니다. 거래처 이름은 정확히 일치해야 합산합니다. 엑셀 붙여넣기에서 비슷한 이름을 알려 주며 자동으로 합치지 않습니다.

처방 담당 `prescriber`는 처방만 넣고 고칩니다. 정산 API는 열리지 않습니다.

서버가 역할별로 허용한 필드만 새 객체에 복사합니다. TypeScript가 정산 행의 모든 필드에 대해 네 역할의 공개 여부를 요구하므로, 새 필드를 추가하고 정책을 빠뜨리면 타입 검사에서 발견됩니다.

정산 담당자는 두 금액의 차이로 회사 몫을 계산할 수 있습니다. 회사 몫 자체를 기밀로 유지하려면 수령액과 지급액을 함께 제공하는 정책부터 바꿔야 합니다.

## 프론트엔드 설계

- **조회 조건을 공유할 수 있는 주소** — [검색어·필터·다중 정렬](src/lib/list-query.ts)을 URL에 담습니다. 새로고침과 뒤로 가기에서 조건을 복원하고, 접근 권한은 로그인 계정으로 판단합니다.
- **금액을 읽을 수 있는 표** — [정산 표](src/components/settlement/settlement-table.tsx)에서 긴 이름은 말줄임과 툴팁으로 처리하고 금액은 끝자리까지 표시합니다. 모바일에서는 필터 창에서 정렬 순서를 선택할 수 있습니다.
- **빠르게 조건을 바꿀 때의 응답 처리** — [공통 조회 훅](src/components/common/use-settlement.ts)이 이전 요청을 취소하고, 취소된 응답이 새 화면의 상태를 덮어쓰지 않도록 검사합니다.

### 데이터 흐름

```mermaid
flowchart TD
    A["월별 데이터"] --> B{"확정된 달인가?"}
    B -->|예| C["확정 사본 조회"]
    B -->|아니요| D["전체 처방 기준으로 정산"]
    C --> E["조회 조건과 역할별 공개 정책 적용"]
    D --> E
    E --> F["대시보드와 정산 내역"]
    E --> G["계산 근거와 CSV"]
```

[정산 함수](src/domain/settle.ts)는 수수료율을 0.01% 단위의 정수로 다루고 원 미만은 버립니다. 확정한 달은 원천 자료가 바뀌어도 저장된 정산 사본을 반환합니다.

## 오류를 어떻게 찾았나

Claude Code에서 구현과 감사를 서로 다른 에이전트에 맡겼습니다. 감사 에이전트는 기존 계산 함수를 호출하지 않고 금액을 다시 계산해 API 응답과 대조했습니다. 직접 화면을 확인하는 과정에서는 합계가 잘리는 문제와 화면이 반복해서 열리는 문제를 발견했습니다.

**테스트 자체도 점검했습니다.** 코드에 의도적으로 만든 변형 23개 중 기존 테스트가 21개를 잡았습니다. 놓친 두 개 중 하나는 테스트를 추가했고, 다른 하나는 실행 결과가 동일한 변형이었습니다. 감사 과정에서 응답 헤더로 비공개 값이 나가도 테스트가 통과하는 문제를 발견해 헤더 전체를 비교하도록 보완했습니다.

| 2026년 12월 13일 개발 당시 검증 기록 | 통과 |
| --- | ---: |
| 정산 계산·공개 정책·API·주소 규칙 | 187건 |
| UI 컴포넌트 | 43건 |
| Playwright E2E · Chromium | 10건 |

[검증 환경과 결과](문서/ERROR_PREVENTION.md) · [구현과 감사의 역할 분담](문서/AI_WORKFLOW.md) · [개발 중 발견한 오류](docs/development-record.md)

## 로컬에서 실행하기

예시 데이터와 체험 계정이 포함되어 있습니다. 아래 두 방법 중 하나를 선택하세요.

### Docker로 실행하기

Docker Compose가 있으면 아래 명령으로 앱과 PostgreSQL을 함께 실행합니다. 별도로 `.env.local`을 만들 필요가 없습니다. 실행 후 [로그인 화면](http://localhost:3000/login)을 엽니다.

```bash
docker compose up --build
```

### Node.js로 직접 실행하기

Node.js 24 이상과 PostgreSQL(18에서 검증)을 설치하고 PostgreSQL 서버를 시작합니다. 아래 예시는 로컬 기본 포트 `5432`를 사용합니다.

**1. 데이터베이스 만들기**
PostgreSQL 관리자 계정으로 `psql`에 접속해 아래 SQL을 처음 한 번 실행합니다. `change-me`는 직접 정한 비밀번호로 바꾸세요. 자동 테스트를 실행할 때만 마지막 줄의 별도 DB가 필요합니다.

```sql
CREATE ROLE settlement_app LOGIN PASSWORD 'change-me';
CREATE DATABASE settlement OWNER settlement_app ENCODING 'UTF8' TEMPLATE template0;
CREATE DATABASE settlement_test OWNER settlement_app ENCODING 'UTF8' TEMPLATE template0;
```

**2. 환경 변수 설정하기**
프로젝트 루트에 `.env.local`이 없으면 [`.env.example`](.env.example)을 복사합니다. PowerShell에서는 `Copy-Item .env.example .env.local`, macOS와 Linux에서는 `cp .env.example .env.local`을 실행합니다.

```dotenv
DATABASE_URL=postgresql://settlement_app:change-me@127.0.0.1:5432/settlement
TEST_DATABASE_URL=postgresql://settlement_app:change-me@127.0.0.1:5432/settlement_test
JWT_SECRET=
```

- `DATABASE_URL`은 앱과 DB 초기화에 필요합니다. 위에서 정한 비밀번호로 `change-me`를 바꾸세요. 비밀번호에 `@`, `/` 같은 문자가 포함되면 연결 주소에서 해당 문자를 URL 인코딩합니다.
- `TEST_DATABASE_URL`은 테스트용입니다. 같은 방식으로 비밀번호를 바꾸고 앱과 다른 DB를 지정하세요.
- `JWT_SECRET`은 서버가 로그인 토큰(JWT)을 발급하고 검증할 때 쓰는 비밀키입니다. 외부 서비스 가입이나 키 발급은 필요 없습니다. 로컬에서는 비워 둬도 로그인할 수 있습니다. 이 경우 서버가 키를 자동 생성하므로 서버를 재시작할 때 다시 로그인해야 합니다. 고정하려면 아래 명령의 출력값을 `JWT_SECRET=` 뒤에 붙여 넣으세요. 키는 32바이트 이상이어야 합니다.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

실제 비밀번호와 키는 Git에서 제외되는 `.env.local`에만 저장하세요.

**3. 설치 및 실행**

```bash
npm ci
npm run db:setup   # 테이블을 만들고 예시 데이터를 넣습니다
npm run dev
```

이후에는 PostgreSQL이 실행 중이면 `npm run dev`만 실행하면 됩니다. DB 구조가 바뀌면 `npm run db:setup`을 다시 실행하세요. 기존 데이터가 있으면 예시 데이터를 다시 넣지 않습니다.

### 실행 후 확인하기

1. [로그인 화면](http://localhost:3000)에서 대표 계정을 선택하고 2026년 11월 정산 내역을 엽니다.
2. [딜러 1의 지급 기준 미충족 내역](http://localhost:3000/owner/2026-11?dealer=d-01&met=no)에서 다온약품과 한빛제약 두 건의 계산 근거를 확인합니다.
3. 로그아웃한 뒤 딜러 1로 로그인합니다. 11월 내역에는 본인의 네 건만 표시됩니다. 10월로 이동하면 확정된 정산도 확인할 수 있습니다.

### 검증 명령

```bash
npm run check             # 타입 검사, ESLint, 도메인·API·UI 테스트
npm run test:e2e:install  # 최초 실행 시 Chromium 설치
npm run test:e2e          # 브라우저 테스트
npm run build             # 프로덕션 빌드
```

## 구현 범위와 한계

대표는 화면에서 정산을 확정할 수 있으며 CLI로도 실행할 수 있습니다. 확정 사본은 트랜잭션 안에서 저장하고, 확정한 달의 변경은 데이터베이스 트리거도 거절합니다. 브라우저 자동화 검증 범위는 Chromium이며 실제 휴대폰과 Safari·Firefox는 별도 검증이 필요합니다.

[실행 안내와 정책 상세](문서/README.md) · [요구사항과 설계 결정](문서/요구사항_및_실행계획.md) · [화면 설계 기준](docs/design-system.md) · [개발 작업 기록](docs/work-log.md)

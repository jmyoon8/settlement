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

처음에는 터미널에서 저장소를 내려받고 프로젝트 폴더로 이동하세요. 이미 내려받았다면 `package.json`이 있는 폴더에서 시작합니다.

```bash
git clone https://github.com/jmyoon8/settlement.git
cd settlement
```

**화면만 체험하려면 Docker로 실행한 뒤 [기본 로그인 계정](#기본-로그인-계정)으로 넘어가세요.** 코드를 수정하며 실행하려면 Node.js 방법을 사용하세요. 두 방법 모두 기본 포트가 3000이므로 하나만 실행합니다.

### Docker로 실행하기

Docker Compose가 있으면 아래 명령으로 앱과 PostgreSQL을 함께 실행합니다. 별도로 `.env.local`을 만들 필요가 없습니다. 실행 후 [로그인 화면](http://localhost:3000/login)을 엽니다.

```bash
docker compose up --build
```

첫 실행은 이미지 빌드와 데이터 초기화에 시간이 걸립니다. 종료하려면 터미널에서 `Ctrl+C`를 누르세요. 다시 실행할 때는 `docker compose up`을 사용합니다. DB는 Docker 볼륨에 보존됩니다.

### Node.js로 직접 실행하기

Node.js 24 이상과 PostgreSQL(18에서 검증)을 설치하고 PostgreSQL 서버를 시작합니다. 아래 예시는 로컬 기본 포트 `5432`를 사용합니다.

**1. 데이터베이스 만들기**

터미널에서 `psql -h 127.0.0.1 -U postgres -d postgres`를 실행하고 PostgreSQL 설치 시 정한 관리자 비밀번호를 입력합니다. 관리자 이름이 다르면 `-U postgres`의 `postgres`를 바꾸세요. pgAdmin에서는 **postgres → Query Tool**에서 아래 문장을 한 줄씩 실행해도 됩니다.

아래 SQL은 처음 한 번만 실행합니다. `change-me`를 직접 정한 앱용 비밀번호로 바꾸세요. 마지막 줄은 자동 테스트용 DB를 만듭니다.

```sql
CREATE ROLE settlement_app LOGIN PASSWORD 'change-me';
CREATE DATABASE settlement OWNER settlement_app ENCODING 'UTF8' TEMPLATE template0;
CREATE DATABASE settlement_test OWNER settlement_app ENCODING 'UTF8' TEMPLATE template0;
```

SQL 실행 후 `psql`에서는 `\q`를 입력해 터미널로 돌아옵니다.

**2. 환경 변수 설정하기**

프로젝트 루트에 `.env.local`이 없으면 [`.env.example`](.env.example)을 복사합니다. PowerShell에서는 `Copy-Item .env.example .env.local`, macOS와 Linux에서는 `cp .env.example .env.local`을 실행합니다.

```dotenv
DATABASE_URL=postgresql://settlement_app:change-me@127.0.0.1:5432/settlement
TEST_DATABASE_URL=postgresql://settlement_app:change-me@127.0.0.1:5432/settlement_test
JWT_SECRET=
```

기본 설정이라면 **두 줄의 `change-me`만 1단계에서 만든 `settlement_app` 비밀번호로 바꾸고 `JWT_SECRET=`은 비워 두면 됩니다.**

- `DATABASE_URL`은 앱과 DB 초기화에 필요합니다. PostgreSQL 주소나 포트가 다르면 `127.0.0.1:5432`도 바꾸세요. 비밀번호에 `@`, `/`가 포함되면 연결 주소에서는 각각 `%40`, `%2F`로 적습니다.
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

### 기본 로그인 계정

회원가입 없이 [로그인 화면](http://localhost:3000/login)에서 계정을 선택하거나 아래 값을 입력하세요. PostgreSQL 접속 계정과 웹 로그인 계정은 별개입니다.

| 역할 | 아이디 | 비밀번호 |
|---|---|---|
| 대표 | `owner` | `owner1234` |
| 정산 담당 | `accountant` | `accountant1234` |
| 보기 전용 | `viewer` | `viewer1234` |
| 처방 담당 | `prescriber` | `prescriber1234` |
| 딜러 1~10 | `dealer1` ~ `dealer10` | 아이디 뒤에 `234`를 붙입니다. 예를 들어 `dealer1`은 `dealer1234`입니다. |

Docker와 `npm run db:setup` 모두 첫 설정 때 기본 계정 14개를 `demo_accounts`에 등록합니다. 비밀번호는 DB에 해시로 저장하며 로그인 화면에는 체험용 비밀번호가 공개됩니다. 실제 업무 데이터에는 이 체험 계정을 사용하지 마세요.

### 실행 후 확인하기

빈 DB에는 제약사 6곳, 딜러 10명, 계약 요율 28건, 처방 40건이 자동으로 들어갑니다. 2026년 10월은 처방 11건과 확정 정산 9건, 11월은 처방 29건과 미확정 정산 25건입니다. 기존 DB에서는 입력한 자료가 유지되므로 숫자가 다를 수 있습니다.

1. [로그인 화면](http://localhost:3000)에서 대표 계정을 선택하고 2026년 11월 정산 내역을 엽니다.
2. [딜러 1의 지급 기준 미충족 내역](http://localhost:3000/owner/2026-11?dealer=d-01&met=no)에서 다온약품과 한빛제약 두 건의 계산 근거를 확인합니다.
3. 로그아웃한 뒤 딜러 1로 로그인합니다. 11월 내역에는 본인의 네 건만 표시됩니다. 10월로 이동하면 확정된 정산도 확인할 수 있습니다.

4. 처방 담당으로 로그인하면 처방 목록에서 한 건씩 입력하거나 엑셀 표를 붙여 넣을 수 있습니다. 연습할 때는 미확정인 달을 선택하세요. 대표 계정으로 정산을 확정하면 그 달의 처방을 수정할 수 없습니다.

### 실행이 안 될 때

| 증상 | 확인할 내용 |
|---|---|
| DB 연결 실패 | PostgreSQL 실행 상태와 `.env.local`의 주소, 포트, 사용자명, 비밀번호를 확인합니다. |
| 테이블이 없거나 업데이트 후 로그인이 안 됨 | Node.js로 실행 중이면 프로젝트 폴더에서 `npm run db:setup`을 실행하고 개발 서버를 다시 시작합니다. Docker라면 `docker compose up --build`로 다시 빌드합니다. |
| 로그인 시 키 길이 오류 | `JWT_SECRET=`을 비워 두거나 위 명령으로 만든 키를 넣고 서버를 재시작합니다. |
| 3000번 포트 사용 중 | 기존 서버를 종료하거나 `npm run dev -- -p 3001`로 실행한 뒤 [3001번 로그인 화면](http://localhost:3001/login)을 엽니다. |

### Docker 초기화 검사

[GitHub Actions의 CI](https://github.com/jmyoon8/settlement/actions/workflows/ci.yml)에서 실행 기록을 열고 **docker** 작업을 선택하세요. PR과 master 푸시마다 독립된 빈 DB로 시작합니다. 제약사, 딜러, 요율, 처방, 확정 내역을 원본과 대조하고 14개 계정의 로그인과 대표의 월별 정산 건수, 11월 합계를 검사합니다. 초기화를 한 번 더 실행한 뒤 같은 검사를 반복합니다.

로컬에서도 Docker로 앱을 실행한 상태에서 아래 명령으로 검사할 수 있습니다. 초기 예시 데이터 기준이므로 직접 수정한 DB에서는 실패할 수 있습니다. 검사 중 체험 계정으로 로그인하고 로그아웃합니다.

```bash
docker compose exec -T app node --input-type=module < tests/docker-smoke.mjs
```

PowerShell에서는 `Get-Content -Raw -Encoding utf8 tests/docker-smoke.mjs | docker compose exec -T app node --input-type=module`을 실행하세요.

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

# 역할별 정산 시스템

Node.js 24 이상과 PostgreSQL이 필요합니다. 데이터베이스를 만들고 `.env.example` 을 `.env.local` 로 복사해 채우는 방법은 [문서의 README](문서/README.md#실행)에 있습니다.

```
npm ci
npm run db:setup   # 표를 만들고 예시 자료를 넣습니다
npm run dev     # http://localhost:3000 을 열고 화면에 있는 계정으로 로그인합니다
npm run check   # 타입 검사, 린트, 시험
```

문서는 [문서](문서/) 폴더에 모았습니다.

1. [README](문서/README.md): 실행과 시험, 누가 무엇을 보나, 직접 정한 것, 한계
2. [오류를 줄인 방법](문서/ERROR_PREVENTION.md)
3. [AI 작업 방식](문서/AI_WORKFLOW.md)
4. [요구사항과 실행계획](문서/요구사항_및_실행계획.md)
5. [개발과 시험의 과정](docs/development-record.md)

// UserPromptSubmit: CLAUDE.md 라우팅을 빠뜨리지 않게 맞을 만한 줄을 짚어 준다. 실제 표는 CLAUDE.md 한 곳에만 있다.
import { readFileSync } from 'node:fs';

const { prompt = '' } = JSON.parse(readFileSync(0, 'utf8'));
const text = prompt.trim();
// 슬래시 명령과 백그라운드 알림은 사용자가 새로 시킨 일이 아니다
if (!text || text.startsWith('/') || text.includes('<task-notification>')) process.exit(0);

const ROUTES = [
  ['정산 계산 · 공개 범위 · 확정', /정산|수수료|지급|처방|권한|역할|공개 ?범위|가려|가리|숨[기긴겨김]|유출|확정|금액|딜러|policy|settle/i],
  ['API · 서버 코드', /\bapi\b|라우트|엔드포인트|서버|route handler/i],
  ['화면 만들기', /화면|페이지|컴포넌트|버튼|\bui\b|디자인|레이아웃|모바일|반응형|shadcn|tailwind|테일윈드|zustand|주스탄[드스]/i],
  ['화면 점검 · 접근성', /접근성|\bux\b|(화면|ui|디자인).{0,8}(점검|검토|리뷰)/i],
  ['테스트 쓰기', /테스트|경계값|\btdd\b/i],
  ['버그 · 오류 · 실패한 검사', /버그|오류|에러|안 ?[돼되]|깨[져졌지]|고장|실패|\berror\b|\bbug\b/i],
  ['계획 · 설계 검토', /grill|(계획|설계|플랜|\bplan\b).{0,12}(검토|점검|따져|짜)/i],
  ['코드 리뷰', /리뷰|코드.{0,6}(검토|봐)|\breview\b/i],
  ['확인 · 마무리', /확인해|검증|마무리|잘 ?되는지|\bqa\b/i],
  ['여러 파일의 이름 · 문구 바꾸기', /(이름|문구|용어).{0,8}(바꾸|바꿔|변경|통일)/i],
  ['README · 문서', /readme|리드미/i],
  ['Next.js · 라이브러리 사용법', /사용법|어떻게 (써|쓰)|공식 ?문서/i],
];
const hits = ROUTES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);

console.log(
  [
    '[프롬프트 라우팅] 작업 요청이면 첫 도구를 쓰기 전에 CLAUDE.md 1절의 라우팅 결과 표(모델·이성, 스킬, 룰, 에이전트, 플러그인, MCP)를 사용자에게 먼저 보이고, 표에 적은 에이전트에게 실제로 맡긴다(직접 하는 일이면 스킬을 연다). 질문이나 짧은 대답이면 표 없이 답한다.',
    hits.length ? `낱말로 짚은 후보 줄: ${hits.join(' / ')}. 후보일 뿐이니 뜻을 보고 고른다.` : '낱말로 짚은 후보가 없다. 뜻을 보고 고른다.',
  ].join('\n'),
);

// PreToolUse: 되돌리기 어려운 실수를 막는다. 실수 방지용이지 보안 경계는 아니다.
import { readFileSync } from 'node:fs';

const { tool_input: input = {} } = JSON.parse(readFileSync(0, 'utf8'));
const file = String(input.file_path ?? '').replaceAll('\\', '/');
const command = String(input.command ?? '');
const at = String.raw`(?:^|[;&|\n(])\s*(?:rtk\s+(?:bypass\s+)?)?`;

const deny = (reason) => {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } }));
  process.exit(0);
};

// 명령 자리에서 그 파일을 실제로 바꿀 때만 막는다. 글이나 코드에 이름이 나온 것은 지나간다
const writesConfirmed = new RegExp(String.raw`>\s*["']?[^\s"'>]*data[\\/]confirmed\.json|(?:${at}|\|\s*)(?:tee|rm|mv|cp|sed\s+-i|Set-Content|Out-File|Remove-Item)\s[^\n;|&]*data[\\/]confirmed\.json`, 'i');
if (/\/data\/confirmed\.json$/i.test(file) || writesConfirmed.test(command))
  deny('빈 DB 에 넣는 확정 사본의 원본이라 손으로 바꾸지 않아요. 확정은 npm run confirm 으로 DB 에 하고, 꼭 바꿔야 하면 사용자에게 부탁하세요.');
if (/\/(package-lock\.json|next-env\.d\.ts)$/.test(file) || /\/(node_modules|\.next)\//.test(file))
  deny('도구가 만드는 파일이에요. 직접 고치지 말고 npm 이나 next 명령으로 바꾸세요.');
if (new RegExp(`${at}git\\s+(?:push\\b[^\\n;|&]*(?:--force|\\s-f\\b)|reset\\s+[^\\n;|&]*--hard|clean\\s+-\\w*f)`).test(command))
  deny('작업이나 기록을 지우는 git 명령이에요. 사용자가 직접 돌리게 하세요.');
// 이 도구의 셸에서는 set -e 가 듣지 않아, 앞의 스크립트가 실패해도 커밋이 돈 일이 두 번 있었다
const commit = new RegExp(`${at}git\\s+commit\\b`).exec(command);
const before = command.slice(0, commit?.index ?? 0);
if (commit && new RegExp(`${at}(?:python3?|node|npm|npx|sed\\s+-i)\\b`).test(before) && /[;\n]/.test(command.slice(0, commit.index + commit[0].length)))
  deny('검사나 스크립트가 실패해도 커밋이 돌 수 있어요. && 로만 잇거나, 결과를 본 뒤 다른 호출로 커밋하세요.');
// Read 도구의 .env 금지를 셸의 cat 으로 지나친 일이 있었다. node --env-file 처럼 값을 찍지 않는 것은 지나간다
if (new RegExp(`(?:${at}|\\|\\s*)(?:(?:cat|head|tail|less|more|type|Get-Content|gc|git\\s+show)\\s(?:[^\\n;|&>]*[\\s/\\\\"':])?|(?:sed|awk|grep|rg)\\s[^\\n;|&>]*[\\s/\\\\])\\.env(?:\\.[\\w-]+)*(?:[\\s"';|&)]|$)`, 'i').test(command))
  deny('.env 파일은 셸로도 읽지 않아요. 예시 파일도 같아요. 고칠 것이 있으면 사용자에게 줄을 알려 주세요.');
if (new RegExp(`${at}(?:rm|Remove-Item)\\s[^\\n;|&]*[\\s/\\\\"']\\.git(?:[\\s/\\\\"']|$)`, 'i').test(command))
  deny('.git 에 작업 기록이 있어요. 지우지 마세요.');

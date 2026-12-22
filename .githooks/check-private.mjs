import { execFileSync } from 'node:child_process';

// 밖에서 가져온 스킬과 잠금 파일에는 만든 사람의 메일이 있어 뺀다. 글꼴은 압축된 덩어리라 아무 글자나 메일처럼 보인다
const SKIP = ['package-lock.json', 'skills-lock.json', '.claude/skills/shadcn', '.claude/skills/vercel-react-best-practices', '.claude/skills/web-design-guidelines', '.claude/skills/systematic-debugging', '.claude/skills/test-driven-development', '*.woff2'];
const ALLOWED_MAIL = /^(noreply@anthropic\.com|.+@example\.com)$/i;
const PATTERNS = [
  ['개인 메일함 링크', /mail\.google\.com\/mail\/\S+/i],
  ['키나 토큰', /\b(sk-[\w-]{20,}|gh[pousr]_\w{30,}|AKIA[0-9A-Z]{16})\b|-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

const diff = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--cached', '--text', '--unified=0', '--no-color', '--', '.', ...SKIP.map((p) => `:(exclude)${p}`)], { encoding: 'utf8', maxBuffer: 1 << 28 });
let file = '';
const found = [];
for (const line of diff.split('\n')) {
  if (line.startsWith('+++ ')) file = line.slice(6);
  else if (line.startsWith('+')) {
    for (const [name, pattern] of PATTERNS) if (pattern.test(line)) found.push(`${file}: ${name}`);
    for (const mail of line.match(/[\w.+-]+(?:@|%40)[\w-]+\.[\w.]*\w/g) ?? []) if (!ALLOWED_MAIL.test(mail.replace('%40', '@'))) found.push(`${file}: 메일 주소`);
  }
}
if (found.length) {
  console.error(`커밋을 막았어요. 개인 정보나 키로 보이는 줄이 있어요.\n${[...new Set(found)].join('\n')}`);
  process.exit(1);
}

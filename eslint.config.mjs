import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// 계층 경계: app·components → (HTTP) → server → views → domain. 안쪽은 바깥쪽을 모른다 (CLAUDE.md 4절)
const layer = (files, group, message) => ({
  files,
  rules: { "no-restricted-imports": ["error", { patterns: [{ group, message }] }] },
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // .claude/rules/ui.md 의 색·간격 규칙. 글로만 두었더니 어겨서 린트로 잡는다
    files: ["src/app/**/*.tsx", "src/components/**/*.{ts,tsx}"],
    ignores: ["src/components/ui/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...["Literal[value=/PATTERN/]", "TemplateElement[value.raw=/PATTERN/]"].flatMap((selector) => [
          {
            selector: selector.replace("PATTERN", "(^|[\\s:])space-[xy]-"),
            message: "space-x/y 대신 flex 와 gap 을 쓰세요.",
          },
          {
            selector: selector.replace(
              "PATTERN",
              "(^|[\\s:])(bg|text|border|ring|fill|stroke)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-[0-9]",
            ),
            message: "고정 색 대신 bg-primary, text-muted-foreground 같은 토큰을 쓰세요.",
          },
        ]),
      ],
    },
  },
  layer(
    ["src/domain/**"],
    ["react", "react-dom", "next", "next/*", "node:*", "fs", "pg", "**/server/*", "**/views/*", "**/app/*", "**/components/*"],
    "domain 은 순수 함수만 둡니다. 바깥 계층이나 파일, DB 접근을 가져오지 마세요.",
  ),
  layer(
    ["src/views/**"],
    ["react", "react-dom", "next", "next/*", "node:*", "fs", "pg", "**/server/*", "**/app/*", "**/components/*"],
    "views 는 가린 결과를 글자로 바꾸기만 합니다. domain 만 가져오세요.",
  ),
  layer(
    ["src/server/**"],
    ["react", "react-dom", "next", "next/*", "**/app/*", "**/components/*"],
    "server 는 Next 와 화면을 모릅니다. Route Handler 가 불러 씁니다.",
  ),
  layer(
    ["src/app/**/*.tsx", "src/app/view.ts", "src/lib/**", "src/components/**"],
    ["**/server/*", "**/domain/*", "node:*", "pg"],
    "화면은 정산 API 로만 자료를 받습니다. 가리기 전 값이 브라우저로 갈 수 있어 막습니다.",
  ),
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".claude/**",
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;

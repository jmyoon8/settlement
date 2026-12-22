---
paths:
  - "src/app/**/*.tsx"
  - "src/app/**/*.css"
  - "src/components/**"
---

# 화면 (shadcn · Tailwind v4)

- 색·글자 크기·간격·부품의 기준은 `docs/design-system.md` 다. 화면을 고치기 전에 읽고, 값의 원본은 `src/app/globals.css` 토큰 한 곳에 둔다. 새 값이 필요하면 토큰과 문서를 함께 고친다.
- 직접 만들기 전에 `src/components/ui/` 를 보고, 없으면 `npx shadcn@latest add 이름` 으로 더한다.
- 이 프로젝트의 shadcn 은 Radix 가 아니라 **Base UI** 다. `asChild` 가 아니라 `render` 를 쓴다.
- `src/components/ui/` 는 되도록 고치지 않는다. 우리 쓰임은 `src/components/` 의 화면별 폴더에서 감싼다. 더한 파일이 strict 타입에 걸리면 그 파일을 고치고, tsconfig 를 느슨하게 하지 않는다.
- 부품은 쓰는 화면의 폴더에 둔다: `layout`(머리줄), `login`, `dashboard`, `settlement`(정산 내역), `prescription`(처방 담당). 두 폴더 이상이 쓰게 되면 `common` 으로 옮긴다. 똑같은 클래스 묶음이 두 곳에 생기면 `src/components/styles.ts` 에, 순수 함수는 `src/lib` 에 모은다. 묶어서 다시 내보내는 `index.ts` 는 만들지 않는다.
- 색은 `bg-primary`·`text-muted-foreground` 같은 토큰만 쓴다. `bg-blue-500` 과 `dark:` 색 덮어쓰기는 쓰지 않는다.
- Tailwind v4 는 `tailwind.config` 가 없다. 토큰은 `src/app/globals.css` 의 `@theme` 에 더한다.
- 조건부 클래스는 `cn()` 으로, 간격은 `space-y-*` 대신 `gap-*` 으로 준다.
- 표의 칸은 짧은 자료면 가운데, 긴 자료(거래처)면 왼쪽이고, 머리글은 예외 없이 가운데다(사용자가 정함). 숫자는 `tabular-nums` 로, 가장 긴 숫자 폭의 덩어리를 가운데에 두고 그 안에서 끝자리를 맞춘다. 칸 너비 조절은 `common/column-handles.tsx` 를 쓴다. 글자는 `src/views/format.ts` 의 `won`·`percent`·`cellText` 로 만들고 화면에서 새로 짓지 않는다.
- 딜러는 휴대폰에서 보는 50대다. 「글자 크게」(html 글자 크기 120%)가 기본이고, 휴대폰에서는 본문 18px 이상, 누르는 곳은 높이 44px 이상이다. 크기는 모두 rem 으로 적어야 함께 커진다. 다른 역할은 보통 크기가 기본이고 같은 단추로 바꾼다.
- 휴대폰에는 꼭 필요한 것만 둔다: 언제 → 얼마 → 찾기 → 목록. 카드는 이름·거래처·가장 중요한 금액만 보이고 나머지는 눌러서 여는 상세에 둔다. 카드 바깥 여백은 없다.
- 표와 카드가 바뀌는 폭은 Tailwind 의 `xl:` 이 아니라 `fits-table:` 로 적는다(칸 수와 글자 크기에 따라 다르다).
- 위계는 크기로만 만들지 않는다. 화면마다 가장 큰 금액은 하나이고, 나머지는 굵기와 색으로 낮춘다. 글자 단계는 KRDS 구조의 토큰(`heading-*`·`body-*`)만 쓴다.
- 표는 역할과 상관없이 `SettlementTable` 하나를 쓰고 좌우 스크롤이 없다. 긴 이름은 「…」와 툴팁으로 줄이지만 **금액은 줄이지 않는다.** 잘린 숫자는 다른 금액으로 읽힌다.
- 자료가 바뀔 때 화면을 비우지 않는다. 이전 내용을 두고 위쪽 로딩바로 알린다.
- 화면 문구는 `src/components/copy.ts` 에 모으고 「합니다」체로 쓴다. 정산을 처음 보는 사람이 모르는 낱말(절사, 수령액)은 쓰지 않는다.
- 화면이 스스로 주소를 옮기거나 새로 고치는 코드는 횟수를 막는다. 조건이 계속 맞으면 끝없이 다시 열린다. 실제로 그런 일이 있었다(`tests/settlement-api.test.ts` 가 막는다).
- 화면마다 불러오는 중·비어 있음·오류 상태를 만든다. 입력에는 라벨을, 아이콘만 있는 버튼에는 `aria-label` 을 붙인다.

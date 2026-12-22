import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 개발 서버가 안내하는 Network 주소나 휴대폰으로 열어도 화면이 멈추지 않게 내부망 주소를 허용한다
  allowedDevOrigins: ["127.0.0.1", "192.168.*.*", "10.*.*.*", "172.*.*.*", "169.254.*.*"],
  // 왼쪽 아래 개발 표시가 휴대폰 폭에서 금액을 가린다. 오류 창은 그대로 뜬다
  devIndicators: false,
  cacheComponents: true,
  partialPrefetching: true,
  // 켜 두면 개발 서버가 API 코드를 고쳐도 옛 코드로 답한다(Next 16.5.1 에서 확인). 옛 응답 때문에 화면이 끝없이 다시 열린 일이 있었다
  experimental: { turbopackServerFastRefresh: false },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

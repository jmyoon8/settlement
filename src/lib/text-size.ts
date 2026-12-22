// 글자 크기. 딜러는 처음부터 크게, 나머지는 보통이고, 한 번 바꾸면 마지막에 고른 값을 쓴다.
// 한 브라우저에서 계정을 바꿔도 섞이지 않게 계정마다 따로 남긴다. 크기 값은 globals.css 의 html[data-text="large"] 에 있다.

/** 주소로 계정을 안다. 남의 주소는 proxy 가 돌려보내므로 주소의 역할·딜러가 곧 로그인한 계정이다 */
const KEY = `'settlement-text:'+(/^\\/dealer\\/(?:dashboard\\/)?([^/]+)/.exec(location.pathname)||/^\\/([^/]+)/.exec(location.pathname)||[,''])[1]`;

/** 화면을 그리기 전에 도는 코드. 작게 그렸다가 커지며 밀리지 않게 한다 */
export const TEXT_SIZE_SCRIPT = `{let s=null;const d=document.documentElement.dataset;d.textKey=${KEY};try{s=localStorage.getItem(d.textKey)}catch{}if(s?s==='large':location.pathname.startsWith('/dealer/'))d.text='large'}`;

export function toggleTextSize() {
  const { dataset } = document.documentElement;
  if (dataset.text) delete dataset.text;
  else dataset.text = 'large';
  // 저장을 막은 브라우저에서도 지금 화면은 바뀐다
  try {
    localStorage.setItem(dataset.textKey ?? '', dataset.text ?? 'normal');
  } catch {}
}

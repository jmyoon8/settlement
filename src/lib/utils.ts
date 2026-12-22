import { createCn } from 'cn/config';

// globals.css 의 글자 크기 이름. 알려 주지 않으면 text-body-sm 을 색으로 보고 뒤의 색 클래스가 크기를 지운다
export const cn = createCn({
  extend: { classGroups: { 'font-size': [{ text: ['heading-lg', 'heading-md', 'heading-sm', 'body-md', 'body-sm', 'body-xs'] }] } },
});

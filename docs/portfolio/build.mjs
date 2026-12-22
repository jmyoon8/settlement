import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

// 포트폴리오 PDF 를 만든다: node docs/portfolio/build.mjs
const at = (name) => fileURLToPath(new URL(name, import.meta.url));
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(at('index.html')).href);
if ((await page.content()).includes('{{')) throw new Error('채우지 않은 자리가 있다');
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: at('settlement-portfolio.pdf'), preferCSSPageSize: true, printBackground: true, tagged: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font-size:8px;color:#5b6577"><span class="pageNumber"></span></div>' });
await browser.close();

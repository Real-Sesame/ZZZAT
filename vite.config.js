import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

// GitHub Pages 주소: https://real-sesame.github.io/ZZZAT/
const BASE = '/ZZZAT/';
const SITE = 'https://real-sesame.github.io' + BASE;
const NAME = '젠존제 AUTO TEAM MAKER';

const J = f => JSON.parse(readFileSync(resolve('src/data', f), 'utf8'));

// 보안 정책(CSP): 이 사이트 · 폰트 외의 스크립트 · 연결을 막음
const CSP = `<meta http-equiv="Content-Security-Policy" content="${[
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net",
  "font-src 'self' data: https://fonts.gstatic.com https://cdn.jsdelivr.net",
  "img-src 'self' data: blob:",
  "connect-src 'self'", "manifest-src 'self'",
  "object-src 'none'", "base-uri 'self'", "form-action 'self'"
].join('; ')}">`;
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// 페이지마다 제목 · 설명 · 미리보기 태그를 바꿔 끼움 (레퍼런스와 같은 방식)
function withMeta(html, { path, title, desc, image }) {
  const full = title ? `${title} · ${NAME}` : NAME;
  const meta = [
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(SITE + path)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(NAME)}">`,
    `<meta property="og:title" content="${esc(full)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    image ? `<meta property="og:image" content="${esc(SITE + image)}">` : ''
  ].filter(Boolean).join('\n');
  return html
    .replace('<meta charset="UTF-8">', '<meta charset="UTF-8">\n' + CSP)
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(full)}</title>`)
    .replace(/\n?<meta name="description"[^>]*>/g, '')
    .replace('</head>', meta + '\n</head>');
}

export default defineConfig({
  base: BASE,
  build: {
    outDir: 'dist',
    assetsDir: 'static',
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        // 게임 데이터는 따로 묶음: 코드만 바뀐 업데이트에서는 브라우저에 저장된 데이터를 그대로 씀
        manualChunks(id) { if (/[\\/]src[\\/]data[\\/]/.test(id)) return 'data'; }
      }
    }
  },
  plugins: [{
    // 주소마다 실제 페이지 파일을 만들어 둠: 바로 들어와도 정상 응답 + 링크 미리보기
    name: 'pages',
    closeBundle() {
      const dist = resolve('dist');
      const html = readFileSync(resolve(dist, 'index.html'), 'utf8');
      const write = (file, meta) => { const f = resolve(dist, file); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, withMeta(html, meta)); };
      const HOME = { path: '', title: '', desc: '젠레스 존 제로 보유 에이전트로 위험한 강습전 · 시유 방어전 3파티를 추가 능력 · 약점 속성까지 맞춰 자동 편성' };
      write('index.html', HOME); write('404.html', HOME);
      const pages = [
        ['builder', '파티 편성', '보유 에이전트로 겹치지 않는 1~3파티를 추가 능력 · 구성 · 약점 속성 · 콘텐츠 버프로 자동 편성합니다.'],
        ['content', '이번 콘텐츠', '위험한 강습전 · 시유 방어전 방별 보스 · 약점 · 저항 · 버프 한눈에 보기'],
        ['agents', '에이전트', '젠레스 존 제로 에이전트 특성 · 속성 · 진영 · 추가 능력 조건'],
        ['synergy', '추가 능력 · 진영', '추가 능력 발동 조건 · 진영별 · 속성별 에이전트 정리'],
        ['guide', '가이드', '엔드 콘텐츠 3파티 짜는 기본 규칙']
      ];
      for (const [p, t, d] of pages) write(`${p}.html`, { path: p, title: t, desc: d });
      const ch = J('characters.json');
      for (const c of ch.list) write(`agent/${c.id}.html`, { path: `agent/${c.id}`, title: c.name, desc: `${c.name} 추가 능력 발동 조건 · 켜 주는 동료 · 추천 편성`, image: existsSync(resolve('public/img/agents', c.id + '.webp')) ? `img/agents/${c.id}.webp` : '' });
    }
  }]
});

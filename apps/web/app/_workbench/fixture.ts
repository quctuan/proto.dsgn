import { buildSrcdoc } from '../../src/runtime/srcdoc';
import { screenLabel } from '../../src/user-flow/model';

export type Screen = string;
export const atlasScreens = ['home', 'guide'] as const;
export const screenName = (screen: Screen) => {
  if (screen === 'home') return 'Overview';
  if (screen === 'guide') return 'Trail detail';
  if (/\.(tsx|jsx)$/i.test(screen)) {
    const base = screen.split('/').pop()?.replace(/\.(tsx|jsx)$/i, '') ?? screen;
    return `React · ${base}`;
  }
  return screenLabel(screen);
};

const navigation = `<header><a class="wordmark" href="#home" data-route="home">▲ &nbsp; ATLAS</a><a href="#guide" data-route="guide">Trail guide ↗</a></header>`;

export const initialFiles = {
  'index.html': `${navigation}
<main>
  <div class="hero">
    <div class="intro">
      <p class="eyebrow">FIELD GUIDE &nbsp; / &nbsp; 01</p>
      <h1>Go where the<br> map ends.</h1>
      <p class="description">A field guide to the high country. Find a trail, pack light, and make a little room for the unexpected.</p>
      <a class="cta" href="#guide" data-route="guide">Explore the guide <span>↗</span></a>
    </div>
    <figure><img src="/workbench-demo/atlas-mountains.jpg" alt="Rocky mountain range in the high country"><figcaption>01 / THE HIGH COUNTRY</figcaption></figure>
  </div>
  <footer><span>48° 42′ N &nbsp; / &nbsp; 121° 06′ W</span><span>THE ATLAS FIELD SERIES</span></footer>
</main>`,
  'trail.html': `${navigation}
<main>
  <div class="hero">
    <div class="intro">
      <p class="eyebrow">TRAIL 01 &nbsp; / &nbsp; ALPINE</p>
      <h1>The granite<br> traverse.</h1>
      <p class="description">Follow the ridge above the tree line. Bring layers, enough water, and time to stop along the way.</p>
      <a class="cta" href="#home" data-route="home">← Back to overview</a>
    </div>
    <figure><img src="/workbench-demo/atlas-mountains.jpg" alt="The granite traverse ridge"><figcaption>8.4 KM &nbsp; / &nbsp; +620 M</figcaption></figure>
  </div>
  <footer><span>ALLOW 4–5 HOURS</span><span>THE ATLAS FIELD SERIES</span></footer>
</main>`,
  'styles.css': `* { box-sizing: border-box }
body { margin: 0; color: #2d3027; background: #f3efe4; font-family: system-ui, sans-serif; }
a { color: inherit; text-decoration: none; }
header { display: flex; align-items: center; justify-content: space-between; padding: 24px clamp(22px, 5vw, 66px); border-bottom: 1px solid #ded8ca; font-size: 13px; }
.wordmark { font-weight: 850; letter-spacing: .18em; }
main { padding: 0 clamp(22px, 5vw, 66px); }
.hero { display: grid; grid-template-columns: .96fr 1.04fr; align-items: center; gap: clamp(24px, 5vw, 76px); padding: clamp(28px, 5vw, 64px) 0; }
.eyebrow, figcaption, footer { font: 10px ui-monospace, monospace; letter-spacing: .12em; }
.eyebrow { color: #676c52; margin: 0 0 20px; }
h1 { font: 500 clamp(44px, 7.5vw, 108px)/.95 Georgia, serif; letter-spacing: -.065em; margin: 0 0 24px; }
.description { color: #55594d; font-size: 13px; line-height: 1.7; max-width: 28ch; margin: 0 0 25px; }
.cta { display: inline-flex; gap: 22px; align-items:center; background: #323b29; color: white; padding: 12px 15px; font-size: 12px; }
.cta:hover { background: #535d42; }
figure { position: relative; margin: 0; height: clamp(245px, 43vw, 560px); background: #ccc4ae; }
img { width: 100%; height: 100%; object-fit: cover; }
figcaption { position: absolute; bottom: 0; left: 0; color: #f4efe1; background: #2c3528; padding: 9px 10px; }
footer { display: flex; justify-content: space-between; gap: 10px; padding: 16px 0; border-top: 1px solid #ded8ca; color: #626851; }
@media (max-width: 530px) { .hero { grid-template-columns: 1fr; } figure { height: 230px; } }
`,
};

export type Files = Record<string, string>;
export type FileName = string;

export function screenFile(screen: Screen): string {
  return screen === 'home' ? 'index.html' : screen === 'guide' ? 'trail.html' : screen;
}

export function renderScreen(files: Files, screen: Screen, baseHref?: string, freezeMotion = false) {
  const file = screenFile(screen);
  const source = files[file];
  if (source === undefined) return '';
  if (/\.(tsx|jsx)$/i.test(file)) {
    const safeTitle = screenName(screen).replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const safeFile = file.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f8fafc;color:#0f172a;font-family:'Inter',system-ui,-apple-system,sans-serif;padding:32px;box-sizing:border-box}.card{max-width:460px;width:100%;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 4px 16px rgba(15,23,42,.06)}.badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:#eff6ff;color:#1d4ed8;font-size:11px;font-weight:600;margin-bottom:14px}h1{margin:0 0 8px;font-size:20px;font-weight:700;letter-spacing:-.02em}p{margin:0;font-size:13px;line-height:1.6;color:#475569}code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:#f1f5f9;padding:2px 6px;border-radius:6px;color:#0f172a}</style></head><body><div class="card"><div class="badge">React + Tailwind v4 + shadcn/ui</div><h1>${safeTitle}</h1><p>Interactive live preview for <code>${safeFile}</code> runs in the <strong>Preview</strong> tab with direct Tailwind AST visual editing and pre-installed shadcn/ui components.</p></div></body></html>`;
  }
  if (!atlasScreens.some(key => key === screen)) {
    const directory = file.slice(0, file.lastIndexOf('/') + 1);
    return buildSrcdoc(source, { baseHref: baseHref && new URL(directory || './', baseHref).href, freezeMotion, blockFormNavigation: true });
  }
  const css = (files['styles.css'] ?? '').replace(/<\/style/gi, '<\\/style');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap" data-od-google-font="inter"><style>${css}
html,body,* { scrollbar-width: none; } html::-webkit-scrollbar,body::-webkit-scrollbar,*::-webkit-scrollbar { display: none; }</style></head><body>${source}</body></html>`;
}

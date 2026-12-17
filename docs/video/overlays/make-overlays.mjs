// Renders the film's title overlays (1920x1080 transparent PNGs) with the Edge browser via playwright-core.
// Usage (from client/, where playwright-core is installed): node ../docs/video/overlays/make-overlays.mjs
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync } from 'node:fs';
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', '..', '..', 'client', 'package.json'));
const { chromium } = require('playwright-core');
const icon = `data:image/svg+xml;base64,${Buffer.from(readFileSync(join(here, '..', '..', '..', 'client', 'public', 'icon.svg'))).toString('base64')}`;

const LOWER = [
  ['01', 'Missed-dose prediction', 'Logistic regression vs neural network (MLP), chosen by AUC'],
  ['02', '6-hour glucose forecast', 'Dense network vs LSTM sequence model · low / in range / high'],
  ['03', 'It learns you', 'Transfer learning · k-means habit profiles · active learning'],
  ['04', 'Computer vision', 'MobileNet pill & meal recognition · Tesseract prescription OCR'],
  ['05', 'Ask GlucoPal', 'Speech recognition · Naive Bayes intent model · entity extraction'],
  ['06', 'Explainable AI', 'Occlusion attribution: the “Why?” behind every prediction'],
  ['07', 'Digital twin + AI coach', 'Physiology simulation · counterfactual “smallest change” search'],
  ['08', 'Doctor report', 'Time in range · GMI (estimated HbA1c) · AGP · anomaly detection'],
  ['09', 'Safety first', 'Transparent safety rules stand beside every model'],
];
const css = `
  * { box-sizing: border-box; margin: 0; }
  body { width: 1920px; height: 1080px; background: transparent; font-family: 'Segoe UI', 'Inter', system-ui, sans-serif; color: #21342f; overflow: hidden; }
  .lower { position: absolute; left: 96px; bottom: 92px; display: flex; align-items: stretch; filter: drop-shadow(0 3px 2px rgba(90,60,25,.28)) drop-shadow(0 14px 22px rgba(90,60,25,.22)); }
  .num { background: #2f9b89; color: #fbf4e4; font-weight: 800; font-size: 40px; letter-spacing: .02em; padding: 26px 26px; border-radius: 22px 0 0 22px; display: grid; place-items: center; }
  .card { background: #fbf4e4; border-radius: 0 22px 22px 0; padding: 22px 36px 24px 30px; border-left: 3px solid #1d6b62; position: relative; }
  .card::after { content: ''; position: absolute; inset: 0; border-radius: inherit; background: radial-gradient(circle at 20% 30%, rgba(160,130,80,.07), transparent 60%), radial-gradient(circle at 80% 70%, rgba(160,130,80,.06), transparent 55%); pointer-events: none; }
  h1 { font-size: 52px; font-weight: 800; letter-spacing: -0.015em; line-height: 1.05; }
  p { font-size: 29px; font-weight: 500; color: #3c5a55; margin-top: 8px; }
  .center { position: absolute; inset: 0; display: grid; place-items: center; }
  .title { background: #fbf4e4; border-radius: 34px; padding: 44px 64px 46px; display: flex; align-items: center; gap: 40px; filter: drop-shadow(0 4px 3px rgba(90,60,25,.3)) drop-shadow(0 22px 34px rgba(90,60,25,.25)); }
  .title img { width: 170px; height: 170px; border-radius: 38px; }
  .title h1 { font-size: 112px; letter-spacing: -0.035em; }
  .title p { font-size: 36px; margin-top: 6px; }
  .end p.small { font-size: 26px; color: #5d7a76; margin-top: 18px; }
`;
const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${body}</body></html>`;
const browser = await chromium.launch({ channel: 'msedge' });
const pg = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
async function render(name, body) {
  await pg.setContent(page(body)); await pg.waitForTimeout(150);
  await pg.screenshot({ path: join(here, `${name}.png`), omitBackground: true });
  console.log('  ', name);
}
await render('title', `<div class="center"><div class="title"><img src="${icon}"><div><h1>GlucoPal</h1><p>The diabetes companion that learns your routine</p></div></div></div>`);
for (const [n, h, s] of LOWER) await render(`lower-${n}`, `<div class="lower"><div class="num">${n}</div><div class="card"><h1>${h}</h1><p>${s}</p></div></div>`);
await render('end', `<div class="center end"><div class="title"><img src="${icon}"><div><h1>GlucoPal</h1><p>It learns your routine, so you can live your life.</p><p class="small">14 AI techniques · a study project, not medical advice</p></div></div></div>`);
await browser.close();

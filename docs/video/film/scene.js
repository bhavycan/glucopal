/*
 * GlucoPal: "The AI garden", a papercraft explainer film (16:9, 1920x1080, 30 fps, ~139 s).
 *
 * PAPER SPEC
 * BRIEF    an advert / class-presentation film for GlucoPal, a diabetes habit app (study project). Voice-over explains
 *          every AI technique; music under it. Must-haves: the real app screens, the brand teal, every technique named.
 *          Must-nots: medical claims, gloss, grey shadows. References: the app's own screens and icon (the user's own art:
 *          the screens go on paper phone standees as laminated cutouts; the icon keeps its exact drop + pulse mark).
 * SUBJECT  a calm, morning "health garden" printed on pale sage paper; a winding cream path carries a teal glucose
 *          line (the app's pulse) past ten stations, one per idea: each a small pop-up scene + a giant paper phone.
 * STOCK    cream cardstock for every card, quiet fibre; kraft backs.
 * PALETTE  ground #dcdfca / #d2d8bf / lawn #c9d4ad / warm #e6e1c9; lead family teal #2f9b89 #1d6b62 #8fcdbf;
 *          accents amber #e2a240, coral #de6f55; blue #4d84bd; cream #f6ecd6; ink #21342f; leaves #5f9670 #7fa865
 *          #4f8a7a; path #f3ead3; shadow leak warm umber #8f6a3e.
 * LIGHT    warm morning key from the upper left (harness default azimuth), fill ~0.3, warm umber shadows.
 * LENS     fov from the harness, pitch 42-52, sharp band on each station, max blur default.
 * FORMAT   1920x1080 16:9, 30 fps; presentation screen (no platform safe areas).
 * GROUND   sage paper with lawn patches, flower-bed prints and drifts of grass ticks; a torn cream path with a teal
 *          glucose line printed down it (the leading line), forking nowhere: one route, station to station.
 * LAYOUT   S-shaped path through ten stations alternating sides; groups of trees, bushes, flower beds and rocks
 *          between them; clearings at each station for its scene.
 * MOTION   world rises once from flat at the start (ripple out from the first station); each later station's own
 *          props rise when the narration reaches them; one camera move per shot, cut between shots.
 * LIFE     butterflies at the flower beds, a bird flock, drifting blossom petals, cloud shadows.
 * TYPES    crosses (trees), layered cards (bushes, nested hills), box fold (cottage, clinic), prism fold (lighthouse),
 *          laminated cutouts (phones), single cards (props, people, emblem).
 * SOUND    paper flaps (kit) + a felt-piano score; the voice-over is mixed in afterwards.
 * BANNED   look.md section 12 tells; no countryside example parts; no text printed on the paper (titles go on top).
 */
import * as P2 from 'papercraft/lib/paperkit-2d.js';
import { boxFold, prismFold, imageCard } from 'papercraft/lib/paperkit-3d.js';
import { createLife } from 'papercraft/lib/paper-life.js';
import { polarCameraPos, checkContinuity, smootherstep } from 'papercraft/lib/paper-motion.js';
import { renderScoreOffline } from 'papercraft/lib/paper-music.js';
import { createHarness } from './harness.js';

// ---- 1. palette ----------------------------------------------------------------------------------------------------
const C = {
  ground: '#dcdfca', groundB: '#d2d8bf', warm: '#e6e1c9', lawn: '#c9d4ad', path: '#f3ead3',
  teal: '#2f9b89', tealD: '#1d6b62', tealL: '#8fcdbf', amber: '#e2a240', coral: '#de6f55', blue: '#4d84bd', blueL: '#9cc0e0',
  cream: '#f6ecd6', ink: '#21342f', leaf: '#5f9670', leafB: '#7fa865', leafC: '#4f8a7a', trunk: '#7b5538', blossom: '#f3c9c0',
  stone: '#b9b19b', wood: '#b48356', skin: '#d9a27c', skinB: '#a8714f', hair: '#3a2a24', plum: '#8a5a8c',
};
const { shade, mix, rgba } = P2;
const D = P2.draw2;

// ---- 2. the timeline: shots follow the narration (durations measured from the voice-over files) --------------------
const NARR = [12.12, 11.112, 10.824, 13.968, 15.216, 13.296, 9.456, 10.944, 10.104, 13.56];
const SHOTS = []; { let t = 0; NARR.forEach((d, i) => { const lead = i === 0 ? 2.2 : 0.6; const end = t + lead + d + 0.7 + (i === NARR.length - 1 ? 3.5 : 0); SHOTS.push({ start: t, voice: t + lead, end }); t = end; }); }
const FILM = SHOTS.at(-1).end;
window.__glucoFilm = { shots: SHOTS, duration: FILM };

// ---- 3. the path and the stations ----------------------------------------------------------------------------------
const CTRL = [[-56, 44], [-30, 36], [-4, 42], [22, 32], [40, 16], [28, 0], [4, 4], [-20, -4], [-42, -16], [-36, -34], [-12, -40], [14, -32], [38, -40], [54, -26]];
const PATH = P2.pathLine(CTRL);
const pts = PATH.pts;
const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
const LEN = cum.at(-1);
function along(f) {
  const s = f * LEN; let i = cum.findIndex((c) => c >= s); if (i <= 0) i = 1;
  const k = (s - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
  const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, z = pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k;
  const tx = pts[i][0] - pts[i - 1][0], tz = pts[i][1] - pts[i - 1][1], l = Math.hypot(tx, tz) || 1;
  return { x, z, tx: tx / l, tz: tz / l };
}
// each station sits beside the path, on the side that keeps it toward the camera's +z when possible
const STATIONS = Array.from({ length: 10 }, (_, i) => {
  const a = along(0.05 + i * 0.1); let nx = -a.tz, nz = a.tx;          // normal
  if (nz < 0) { nx = -nx; nz = -nz; }                                  // the +z side of the path: nearer the camera
  const side = i % 3 === 2 ? -1 : 1;
  const cx = a.x + nx * 8 * side, cz = a.z + nz * 8 * side;
  return { i, path: a, cx, cz, nx: nx * side, nz: nz * side };
});

// per shot: [azimuth from, to] (radians, 0 = camera on +z), [distance from, to], [pitch from, to], look offset toward
// the station's phone (fraction of the way from the scene's centre)
const MOVES = [
  { az: [-0.15, 0.12], dist: [78, 40], pitch: [56, 47], off: [0.5, 0.2] },
  { az: [0.35, 0.05], dist: [38, 33], pitch: [46, 44], off: [1.4, 0.2] },
  { az: [-0.3, 0.05], dist: [34, 38], pitch: [44, 47], off: [1.5, 0] },
  { az: [0.3, -0.05], dist: [42, 36], pitch: [48, 45], off: [1.6, 0] },
  { az: [-0.25, 0.1], dist: [36, 32], pitch: [45, 44], off: [1.6, 0] },
  { az: [0.28, -0.08], dist: [34, 31], pitch: [44, 43], off: [1.6, 0.2] },
  { az: [-0.3, 0.05], dist: [32, 35], pitch: [44, 46], off: [-1.6, 0.2] },
  { az: [0.25, -0.1], dist: [38, 33], pitch: [46, 44], off: [2.0, 0] },
  { az: [-0.25, 0.08], dist: [36, 33], pitch: [45, 44], off: [1.9, 0] },
  { az: [0.2, -0.1], dist: [34, 84], pitch: [45, 54], off: [0.5, 0] },
];
// every card faces the camera of the shot that shows it (the harness would turn them all toward the opening camera)
function faceYaw(x, z, jitter = 0) {
  let best = STATIONS[0], bd = Infinity;
  for (const st of STATIONS) { const d = Math.hypot(x - st.cx, z - st.cz); if (d < bd) { bd = d; best = st; } }
  const m = MOVES[best.i], az = (m.az[0] + m.az[1]) / 2, cx = best.cx + m.off[0] * 2 + Math.sin(az) * 30, cz = best.cz + m.off[1] * 2 + Math.cos(az) * 30;
  return Math.atan2(cx - x, cz - z) + jitter;
}
const H = createHarness({
  ground: C.ground, bounds: { x0: -92, x1: 92, z0: -84, z1: 74 }, autoOpen: false, roam: true, crossTurn: 40,
  view: { pitch: 48, dist: 46, target: [STATIONS[0].cx, 1.5, STATIONS[0].cz] },
  light: { leak: '#8f6a3e' },
});
const { THREE } = H;

// ---- 4. the printed ground -------------------------------------------------------------------------------------------
const pathDist = (x, z) => PATH.dist(x, z);
H.printGround(({ g, ppu, X, Z, rnd, washes, torn, bandOf, line, drifts }) => {
  washes([C.ground, C.groundB, C.ground, C.warm, C.groundB]);
  // lawn patches: torn pale-green paper
  const lawnRnd = P2.rng(5);
  for (let k = 0; k < 26; k++) {
    const cx = -84 + lawnRnd() * 168, cz = -78 + lawnRnd() * 148, rx = 6 + lawnRnd() * 9, rz = 4 + lawnRnd() * 6, n = 18;
    const poly = Array.from({ length: n }, (_, j) => { const a = j / n * 6.283, w = 1 + 0.12 * Math.sin(a * 3 + k); return [cx + Math.cos(a) * rx * w, cz + Math.sin(a) * rz * w]; });
    torn(poly, rgba(k % 3 ? C.lawn : mix(C.lawn, C.warm, 0.5), 0.7));
  }
  // the path: a torn cream strip, a soft greener fringe, grit, and the app's teal glucose line printed down the middle
  torn(bandOf(pts, 2.6), C.path);
  line(pts, 0.5, rgba(C.teal, 0.75));
  for (let k = 0; k < 2600; k++) {
    const p = pts[Math.floor(rnd() * pts.length)], x = p[0] + (rnd() - 0.5) * 4.4, z = p[1] + (rnd() - 0.5) * 4.4, r = (0.05 + rnd() * 0.07) * ppu;
    if (pathDist(x, z) > 2.4 || pathDist(x, z) < 0.5) continue;
    g.fillStyle = rnd() < 0.6 ? rgba(shade(C.path, -0.28), 0.5) : rgba('#fffaf0', 0.7);
    g.beginPath(); g.ellipse(X(x), Z(z), r * 1.3, r, rnd() * 3, 0, 7); g.fill();
  }
  // a pulse blip printed on the line every so often (the app's mark), and dose dots along the way
  for (let s = 6; s < LEN - 4; s += 9) {
    const a = along(s / LEN), nx = -a.tz, nz = a.tx, u = 1.4;
    const blip = [[-1.6, 0], [-0.6, 0], [-0.2, 0.9], [0.4, -1.1], [0.8, 0.5], [1.6, 0]].map(([p, q]) => [a.x + a.tx * p * u + nx * q * u, a.z + a.tz * p * u + nz * q * u]);
    line(blip, 0.42, rgba(C.tealD, 0.8));
  }
  // flower-bed prints and grass ticks gathered in drifts
  drifts((x, y) => {
    if (rnd() < 0.72) { g.strokeStyle = rgba(rnd() < 0.5 ? '#6f8a5a' : '#93a66a', 0.7); g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, y - 5 - rnd() * 5); g.stroke(); }
    else { g.fillStyle = [C.cream, C.coral, C.amber, C.blossom][Math.floor(rnd() * 4)]; for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; g.beginPath(); g.arc(x + Math.cos(t) * 2.2, y + Math.sin(t) * 2.2, 1.6, 0, 7); g.fill(); } }
  });
});

// ---- 5. pieces: outlines + layered prints, designed for this garden -------------------------------------------------
let rnd = P2.rng(101);
const between = (a, b) => a + rnd() * (b - a);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const mound = (w, h, lobes = 7, depth = 0.18) => P2.shape.mound(rnd, { w, h, lobes, depth });
const dots = (g, list, r) => { for (const [x, y] of list) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } };

/** A round garden tree: a lobed crown on a short trunk; limbs, fat leaves in two accents, blossom or fruit. */
function treeKind(seed, { leaf = C.leaf, h = 8, bloom = C.blossom, fruit = C.coral } = {}) {
  const r = P2.rng(seed), w = h * 0.8, cy = h * 0.6, R = w * 0.42;
  const lobes = Array.from({ length: 7 }, (_, k) => { const a = 0.25 + k / 6 * (Math.PI - 0.5); return [Math.cos(a) * R * 0.78, cy + Math.sin(a) * R * 0.62 - R * 0.05, R * (0.42 + r() * 0.1)]; });
  const outline = P2.roughen(P2.fromDrawing((gg) => {
    D.rect(gg, -w * 0.07, 0, w * 0.14, cy, w * 0.03);
    D.ell(gg, 0, cy, R, R * 0.86);
    for (const [x, y, rr] of lobes) D.ell(gg, x, y, rr, rr * 0.92);
    D.ell(gg, -R * 0.62, cy - R * 0.38, R * 0.5, R * 0.42); D.ell(gg, R * 0.62, cy - R * 0.38, R * 0.5, R * 0.42);
  }, { w: w * 1.1, h: h * 1.02, name: 'tree' }), r, { amp: 0.04 });
  const paint = (P) => {
    const acc = [shade(leaf, 0.22), mix(leaf, C.amber, 0.35)];
    P.gradient(shade(leaf, 0.1), shade(leaf, -0.14), 0.7); P.felt(0.5);
    P.layer((gg) => { gg.fillStyle = C.trunk; P2.fillLimb(gg, 0, 0, 0, cy * 0.5, 0, cy * 0.9, w * 0.12, w * 0.07);
      for (let k = 0; k < 5; k++) { const a = -0.9 + k * 0.45, ex = Math.sin(a) * R * 0.75, ey = cy + Math.cos(a) * R * 0.55; P2.fillLimb(gg, 0, cy * 0.75, ex * 0.4, cy * 0.85, ex, ey, w * 0.05, w * 0.018); } }, C.trunk, { depth: 0.6 });
    P.layer((gg) => { for (let k = 0; k < 20; k++) { const a = r() * 6.283, d = Math.sqrt(r()) * R * 0.95; gg.fillStyle = k % 10 === 0 ? shade(leaf, -0.25) : acc[k % 2]; P2.fillLeaf(gg, Math.cos(a) * d, cy + Math.sin(a) * d * 0.85, w / 7, a + 1.2); } }, leaf, { depth: 0.5 });
    P.layer((gg) => { const spots = Array.from({ length: 9 }, () => { const a = r() * 6.283, d = Math.sqrt(r()) * R * 0.85; return [Math.cos(a) * d, cy + Math.sin(a) * d * 0.8]; }); gg.fillStyle = r() < 0.5 ? bloom : fruit; for (const [x, y] of spots) { for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; gg.beginPath(); gg.arc(x + Math.cos(t) * w * 0.025, y + Math.sin(t) * w * 0.025, w * 0.022, 0, 7); gg.fill(); } } }, bloom, { depth: 0.4 });
    P.innerShade(shade(leaf, -0.6), { alpha: 0.35, blurPx: 10 });
  };
  return [outline, paint];
}
/** A slim cypress-like tree for rhythm along the path. */
function slimKind(seed, h = 9) {
  const r = P2.rng(seed), w = h * 0.34;
  const outline = P2.roughen(P2.fromDrawing((gg) => { D.rect(gg, -w * 0.08, 0, w * 0.16, h * 0.2); D.ell(gg, 0, h * 0.56, w / 2, h * 0.42); D.ell(gg, 0, h * 0.84, w * 0.32, h * 0.16); }, { w: w * 1.1, h: h * 1.02, name: 'slim' }), r, { amp: 0.03 });
  const paint = (P) => {
    P.gradient(shade(C.leafC, 0.1), shade(C.leafC, -0.16), 0.6); P.felt(0.5);
    for (let k = 0; k < 4; k++) P.layer((gg) => { gg.beginPath(); gg.ellipse(0, h * (0.32 + k * 0.15), w * (0.44 - k * 0.07), h * 0.08, 0, Math.PI, 0); gg.fill(); }, shade(C.leafC, 0.08 + k * 0.05), { depth: 0.5 });
    P.marks('tick', { color: shade(C.leafC, 0.4), alpha: 0.45, size: 0.07, angle: 1.2 });
    P.innerShade(shade(C.leafC, -0.6), { alpha: 0.35, blurPx: 8 });
  };
  return [outline, paint];
}
/** Bush (one card): a scalloped body, a paler inner band, flowers and a fan of blades at its foot. */
function bushKind(seed) {
  const r = P2.rng(seed), w = 4.4 + r() * 1.8, col = [C.leaf, C.leafB, C.leafC][seed % 3], fl = [C.cream, C.coral, C.amber, C.blossom, C.blueL][seed % 5];
  return [P2.roughen(P2.shape.mound(r, { w, h: w * 0.46, lobes: 6, depth: 0.2 }), r), (P) => {
    const { box } = P, c2 = mix(col, C.cream, 0.3);
    P.gradient(shade(col, 0.05), shade(col, -0.18), 0.6); P.felt(0.5);
    P.layer((gg) => { gg.beginPath(); gg.ellipse(0, box.h * 0.12, box.w * 0.38, box.h * 0.6, 0, 0, Math.PI); gg.fill(); }, c2, { depth: 0.6 });
    P.layer((gg) => { gg.fillStyle = shade(col, 0.25); for (let k = 0; k < 9; k++) P2.fillLeaf(gg, box.x0 + box.w * (0.12 + r() * 0.76), box.h * (0.4 + r() * 0.45), box.w / 8, r() * 6.28); }, shade(col, 0.25), { depth: 0.4 });
    P.layer((gg) => { for (let k = 0; k < 7; k++) { const x0 = box.x0 + box.w * (0.15 + k * 0.11), y0 = box.h * (0.35 + 0.3 * Math.abs(Math.sin(k * 1.9))); for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; gg.beginPath(); gg.arc(x0 + Math.cos(t) * box.h * 0.07, y0 + Math.sin(t) * box.h * 0.07, box.h * 0.06, 0, 7); gg.fill(); } } }, fl, { depth: 0.4 });
    P.layer((gg) => { gg.fillStyle = shade(col, -0.22); for (let k = 0; k < 6; k++) P2.fillLeaf(gg, box.x0 + box.w * (0.1 + k * 0.16), box.h * 0.1, box.h * 0.45, 1.57 + (k % 2 ? 0.3 : -0.3), 0.25); }, shade(col, -0.22), { depth: 0.4 });
    P.innerShade(shade(col, -0.6), { alpha: 0.35 });
  }];
}
const flowersKind = (seed) => { const r = P2.rng(seed), cols = [C.coral, C.cream, C.amber, C.blossom, C.blueL];
  return [P2.roughen(P2.shape.mound(r, { w: 5.5, h: 1.8, lobes: 11, depth: 0.25 }), r), (P) => { const { box } = P; P.gradient('#7c9c64', '#5f8150', 0.5); P.felt(0.4);
    P.layer((gg) => { for (let k = 0; k < 16; k++) { const x0 = box.x0 + r() * box.w, y0 = box.h * (0.35 + r() * 0.5); gg.fillStyle = cols[k % cols.length]; for (let q = 0; q < 5; q++) { const t = q / 5 * 6.283; gg.beginPath(); gg.arc(x0 + Math.cos(t) * 0.18, y0 + Math.sin(t) * 0.18, 0.15, 0, 7); gg.fill(); } gg.fillStyle = C.amber; gg.beginPath(); gg.arc(x0, y0, 0.08, 0, 7); gg.fill(); } }, C.coral, { depth: 0.4 }); }]; };
const rockKind = (seed) => { const r = P2.rng(seed), w = 2.6 + r() * 1.6;
  return [P2.roughen(P2.shape.mound(r, { w, h: w * 0.55, lobes: 4, depth: 0.1 }), r), (P) => { const { box } = P; P.gradient(shade(C.stone, 0.12), shade(C.stone, -0.12), 0.4); P.felt(0.5);
    P.layer((gg) => { gg.beginPath(); gg.moveTo(box.x0 + box.w * 0.55, 0); gg.lineTo(box.x1, box.h * 0.2); gg.lineTo(box.x1, box.y1); gg.lineTo(box.x0 + box.w * 0.45, box.y1); gg.closePath(); gg.fill(); }, shade(C.stone, -0.2), { depth: 0.6 });
    P.layer((gg) => { gg.beginPath(); gg.ellipse(box.x0 + box.w * 0.35, box.h * 0.95, box.w * 0.3, box.h * 0.2, 0, 0, 7); gg.fill(); }, '#8aa06a', { depth: 0.4 });
    P.marks('dot', { color: shade(C.stone, -0.4), alpha: 0.4, size: 0.04, density: 0.5 }); }]; };
const tuftKind = (seed) => { const r = P2.rng(seed); return [P2.shape.mound(r, { w: 2.6, h: 2.0, lobes: 7, depth: 0.45 }), (P) => { P.gradient('#93a66a', '#6d8650', 0.4); P.felt(0.4); P.marks('tick', { color: '#e9ecc4', alpha: 0.4, size: 0.1, angle: 1.4 }); P.innerShade('#2e3a1a', { alpha: 0.3 }); }]; };

/** A person: drawn part by part (legs, body, arms, head, hair), printed face. Shirt colour per person. */
function personKind(seed, { shirt = C.blue, pants = '#3d4f63', hairC = C.hair, skin = C.skin, phone = false, twin = false } = {}) {
  return P2.drawnPiece((gg, ink) => {
    const r = P2.rng(seed);
    const sk = twin ? C.tealL : skin, sh = twin ? C.teal : shirt, pa = twin ? C.tealD : pants, ha = twin ? C.tealD : hairC;
    gg.fillStyle = ink(pa); D.rect(gg, -0.36, 0, 0.3, 1.5, 0.1); D.rect(gg, 0.06, 0, 0.3, 1.5, 0.1);
    gg.fillStyle = ink(shade(pa, -0.3)); D.rect(gg, -0.42, 0, 0.38, 0.18, 0.08); D.rect(gg, 0.04, 0, 0.38, 0.18, 0.08);
    gg.fillStyle = ink(sh); D.rect(gg, -0.55, 1.3, 1.1, 1.45, 0.3);
    gg.fillStyle = ink(shade(sh, -0.15)); D.rect(gg, -0.78, 1.55, 0.28, 1.05, 0.13); D.rect(gg, 0.5, 1.55, 0.28, 1.05, 0.13);
    gg.fillStyle = ink(sk); D.ell(gg, -0.64, 1.5, 0.16, 0.16); D.ell(gg, 0.64, 1.5, 0.16, 0.16);
    if (phone) { gg.fillStyle = ink(C.ink); D.rect(gg, 0.5, 1.45, 0.3, 0.48, 0.06); }
    gg.fillStyle = ink(sk); D.rect(gg, -0.14, 2.6, 0.28, 0.3); D.ell(gg, 0, 3.25, 0.5, 0.55);
    gg.fillStyle = ink(ha); D.ell(gg, 0, 3.55, 0.54, 0.32); if (r() < 0.5) D.ell(gg, -0.38, 3.3, 0.2, 0.36);
    gg.fillStyle = ink(C.ink, 'print'); D.ell(gg, -0.17, 3.22, 0.055, 0.07); D.ell(gg, 0.17, 3.22, 0.055, 0.07);
    gg.fillStyle = ink(shade(sk, -0.25), 'print'); D.ell(gg, 0, 3.02, 0.14, 0.05);
    gg.fillStyle = ink(rgba(C.coral, 0.5), 'print'); D.ell(gg, -0.3, 3.08, 0.1, 0.06); D.ell(gg, 0.3, 3.08, 0.1, 0.06);
    gg.fillStyle = ink(shade(sh, 0.3), 'print'); D.rect(gg, -0.55, 2.0, 1.1, 0.12);
  }, { w: 1.8, h: 3.95, name: 'person' });
}

// ---- 6. the phones: the app's real screens laminated on paper phone standees ----------------------------------------
const SCREEN_FILES = ['today', 'doses', 'explain', 'lab', 'meal', 'assistant', 'twin', 'coach', 'report-agp', 'history'];
const screens = {};
await Promise.all(SCREEN_FILES.map((n) => new Promise((res) => { const im = new Image(); im.onload = () => { screens[n] = im; res(); }; im.onerror = () => res(); im.src = `./screens/${n}.png`; })));
function phoneCanvas(img) {
  const W = 700, Hh = 1360, bez = 34, c = document.createElement('canvas'); c.width = W; c.height = Hh;
  const g = c.getContext('2d');
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(0, 0, W, Hh, 92); g.fill();
  g.fillStyle = shade(C.ink, 0.25); g.beginPath(); g.roundRect(8, 8, W - 16, Hh - 16, 86); g.fill();
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(14, 14, W - 28, Hh - 28, 82); g.fill();
  g.save(); g.beginPath(); g.roundRect(bez, bez, W - 2 * bez, Hh - 2 * bez, 62); g.clip();
  g.filter = 'contrast(1.1) saturate(1.08)';
  if (img) g.drawImage(img, bez, bez, W - 2 * bez, Hh - 2 * bez); else { g.fillStyle = C.cream; g.fillRect(0, 0, W, Hh); }
  g.filter = 'none';
  g.restore();
  g.fillStyle = C.ink; g.beginPath(); g.roundRect(W / 2 - 70, bez + 10, 140, 34, 17); g.fill();
  return c;
}
function phone(x, z, name, { height = 8.4, yaw = 0 } = {}) {
  const node = imageCard(phoneCanvas(screens[name]), { height, paper: H.paper, rim: 0.05, back: 'kraft', maxPx: 1400, contact: 0.18, tooth: 0.18 });
  return H.popup(null, null, { node, x, z, height, yaw: faceYaw(x, z, yaw * 0.6), solid: 1.2 });
}

// ---- 7. the stations ----------------------------------------------------------------------------------------------------
const keepOut = [];
const mark = (x, z, r) => keepOut.push([x, z, r]);
const free = (x, z, m = 0) => pathDist(x, z) > 3.4 + m && keepOut.every(([kx, kz, r]) => Math.hypot(x - kx, z - kz) > r + m);
const PROPS = STATIONS.map(() => []);     // what rises when the narration reaches a station
const LIFE = { flowers: [] };
const at = (s, dx, dz) => [s.cx + dx, s.cz + dz];
const card = (s, pts, paint, dx, dz, o = {}) => { const [x, z] = at(s, dx, dz); const h = H.popup(pts, paint, { x, z, ...o, yaw: faceYaw(x, z, o.yaw || 0) }); PROPS[s.i].push(h); mark(x, z, 1.7); return h; };
const person = (s, seed, dx, dz, o = {}, look = {}) => card(s, ...personKind(seed, look), dx, dz, { scale: 1.05, ...o });
const plainPrint = (col, extra) => (P) => { P.gradient(shade(col, 0.1), shade(col, -0.12), 0.6); P.felt(0.45); if (extra) extra(P); P.innerShade(shade(col, -0.6), { alpha: 0.3 }); };

// GlucoPal emblem: the app icon's exact mark (rounded teal square, cream drop, teal pulse), cut and layered in paper
function emblemKind(S = 6.2) {
  const u = (x) => (x - 256) / 512 * S, v = (y) => (512 - y) / 512 * S;
  const sq = P2.fromDrawing((gg) => D.rect(gg, -S / 2, 0, S, S, S * 112 / 512), { w: S + 0.1, h: S + 0.05, name: 'emblem' });
  const drop = []; const bez = (p0, p1, p2, p3, n) => { for (let k = 1; k <= n; k++) { const t = k / n, m = 1 - t; drop.push([m * m * m * p0[0] + 3 * m * m * t * p1[0] + 3 * m * t * t * p2[0] + t * t * t * p3[0], m * m * m * p0[1] + 3 * m * m * t * p1[1] + 3 * m * t * t * p2[1] + t * t * t * p3[1]]); } };
  drop.push([256, 92]); bez([256, 92], [194, 178], [132, 252], [132, 320], 24);
  for (let k = 1; k <= 32; k++) { const a = Math.PI - k / 32 * Math.PI; drop.push([256 + Math.cos(a) * 124, 320 + Math.sin(a) * 124]); }
  bez([380, 320], [380, 252], [318, 178], [256, 92], 24);
  const dropPts = drop.map(([x, y]) => [u(x), v(y)]);
  const pulse = [[200, 330], [236, 330], [254, 286], [282, 374], [302, 330], [332, 330]].map(([x, y]) => [u(x), v(y)]);
  const paint = (P) => {
    P.gradient(shade('#0e9f8e', 0.08), shade('#0e9f8e', -0.1), 0.7); P.felt(0.4);
    P.layer(dropPts, '#fbf4e4', { depth: 1.2 });
    P.layer((gg) => { gg.lineWidth = 22 / 512 * S; gg.beginPath(); pulse.forEach(([x, y], k) => (k ? gg.lineTo(x, y) : gg.moveTo(x, y))); gg.stroke(); }, '#0e9f8e', { depth: 0.8 });
  };
  // stand the square on its base: shift so y runs 0..S
  const outline = sq.map(([x, y]) => [x, y]);
  return [outline, paint];
}

function buildStations() {
  const S = STATIONS;
  // 0. intro: the emblem, two friends, the Today screen
  { const s = S[0]; const [x, z] = at(s, 0, -1.5); const h = H.popup(...emblemKind(6.4), { x, z, yaw: faceYaw(x, z) }); PROPS[0].push(h); mark(x, z, 4);
    PROPS[0].push(phone(...at(s, 6.5, 1.5), 'today', { yaw: -0.25 })); mark(...at(s, 6.5, 1.5), 2.5);
    person(s, 11, -4.5, 1.2, {}, { shirt: C.coral, phone: true }); person(s, 12, -6.3, 0.4, {}, { shirt: C.blue, hairC: '#5a3a26', skin: C.skinB });
    for (const [dx, dz] of [[-2.5, 3.5], [3, 4]]) { const [fx, fz] = at(s, dx, dz); card(s, ...flowersKind(dx * 7), dx, dz, { scale: 0.8 }); LIFE.flowers.push([fx, fz]); }
    mark(s.cx, s.cz, 4.5); }
  // 1. missed-dose prediction: a giant capsule, a clock, a calendar of taken / missed days
  { const s = S[1];
    const capsule = P2.fromDrawing((gg) => { D.rect(gg, -0.3, 0, 0.6, 1.4); gg.save(); gg.translate(0, 1.9); gg.rotate(0.5); D.rect(gg, -2.4, -0.85, 4.8, 1.7, 0.85); gg.restore(); D.rect(gg, -0.9, 0, 1.8, 0.5, 0.2); }, { w: 5.4, h: 4.2, name: 'capsule' });
    card(s, capsule, (P) => { P.gradient(shade(C.cream, 0.04), shade(C.cream, -0.08), 0.5); P.felt(0.4);
      P.layer((gg) => { gg.save(); gg.translate(0, 1.9); gg.rotate(0.5); D.rect(gg, 0, -0.85, 2.4, 1.7, 0.85); gg.fillRect(0, -0.85, 1, 1.7); gg.restore(); }, C.coral, { depth: 0.8 });
      P.layer((gg) => { gg.save(); gg.translate(0, 1.9); gg.rotate(0.5); D.rect(gg, -1.8, 0.25, 1.5, 0.28, 0.14); gg.restore(); }, '#fffaf0', { depth: 0.3 });
      P.layer((gg) => { D.rect(gg, -0.9, 0, 1.8, 0.5, 0.2); }, C.tealD, { depth: 0.5 }); }, -3.5, -1, { scale: 1.1, yaw: 0.1 });
    const clock = P2.fromDrawing((gg) => { D.rect(gg, -0.18, 0, 0.36, 3.2); D.ell(gg, 0, 4.2, 1.45, 1.45); }, { w: 3.1, h: 5.8, name: 'clock' });
    card(s, clock, (P) => { P.fill(C.tealD); P.felt(0.4);
      P.layer((gg) => D.ell(gg, 0, 4.2, 1.2, 1.2), C.cream, { depth: 0.8 });
      P.draw((gg) => { gg.fillStyle = C.ink; for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; gg.beginPath(); gg.arc(Math.cos(a) * 0.98, 4.2 + Math.sin(a) * 0.98, k % 3 ? 0.05 : 0.09, 0, 7); gg.fill(); } gg.strokeStyle = C.ink; gg.lineCap = 'round'; gg.lineWidth = 0.14; gg.beginPath(); gg.moveTo(0, 4.2); gg.lineTo(0.5, 4.5); gg.moveTo(0, 4.2); gg.lineTo(0, 4.95); gg.stroke(); gg.fillStyle = C.coral; gg.beginPath(); gg.arc(0, 4.2, 0.12, 0, 7); gg.fill(); }); }, 1.5, -3.2, { scale: 1 });
    const cal = P2.shape.rect(4.2, 3.6);
    card(s, cal, (P) => { P.gradient('#fbf3e2', '#efe3c8', 0.4); P.felt(0.4);
      P.layer((gg) => D.rect(gg, -2.1, 2.8, 4.2, 0.8), C.coral, { depth: 0.6 });
      P.draw((gg) => { const miss = new Set([4, 11, 12, 19]); for (let k = 0; k < 21; k++) { const cx = -1.6 + (k % 7) * 0.53, cy = 2.35 - Math.floor(k / 7) * 0.72; gg.lineCap = 'round'; gg.lineWidth = 0.12;
        if (miss.has(k)) { gg.strokeStyle = C.coral; gg.beginPath(); gg.moveTo(cx - 0.15, cy - 0.15); gg.lineTo(cx + 0.15, cy + 0.15); gg.moveTo(cx + 0.15, cy - 0.15); gg.lineTo(cx - 0.15, cy + 0.15); gg.stroke(); }
        else { gg.strokeStyle = C.teal; gg.beginPath(); gg.moveTo(cx - 0.17, cy); gg.lineTo(cx - 0.04, cy - 0.14); gg.lineTo(cx + 0.18, cy + 0.15); gg.stroke(); } } }); }, -0.6, 2.2, { yaw: -0.15 });
    PROPS[1].push(phone(...at(s, 6.2, 0.8), 'doses', { yaw: -0.2 })); mark(...at(s, 6.2, 0.8), 2.5);
    person(s, 13, 3.2, 2.6, {}, { shirt: C.amber });
    mark(s.cx, s.cz, 4.5); }
  // 2. glucose forecast: nested "range hills" shaped like a glucose wave, flags for low / in range / high, an LSTM chain
  { const s = S[2];
    const wave = (w, h, ph) => { const p = [[w / 2, 0]]; for (let k = 1; k < 40; k++) { const t = k / 40, x = w / 2 - t * w; p.push([x, h * (0.55 + 0.3 * Math.sin(t * 6.283 * 1.2 + ph) + 0.12 * Math.sin(t * 17))]); } p.push([-w / 2, 0]); return p; };
    for (let k = 0; k < 3; k++) card(s, wave(9 - k * 1.2, 3.6 - k * 0.6, k * 0.6), (P) => { const col = shade(C.teal, -0.15 + k * 0.14); P.gradient(shade(col, 0.08), shade(col, -0.1), 0.6); P.felt(0.5); P.layer((gg) => { const b = P.box; gg.fillRect(b.x0, b.h * 0.42, b.w, b.h * 0.18); }, rgba(C.cream, 0.55), { depth: 0.4 }); }, -2.5 + k * 0.4, -3.5 + k * 1.1, { yaw: 0.05 });
    const flag = (col, h) => [P2.fromDrawing((gg) => { D.rect(gg, -0.09, 0, 0.18, h); D.poly(gg, [[0, h], [1.5, h - 0.45], [0, h - 0.9]]); }, { w: 3.4, h: h + 0.1, name: 'flag' }), (P) => { P.fill(C.wood); P.layer((gg) => D.poly(gg, [[0, h], [1.5, h - 0.45], [0, h - 0.9]]), col, { depth: 0.6 }); }];
    [[C.coral, 3.2, 1.8], [C.teal, 4.4, 3.4], [C.amber, 3.8, 5]].forEach(([col, h, dx]) => card(s, ...flag(col, h), dx, -1.4, { yaw: 0 }));
    for (let k = 0; k < 6; k++) { const h = 1.0 + k * 0.35 + (k === 4 ? 0.4 : 0); card(s, P2.fromDrawing((gg) => { D.rect(gg, -0.12, 0, 0.24, h); D.ell(gg, 0, h, 0.42, 0.42); }, { w: 0.95, h: h + 0.45, name: 'bead' }), (P) => { P.fill(C.tealD); P.layer((gg) => D.ell(gg, 0, h, 0.42, 0.42), [C.teal, C.amber][k % 2], { depth: 0.6 }); }, -4 + k * 1.05, 2.6, { yaw: 0 }); }
    PROPS[2].push(phone(...at(s, 7, 1.5), 'explain', { yaw: -0.25 })); mark(...at(s, 7, 1.5), 2.5);
    mark(s.cx, s.cz, 4.5); }
  // 3. personalisation: your cottage, k-means pebble clusters with a flag at each centre, an active-learning signpost
  { const s = S[3]; const [hx, hz] = at(s, -3.5, -2.5);
    const node = boxFold({ w: 4.6, d: 3.8, wallH: 3.2, roofH: 2.4, paper: H.paper, seed: 71, print: H.cardOpts(hx, hz),
      paints: { front: plainPrint(C.cream, (P) => { const { box } = P; P.glow((gg) => { gg.fillStyle = '#fff'; gg.fillRect(box.x0 + box.w * 0.18, box.h * 0.45, box.w * 0.22, box.h * 0.28); }); P.layer((gg) => { gg.fillRect(box.x0 + box.w * 0.16, box.h * 0.43, box.w * 0.26, box.h * 0.32); }, C.tealD, { depth: 0.4 }); P.layer((gg) => { gg.fillRect(box.x0 + box.w * 0.19, box.h * 0.46, box.w * 0.2, box.h * 0.26); }, '#ffd98a', { depth: 0.2 }); P.layer((gg) => { D.rect(gg, box.x0 + box.w * 0.6, 0, box.w * 0.22, box.h * 0.62, 0.3); }, C.coral, { depth: 0.5 }); }),
        gable: plainPrint(C.cream), roof: (P) => { P.fill(C.teal); P2.scallopTiles(P, P.box, { color: C.teal, rows: 5 }); } } });
    const ch = H.popup(null, null, { node, height: 5.6, x: hx, z: hz, yaw: faceYaw(hx, hz, 0.35), solid: 3 }); PROPS[3].push(ch); H.glowing(ch.group);
    [[C.teal, 2.2, -2.8], [C.amber, 5.4, -0.6], [C.blue, 2.8, 1.6]].forEach(([col, cx, cz], j) => {
      for (let k = 0; k < 4; k++) { const a = k * 1.7 + j, rr = 0.9 + (k % 2) * 0.4; card(s, P2.roughen(P2.shape.mound(rnd, { w: 1.1 + rnd() * 0.4, h: 0.7, lobes: 3, depth: 0.08 }), rnd), plainPrint(col), cx + Math.cos(a) * rr, cz + Math.sin(a) * rr * 0.6, { scale: 0.9 }); }
      card(s, P2.fromDrawing((gg) => { D.rect(gg, -0.06, 0, 0.12, 1.9); D.poly(gg, [[0, 1.9], [0.9, 1.6], [0, 1.3]]); }, { w: 2.0, h: 2.0, name: 'pennant' }), (P) => { P.fill(C.ink); P.layer((gg) => D.poly(gg, [[0, 1.9], [0.9, 1.6], [0, 1.3]]), col, { depth: 0.5 }); }, cx, cz);
    });
    card(s, P2.fromDrawing((gg) => { D.rect(gg, -0.14, 0, 0.28, 2.8); D.rect(gg, -1.1, 2.3, 2.2, 1.5, 0.25); }, { w: 2.4, h: 3.9, name: 'sign' }), (P) => { P.fill(C.wood); P.felt(0.4);
      P.layer((gg) => D.rect(gg, -1.0, 2.4, 2.0, 1.3, 0.2), C.amber, { depth: 0.5 });
      P.draw((gg) => { gg.strokeStyle = C.ink; gg.lineWidth = 0.2; gg.lineCap = 'round'; gg.beginPath(); gg.arc(0, 3.2, 0.32, Math.PI * 0.95, -Math.PI * 0.45, true); gg.quadraticCurveTo(0, 2.9, 0, 2.78); gg.stroke(); gg.fillStyle = C.ink; gg.beginPath(); gg.arc(0, 2.55, 0.1, 0, 7); gg.fill(); }); }, -6.8, 1.8, { yaw: 0.25 });
    PROPS[3].push(phone(...at(s, 8.6, 0.4), 'lab', { yaw: -0.3 })); mark(...at(s, 8.6, 0.4), 2.5);
    person(s, 14, -1.5, 1.2, {}, { shirt: C.plum, skin: C.skinB });
    mark(s.cx, s.cz, 4.5); }
  // 4. computer vision: a big paper camera, a pill bottle, a pizza, a prescription scroll
  { const s = S[4];
    const cam = P2.fromDrawing((gg) => { D.rect(gg, -2.2, 0.6, 4.4, 2.8, 0.45); D.rect(gg, -1.4, 3.2, 1.2, 0.5, 0.15); D.rect(gg, -0.2, 0, 0.4, 0.8); }, { w: 4.6, h: 3.9, name: 'camera' });
    card(s, cam, (P) => { P.gradient(shade(C.ink, 0.2), C.ink, 0.5); P.felt(0.4);
      P.layer((gg) => D.rect(gg, -2.2, 1.4, 4.4, 1.0), C.coral, { depth: 0.5 });
      P.layer((gg) => D.ell(gg, 0.3, 2.0, 1.15, 1.15), shade(C.ink, 0.35), { depth: 0.8 });
      P.layer((gg) => D.ell(gg, 0.3, 2.0, 0.8, 0.8), C.tealD, { depth: 0.6 });
      P.layer((gg) => D.ell(gg, 0.05, 2.25, 0.25, 0.2), C.tealL, { depth: 0.3 });
      P.layer((gg) => D.rect(gg, 1.3, 2.75, 0.6, 0.35, 0.08), C.amber, { depth: 0.3 }); }, -2.8, -2.5, { scale: 1.1, yaw: 0.15 });
    const bottle = P2.fromDrawing((gg) => { D.rect(gg, -0.8, 0, 1.6, 2.4, 0.25); D.rect(gg, -0.9, 2.3, 1.8, 0.6, 0.12); }, { w: 2, h: 3, name: 'bottle' });
    card(s, bottle, (P) => { P.gradient(shade(C.amber, 0.1), shade(C.amber, -0.15), 0.5); P.felt(0.4); P.layer((gg) => D.rect(gg, -0.8, 0.5, 1.6, 1.1), C.cream, { depth: 0.5 }); P.layer((gg) => D.rect(gg, -0.9, 2.3, 1.8, 0.6, 0.12), C.cream, { depth: 0.6 }); P.layer((gg) => { D.ell(gg, 0, 1.05, 0.32, 0.18); }, C.coral, { depth: 0.3 }); }, 1.4, -3.4);
    const pizza = P2.fromDrawing((gg) => { D.poly(gg, [[-1.6, 0.1], [1.6, 0.1], [0, 3.2]]); D.ell(gg, 0, 0.36, 1.75, 0.35); }, { w: 3.7, h: 3.4, name: 'pizza' });
    card(s, pizza, (P) => { P.fill('#e9b76a'); P.felt(0.4);
      P.layer((gg) => D.poly(gg, [[-1.25, 0.5], [1.25, 0.5], [0, 2.85]]), '#d9583c', { depth: 0.5 });
      P.layer((gg) => dots(gg, [[-0.4, 1.0], [0.45, 1.1], [0.05, 1.75], [-0.1, 0.75]], 0.26), '#fbefc8', { depth: 0.4 });
      P.layer((gg) => { gg.fillStyle = '#4f8a4a'; for (const [x, y] of [[0.3, 1.5], [-0.45, 1.4]]) P2.fillLeaf(gg, x, y, 0.45, 0.8); }, '#4f8a4a', { depth: 0.3 });
      P.layer((gg) => D.ell(gg, 0, 0.36, 1.75, 0.35), '#c98a43', { depth: 0.5 }); }, 3.2, 1.6, { yaw: -0.2 });
    const scroll = P2.shape.rect(2.8, 3.6);
    card(s, scroll, (P) => { P.gradient('#fbf5e6', '#ece0c6', 0.4); P.felt(0.4);
      P.layer((gg) => D.rect(gg, -1.4, 3.15, 2.8, 0.45, 0.2), C.blue, { depth: 0.5 });
      P.draw((gg) => { gg.fillStyle = rgba(C.ink, 0.7); for (let k = 0; k < 6; k++) D.rect(gg, -1.05, 2.6 - k * 0.42, 1.4 + (k % 3) * 0.3, 0.13, 0.06); gg.fillStyle = C.teal; D.rect(gg, -1.05, 0.25, 0.6, 0.18, 0.06); });
      P.layer((gg) => { gg.strokeStyle = C.coral; gg.lineWidth = 0.16; gg.lineCap = 'round'; gg.strokeRect(-1.2, 1.2, 2.4, 0.95); }, C.coral, { depth: 0.2, shadow: 0 }); }, -0.5, 2.4, { yaw: 0.2 });
    PROPS[4].push(phone(...at(s, 7, 0.8), 'meal', { yaw: -0.25 })); mark(...at(s, 7, 0.8), 2.5);
    mark(s.cx, s.cz, 4.5); }
  // 5. voice assistant: speech bubbles, a microphone, sound waves
  { const s = S[5];
    const bubble = (w, h, tailLeft) => P2.fromDrawing((gg) => { D.rect(gg, -w / 2, 1.0, w, h, h * 0.4); D.poly(gg, tailLeft ? [[-w * 0.3, 1.2], [-w * 0.45, 0], [-w * 0.05, 1.2]] : [[w * 0.3, 1.2], [w * 0.45, 0], [w * 0.05, 1.2]]); }, { w: w + 0.2, h: h + 1.1, name: 'bubble' });
    card(s, bubble(4.2, 2.2, true), (P) => { P.gradient(shade(C.teal, 0.08), shade(C.teal, -0.1), 0.5); P.felt(0.4); P.layer((gg) => { for (let k = 0; k < 3; k++) D.rect(gg, -1.6, 2.6 - k * 0.5, 2.4 - k * 0.5, 0.24, 0.12); }, C.cream, { depth: 0.4 }); }, -3.2, -2.4, { scale: 1.1 });
    card(s, bubble(3.4, 1.8, false), (P) => { P.gradient('#fbf3e2', '#ece0c6', 0.5); P.felt(0.4); P.layer((gg) => dots(gg, [[-0.8, 1.9], [0, 1.9], [0.8, 1.9]], 0.26), C.teal, { depth: 0.4 }); }, 0.8, -3.6, { scale: 1.1 });
    const mic = P2.fromDrawing((gg) => { D.rect(gg, -0.9, 0, 1.8, 0.25, 0.1); D.rect(gg, -0.1, 0, 0.2, 2.6); D.rect(gg, -0.7, 2.4, 1.4, 2.4, 0.7); }, { w: 2, h: 4.9, name: 'mic' });
    card(s, mic, (P) => { P.fill(shade(C.ink, 0.15)); P.layer((gg) => D.rect(gg, -0.7, 2.4, 1.4, 2.4, 0.7), C.coral, { depth: 0.6 }); P.layer((gg) => { for (let k = 0; k < 4; k++) D.rect(gg, -0.55, 3.0 + k * 0.42, 1.1, 0.14, 0.07); }, shade(C.coral, -0.3), { depth: 0.2 }); }, -1, 1.6);
    const EQ = [1.0, 1.9, 2.8, 1.6, 2.3, 1.2];
    const waves = P2.fromDrawing((gg) => { D.rect(gg, -1.7, 0, 3.4, 0.35, 0.12); EQ.forEach((h, k) => D.rect(gg, -1.55 + k * 0.55, 0.2, 0.4, h, 0.2)); }, { w: 3.6, h: 3.2, name: 'equaliser' });
    card(s, waves, (P) => { P.fill(C.tealD); P.felt(0.4); P.layer((gg) => EQ.forEach((h, k) => D.rect(gg, -1.55 + k * 0.55, 0.35, 0.4, h - 0.15, 0.2)), C.amber, { depth: 0.5 }); }, 1.1, 1.8);
    PROPS[5].push(phone(...at(s, 6.8, 0.5), 'assistant', { yaw: -0.22 })); mark(...at(s, 6.8, 0.5), 2.5);
    person(s, 15, 3.6, 3.0, {}, { shirt: C.teal, phone: true, skin: C.skinB, hairC: '#2a2420' });
    mark(s.cx, s.cz, 4.5); }
  // 6. explainable AI: a magnifying glass over diverging bars
  { const s = S[6];
    const board = P2.shape.rect(5.6, 3.6);
    card(s, board, (P) => { P.gradient('#fbf3e2', '#ece0c6', 0.4); P.felt(0.4);
      P.layer((gg) => { const vals = [0.9, 0.55, 0.35, -0.4, -0.25]; vals.forEach((v, k) => { if (v > 0) D.rect(gg, 0, 3.0 - k * 0.6, v * 2.4, 0.38, 0.12); }); }, C.teal, { depth: 0.6 });
      P.layer((gg) => { const vals = [0.9, 0.55, 0.35, -0.4, -0.25]; vals.forEach((v, k) => { if (v < 0) D.rect(gg, v * 2.4, 3.0 - k * 0.6, -v * 2.4, 0.38, 0.12); }); }, C.amber, { depth: 0.6 });
      P.draw((gg) => { gg.fillStyle = C.ink; gg.fillRect(-0.03, 0.2, 0.06, 3.3); }); }, -1.5, -2.4, { scale: 1.15 });
    const HANDLE = [[0.35, 0], [0.85, 0], [1.1, 2.5], [0.6, 2.6]];
    const glass = P2.fromDrawing((gg) => { D.poly(gg, HANDLE); D.ell(gg, -0.3, 3.4, 1.55, 1.55); }, { w: 3.8, h: 5.1, name: 'glass' });
    card(s, glass, (P) => { P.fill(C.ink);
      P.layer((gg) => D.ell(gg, -0.3, 3.4, 1.25, 1.25), C.blueL, { depth: 0.6 });
      P.layer((gg) => D.ell(gg, -0.75, 3.85, 0.4, 0.28, -0.6), '#f4fbff', { depth: 0.3 });
      P.layer((gg) => D.poly(gg, [[0.4, 0.1], [0.8, 0.1], [0.98, 1.8], [0.58, 1.85]]), C.coral, { depth: 0.4 }); }, 2.6, 0.4, { yaw: -0.15 });
    PROPS[6].push(phone(...at(s, -6.8, 1.2), 'explain', { yaw: 0.25 })); mark(...at(s, -6.8, 1.2), 2.5);
    person(s, 16, -2.6, 2.6, {}, { shirt: C.amber, skin: C.skinB });
    mark(s.cx, s.cz, 4.5); }
  // 7. digital twin: you and your teal paper twin, a curve on an easel, a pizza and a walk sign
  { const s = S[7];
    person(s, 17, -3.4, 0.6, { scale: 1.2 }, { shirt: C.coral, phone: true });
    person(s, 17, -1.6, 0.0, { scale: 1.2 }, { twin: true });
    const easel = P2.fromDrawing((gg) => { D.poly(gg, [[-1.6, 0], [-1.3, 0], [-0.6, 2.0], [-0.9, 2.0]]); D.poly(gg, [[1.6, 0], [1.3, 0], [0.6, 2.0], [0.9, 2.0]]); D.rect(gg, -2.2, 1.6, 4.4, 3.0, 0.15); }, { w: 4.6, h: 4.7, name: 'easel' });
    card(s, easel, (P) => { P.fill(C.wood); P.felt(0.4);
      P.layer((gg) => D.rect(gg, -2.0, 1.8, 4.0, 2.6, 0.1), '#fbf5e6', { depth: 0.5 });
      P.layer((gg) => gg.fillRect(-1.9, 2.4, 3.8, 1.1), rgba(C.teal, 0.25), { depth: 0.1, shadow: 0 });
      P.draw((gg) => { gg.lineCap = 'round'; gg.lineJoin = 'round';
        gg.strokeStyle = '#9fb3b0'; gg.lineWidth = 0.1; gg.setLineDash([0.18, 0.14]); gg.beginPath(); for (let k = 0; k <= 20; k++) { const x = -1.8 + k * 0.18; const y = 2.9 - 0.25 * Math.sin(k / 6); k ? gg.lineTo(x, y) : gg.moveTo(x, y); } gg.stroke(); gg.setLineDash([]);
        gg.strokeStyle = C.coral; gg.lineWidth = 0.16; gg.beginPath(); for (let k = 0; k <= 20; k++) { const x = -1.8 + k * 0.18; const y = 2.9 + 1.2 * Math.exp(-((k - 8) ** 2) / 18); k ? gg.lineTo(x, y) : gg.moveTo(x, y); } gg.stroke();
        gg.strokeStyle = C.tealD; gg.lineWidth = 0.16; gg.beginPath(); for (let k = 0; k <= 20; k++) { const x = -1.8 + k * 0.18; const y = 2.9 + 0.55 * Math.exp(-((k - 8) ** 2) / 18); k ? gg.lineTo(x, y) : gg.moveTo(x, y); } gg.stroke(); }); }, 2.2, -2.2, { scale: 1.1 });
    const sign = P2.fromDrawing((gg) => { D.rect(gg, -0.12, 0, 0.24, 2.4); D.poly(gg, [[-1.2, 1.8], [0.9, 1.8], [1.5, 2.25], [0.9, 2.7], [-1.2, 2.7]]); }, { w: 2.9, h: 2.8, name: 'walk' });
    card(s, sign, (P) => { P.fill(C.wood); P.layer((gg) => D.poly(gg, [[-1.1, 1.9], [0.85, 1.9], [1.35, 2.25], [0.85, 2.6], [-1.1, 2.6]]), C.teal, { depth: 0.5 });
      P.layer((gg) => { D.ell(gg, -0.55, 2.42, 0.1, 0.1); D.rect(gg, -0.62, 2.02, 0.14, 0.34, 0.05); D.rect(gg, -0.4, 1.98, 0.12, 0.3, 0.05); D.rect(gg, -0.8, 2.0, 0.12, 0.3, 0.05); }, C.cream, { depth: 0.2 }); }, 5.2, 1.6, { yaw: -0.2 });
    const slice = P2.fromDrawing((gg) => { D.poly(gg, [[-0.9, 0.1], [0.9, 0.1], [0, 1.8]]); D.ell(gg, 0, 0.26, 1.0, 0.22); }, { w: 2.1, h: 1.95, name: 'slice' });
    card(s, slice, (P) => { P.fill('#e9b76a'); P.layer((gg) => D.poly(gg, [[-0.7, 0.35], [0.7, 0.35], [0, 1.55]]), '#d9583c', { depth: 0.5 }); P.layer((gg) => dots(gg, [[-0.2, 0.7], [0.25, 0.75], [0, 1.1]], 0.15), '#fbefc8', { depth: 0.3 }); }, 0.4, 2.6);
    PROPS[7].push(phone(...at(s, 8.2, 0.2), 'twin', { yaw: -0.28 })); mark(...at(s, 8.2, 0.2), 2.5);
    mark(s.cx, s.cz, 4.5); }
  // 8. doctor report: a little clinic, a clipboard with the glucose profile (AGP) bands
  { const s = S[8]; const [hx, hz] = at(s, -4, -3);
    const node = boxFold({ w: 5.4, d: 4, wallH: 3.6, roofH: 1.6, paper: H.paper, seed: 83, print: H.cardOpts(hx, hz),
      paints: { front: plainPrint('#f8f1e2', (P) => { const { box } = P; P.layer((gg) => { D.rect(gg, -0.6, 0, 1.2, 2.2, 0.4); }, C.tealD, { depth: 0.5 }); P.layer((gg) => { gg.fillRect(box.x0, box.h * 0.82, box.w, box.h * 0.12); }, C.teal, { depth: 0.4 }); P.glow((gg) => { gg.fillStyle = '#fff'; gg.fillRect(box.x0 + box.w * 0.1, box.h * 0.35, box.w * 0.18, box.h * 0.3); gg.fillRect(box.x1 - box.w * 0.28, box.h * 0.35, box.w * 0.18, box.h * 0.3); }); P.layer((gg) => { gg.fillRect(box.x0 + box.w * 0.1, box.h * 0.35, box.w * 0.18, box.h * 0.3); gg.fillRect(box.x1 - box.w * 0.28, box.h * 0.35, box.w * 0.18, box.h * 0.3); }, '#ffe2a0', { depth: 0.3 }); }),
        gable: plainPrint('#f8f1e2'), roof: (P) => { P.fill(C.tealD); P2.scallopTiles(P, P.box, { color: C.tealD, rows: 4 }); } } });
    const ch = H.popup(null, null, { node, height: 5.2, x: hx, z: hz, yaw: faceYaw(hx, hz, 0.3), solid: 3.2 }); PROPS[8].push(ch); H.glowing(ch.group);
    const cross = P2.fromDrawing((gg) => { D.rect(gg, -0.1, 0, 0.2, 2.2); D.rect(gg, -0.35, 2.0, 0.7, 1.9, 0.1); D.rect(gg, -0.95, 2.6, 1.9, 0.7, 0.1); }, { w: 2, h: 4, name: 'cross' });
    card(s, cross, (P) => { P.fill(C.wood); P.layer((gg) => { D.rect(gg, -0.35, 2.0, 0.7, 1.9, 0.1); D.rect(gg, -0.95, 2.6, 1.9, 0.7, 0.1); }, C.teal, { depth: 0.6 }); }, 0.4, -1.4);
    const clip = P2.fromDrawing((gg) => { D.rect(gg, -1.7, 0, 3.4, 4.3, 0.25); D.rect(gg, -0.6, 4.1, 1.2, 0.5, 0.15); }, { w: 3.6, h: 4.7, name: 'clipboard' });
    card(s, clip, (P) => { P.fill(C.wood); P.felt(0.4);
      P.layer((gg) => D.rect(gg, -1.45, 0.25, 2.9, 3.85, 0.1), '#fbf5e6', { depth: 0.5 });
      P.layer((gg) => { gg.beginPath(); for (let k = 0; k <= 16; k++) { const x = -1.2 + k * 0.15, y = 2.6 + 0.5 * Math.sin(k / 3.5); k ? gg.lineTo(x, y + 0.55) : gg.moveTo(x, y + 0.55); } for (let k = 16; k >= 0; k--) { const x = -1.2 + k * 0.15, y = 2.6 + 0.5 * Math.sin(k / 3.5); gg.lineTo(x, y - 0.5); } gg.closePath(); gg.fill(); }, rgba(C.teal, 0.45), { depth: 0.2 });
      P.draw((gg) => { gg.strokeStyle = C.tealD; gg.lineWidth = 0.12; gg.beginPath(); for (let k = 0; k <= 16; k++) { const x = -1.2 + k * 0.15, y = 2.6 + 0.5 * Math.sin(k / 3.5); k ? gg.lineTo(x, y) : gg.moveTo(x, y); } gg.stroke(); gg.fillStyle = rgba(C.ink, 0.6); for (let k = 0; k < 3; k++) D.rect(gg, -1.2, 1.3 - k * 0.35, 2.0 - k * 0.4, 0.13, 0.06); gg.fillStyle = C.coral; gg.beginPath(); gg.arc(0.9, 3.55, 0.14, 0, 7); gg.fill(); });
      P.layer((gg) => D.rect(gg, -0.6, 4.1, 1.2, 0.5, 0.15), '#9aa3a1', { depth: 0.4 }); }, 2.8, 0.8, { yaw: -0.15 });
    PROPS[8].push(phone(...at(s, 7.6, -0.4), 'report-agp', { yaw: -0.25 })); mark(...at(s, 7.6, -0.4), 2.5);
    person(s, 18, 0.4, 2.8, {}, { shirt: '#f6f1e4', pants: C.tealD, skin: C.skinB });
    mark(s.cx, s.cz, 4.5); }
  // 9. safety + finale: a striped lighthouse (rules that always watch), a shield, the emblem again
  { const s = S[9]; const [lx, lz] = at(s, -3.2, -2.6);
    const foot = Array.from({ length: 10 }, (_, k) => { const a = k / 10 * 6.283; return [Math.cos(a) * 1.3, Math.sin(a) * 1.3]; });
    const tower = prismFold(foot, { h: 7.5, roof: 'pyramid', roofH: 1.8, center: true, paper: H.paper, seed: 97, print: H.cardOpts(lx, lz),
      paints: { wall: (P) => { const { box } = P; P.fill(C.cream); P.felt(0.4); P.layer((gg) => { for (let k = 0; k < 4; k++) gg.fillRect(box.x0, box.h * (0.08 + k * 0.22), box.w, box.h * 0.1); }, C.coral, { depth: 0.4 }); P.glow((gg) => { gg.fillStyle = '#fff'; gg.fillRect(box.x0, box.h * 0.9, box.w, box.h * 0.08); }); P.layer((gg) => gg.fillRect(box.x0, box.h * 0.9, box.w, box.h * 0.08), '#ffe08a', { depth: 0.2 }); }, roof: plainPrint(C.tealD) } });
    const lh = H.popup(null, null, { node: tower, height: 9.3, x: lx, z: lz, solid: 1.6 }); PROPS[9].push(lh); H.glowing(lh.group);
    const shield = P2.fromDrawing((gg) => { gg.beginPath(); gg.moveTo(0, 0); gg.quadraticCurveTo(1.9, 0.9, 1.9, 3.2); gg.lineTo(1.9, 3.6); gg.quadraticCurveTo(0.9, 3.6, 0, 4.2); gg.quadraticCurveTo(-0.9, 3.6, -1.9, 3.6); gg.lineTo(-1.9, 3.2); gg.quadraticCurveTo(-1.9, 0.9, 0, 0); gg.fill(); }, { w: 4, h: 4.3, name: 'shield' });
    card(s, shield, (P) => { P.gradient(shade(C.teal, 0.1), shade(C.tealD, 0), 0.6); P.felt(0.4); P.layer((gg) => { gg.lineWidth = 0.4; gg.lineCap = 'round'; gg.lineJoin = 'round'; gg.beginPath(); gg.moveTo(-0.9, 2.1); gg.lineTo(-0.2, 1.4); gg.lineTo(1.0, 2.8); gg.stroke(); }, C.cream, { depth: 0.6 }); }, 0.8, -0.6, { scale: 1.1 });
    const [ex, ez] = at(s, 4.6, -1.4); PROPS[9].push(H.popup(...emblemKind(4.6), { x: ex, z: ez, yaw: faceYaw(ex, ez, -0.15) }));
    person(s, 19, 2.6, 2.6, {}, { shirt: C.coral, phone: true }); person(s, 20, 4.2, 3.2, {}, { shirt: C.blue, skin: C.skinB });
    mark(s.cx, s.cz, 4.5); }
}
buildStations();

// ---- 8. the fill: groups of different pieces, stamped prints, never on the path or in a station clearing ---------------
rnd = P2.rng(202);
const STAMP = {
  tree: [0, 1, 2, 3, 4, 5].map((k) => { const [p, paint] = treeKind(300 + k, { leaf: [C.leaf, C.leafB, C.leafC][k % 3], h: 7.5 + (k % 3), bloom: [C.blossom, C.cream, C.amber][k % 3] }); return [p, H.printed(p, paint, { cross: true })]; }),
  slim: [0, 1].map((k) => { const [p, paint] = slimKind(400 + k, 8.5 + k); return [p, H.printed(p, paint, { cross: true })]; }),
  flowers: [0, 1, 2, 3].map((k) => { const [p, paint] = flowersKind(500 + k); return [p, H.printed(p, paint)]; }),
  rock: [0, 1, 2].map((k) => { const [p, paint] = rockKind(600 + k); return [p, H.printed(p, paint)]; }),
  tuft: [0, 1, 2].map((k) => { const [p, paint] = tuftKind(700 + k); return [p, H.printed(p, paint)]; }),
  bush: [0, 1, 2, 3, 4].map((k) => { const [p, paint] = bushKind(800 + k); return [p, H.printed(p, paint)]; }),
};
const stamp = (kind, x, z, o = {}) => { const [p, m] = pick(STAMP[kind]); return H.popup(p, null, { materials: m, x, z, ...(o.cross ? {} : { yaw: faceYaw(x, z, (rnd() - 0.5) * 0.5) }), ...o }); };
const FILL = [];
const lush = (x, z) => 0.5 + 0.25 * Math.sin(x * 0.11 + 1.3) * Math.sin(z * 0.13 + 0.4) + 0.18 * Math.sin(x * 0.19 + z * 0.14 + 2.2);
const placed = [], trees = [];
// tall pieces in FRONT of a station (between it and the camera) hide its scene: only low dressing stands there
const corridor = (x, z) => STATIONS.some((st) => { const dz = z - st.cz; return dz > 1.5 && dz < 24 && Math.abs(x - st.cx - 2) < 9 + dz * 0.35; });
for (let gz = -80; gz <= 70; gz += 3.4) for (let gx = -88; gx <= 88; gx += 3.4) {
  rnd = P2.rng((Math.imul(gx * 10 | 0, 73856093) ^ Math.imul(gz * 10 | 0, 19349663)) >>> 0);
  const x = gx + (rnd() - 0.5) * 2.8, z = gz + (rnd() - 0.5) * 2.8, l = lush(x, z);
  if (l < 0.22 || !free(x, z, 0.6) || placed.some(([px, pz]) => Math.hypot(x - px, z - pz) < 3.0)) continue;
  placed.push([x, z]);
  const nearPath = pathDist(x, z) < 9;
  if (l > 0.56 && !corridor(x, z) && STATIONS.every((st) => Math.hypot(x - st.cx, z - st.cz) > 9.5) && trees.every(([tx, tz]) => Math.hypot(x - tx, z - tz) > 5) && !(nearPath && rnd() < 0.5)) {
    trees.push([x, z]);
    FILL.push(stamp(rnd() < 0.22 ? 'slim' : 'tree', x, z, { cross: true, sway: 0.6, scale: 0.85 + rnd() * 0.35 }));
  } else {
    // a group of 3-5 different low pieces
    const kinds = ['bush', 'flowers', 'rock', 'tuft', 'bush'].sort(() => rnd() - 0.5).slice(0, 3 + Math.floor(rnd() * 3));
    kinds.forEach((k, j) => {
      const a = j * 2.1 + rnd(), d = j ? 1.4 + rnd() * 1.2 : 0, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d * 0.7;
      if (!free(px, pz, 0.2)) return;
      { FILL.push(stamp(k, px, pz, { scale: (k === 'flowers' ? 0.75 : 0.8) + rnd() * 0.3, sway: k === 'rock' ? 0 : 0.6 })); if (k === 'flowers' && rnd() < 0.3) LIFE.flowers.push([px, pz]); }
    });
  }
}
// slim trees in a rhythm along the path, alternating sides
for (let s = 4; s < LEN; s += 13) { const a = along(s / LEN), side = (Math.round(s / 13) % 2) * 2 - 1, x = a.x - a.tz * 4.6 * side, z = a.z + a.tx * 4.6 * side; if (!corridor(x, z) && (free(x, z, -0.8) || pathDist(x, z) > 4)) FILL.push(stamp('slim', x, z, { cross: true, sway: 0.5, scale: 0.8 })); }

// ---- 9. life: blossom petals, butterflies at the flower beds, a bird flock, cloud shadows -------------------------------
const life = createLife({ scene: H.scene, camera: H.camera, heroHeight: H.heroHeight, seed: 31, wind: [0.9, 0.4] });
life.fallers({ count: 46, cut: 'leaf', colors: [C.blossom, '#f7dcd2', C.cream], size: [0.14, 0.22], fall: [0.55, 0.9], land: 5 });
life.flyers({ count: 12, colors: ['#fff6e0', C.amber, C.coral, C.blueL], anchors: LIFE.flowers.slice(0, 16), roam: 1.6 });
life.flock({ size: 5, every: 16, cross: 12, height: 3.2, colors: ['#f6f1e6', '#e9e2d4'] });
life.cloudShadows({ count: 5, alpha: 0.12 });
H.onStep((t, dt) => life.update(dt, H.target));
H.onRestart(() => life.reset(H.target));

// ---- 10. the camera: one committed move per shot, cut between shots ----------------------------------------------------
const ease = (x) => smootherstep(0, 1, Math.min(1, Math.max(0, x)));
function camAt(t) {
  let i = SHOTS.findIndex((s) => t < s.end); if (i < 0) i = SHOTS.length - 1;
  const s = SHOTS[i], st = STATIONS[i], m = MOVES[i];
  const u = ease((t - s.start) / (s.end - s.start));
  let tx = st.cx + m.off[0] * 2, tz = st.cz + m.off[1] * 2;
  if (i === SHOTS.length - 1) { const k = ease((t - s.voice - 4) / 7); tx += (0 - tx) * k * 0.85; tz += (2 - tz) * k * 0.85; }   // the finale pulls back toward the middle of the garden
  const tgt = [tx, 2.0, tz], azim = m.az[0] + (m.az[1] - m.az[0]) * u, dist = m.dist[0] + (m.dist[1] - m.dist[0]) * u, pitchDeg = m.pitch[0] + (m.pitch[1] - m.pitch[0]) * u;
  return { tgt, yaw: azim, dist, pitchDeg, pos: polarCameraPos({ target: tgt, azim, pitchDeg, dist, time: t, drift: 0.08 }) };
}
const check = checkContinuity(camAt, { duration: FILM, fps: 30, cuts: SHOTS.slice(1).map((s) => s.start) });
if (!check.ok) console.warn('camera path jumps', check.issues.slice(0, 5));
window.__glucoFilm.cameraCheck = check.ok;
H.setCameraController((t, dt, ctx) => {
  const c = camAt(t);
  ctx.target.set(...c.tgt); ctx.camera.position.set(...c.pos); ctx.camera.lookAt(ctx.target);
  ctx.fitShadow(ctx.lights, ctx.target);
});

// ---- 11. cues: the world rises once, rippling out from the first station; each station's props rise with its voice ----
const isProp = new Set(PROPS.slice(1).flat());
H.cue(1.0, () => {
  const s0 = STATIONS[0];
  for (const h of H.hinges) {
    if (isProp.has(h)) continue;
    const p = h.group.getWorldPosition(new THREE.Vector3()), d = Math.hypot(p.x - s0.cx, p.z - s0.cz);
    H.fold(h, true, 0.1 + d * 0.018 + (h.jit || 0));
  }
});
SHOTS.forEach((s, i) => { if (i === 0) return; H.cue(s.voice + 0.2, () => PROPS[i].forEach((h, k) => H.fold(h, true, k * 0.22))); });

// ---- 12. the score: a written felt-piano progression in F, 84 bpm, harp at the reveal, a bell at the end ---------------
const B = (bass, chord, melody) => ({ beats: 4, chord, melody, bass: [[0, bass, 0.3]] });
const SCORE = {
  bpm: 84, gain: 0.6, wet: 0.34, reverbDuration: 2.6, seed: 9,
  bars: [
    B(41, [41, 48, 53, 57], [[0, 65], [2, 69, 0.22]]), B(40, [40, 48, 52, 55], [[0, 67], [2.5, 64]]),
    B(38, [38, 50, 53, 57], [[0, 65], [1.5, 62], [3, 65]]), B(34, [34, 46, 50, 53], [[0, 62], [2, 65]]),
    B(33, [33, 48, 53, 57], [[0, 60], [2, 65]]), B(31, [31, 46, 50, 53], [[0, 62], [2, 67]]),
    B(34, [34, 45, 50, 53], [[0, 65], [2, 62]]), B(36, [36, 48, 52, 55], [[0, 64], [2, 67], [3, 69, 0.2]]),
  ],
  flourishes: [{ t: 1.3, notes: [65, 69, 72, 77, 81], step: 0.11, vel: 0.12 }],
  bells: [{ t: SHOTS[9].voice + 9.6, midi: 77, vel: 0.1 }, { t: SHOTS[9].voice + 10.4, midi: 81, vel: 0.08 }],
};
H.setMusicRenderer((sec, sr, from) => renderScoreOffline(SCORE, sec, { sampleRate: sr, from }));

H.start();

/*
 * speech-bubble.js
 * Framework-agnostic vector speech-bubble generator.
 *
 * Every shape (ellipse, rounded rect, thought, whisper, burst, scream) is built
 * as a dense outline point-loop, then the tail (if any) is spliced into that SAME
 * loop, so body + tail always form ONE continuous closed <path> — no internal
 * boundary, no overlap, no double line. Everything is resolution-independent.
 *
 * Burst / scream outlines are seeded + irregular (mixed long/short spikes, jittered
 * angles, per-tip rounding) so they read as hand-drawn, never as a mechanical star.
 * The same seed always reproduces the same shape (stable after save / reopen).
 *
 * Pure ES module: computeBubblePath() / buildBubbleLayers() / buildBubbleSVG()
 * need no DOM. rasterizeBubble() is browser-only.
 */

/* ------------------------------------------------------------------ *
 *  Defaults
 * ------------------------------------------------------------------ */

export const DEFAULT_STYLE = {
  shapeType: 'ellipse',            // ellipse | roundedRect | thought | whisper | burst | scream
  // geometry
  cx: 320, cy: 200,
  bubbleWidth: 320,
  bubbleHeight: 200,
  bubbleRoundness: 0.6,            // ellipse/roundedRect: 0 = rect, 1 = ellipse
  viewWidth: 640, viewHeight: 480,
  // tail
  hasTail: true,
  tailTipX: 250, tailTipY: 430,
  tailBaseCenter: 0,
  tailBaseWidth: 74,
  tailCurvature: 1,
  // fill
  fillColor: '#ffffff',
  fillOpacity: 1,
  // stroke / border
  strokeStyle: 'solid',           // solid|dotted|dashed|double|handDrawn|blur|neon|none
  strokeColor: '#1a1a1a',
  strokeWidth: 4,
  strokeOpacity: 1,
  dashLength: 2,                  // multiples of strokeWidth
  dashGap: 2,
  handIrregularity: 0.5,          // hand-drawn wobble amount
  // double-line
  doubleGap: 4,
  doubleInnerColor: '#1a1a1a',
  doubleInnerWidth: 2,
  // effects (independent of strokeStyle)
  blurEnabled: false,
  blurRadius: 6,
  blurSpread: 3,
  blurColor: '#1a1a1a',
  blurOpacity: 0.7,
  showSharpStroke: true,
  neonEnabled: false,
  neonColor: '#4dd0ff',
  neonRadius: 8,
  neonSpread: 4,
  neonIntensity: 1,
  shadowEnabled: false,
  shadowColor: '#000000',
  shadowBlur: 8,
  shadowOffsetX: 6,
  shadowOffsetY: 8,
  shadowOpacity: 0.35,
  // layered opacity (multiplied by bubbleGroupOpacity at the final stage)
  effectOpacity: 1,
  textOpacity: 1,
  bubbleGroupOpacity: 1,
  // text
  text: '',
  textColor: '#1a1a1a',
  textSize: 16,
  // burst / scream
  burstPointCount: 12,
  burstInnerRadius: 0.74,          // × mean radius
  burstOuterRadius: 1.16,          // × mean radius
  burstIrregularity: 0.45,
  burstRoundness: 0.28,
  burstRotation: 0,                // radians
  burstSeed: 1337,
};

// legacy alias kept for older callers / tests
export const DEFAULT_PARAMS = DEFAULT_STYLE;

export function resolveStyle(style) { return { ...DEFAULT_STYLE, ...(style || {}) }; }

/** Fill missing fields with defaults — for loading older saved project data. */
export function migrateBubbleStyle(saved) {
  const s = { ...DEFAULT_STYLE, ...(saved || {}) };
  // clamp opacities into range
  for (const k of ['fillOpacity', 'strokeOpacity', 'effectOpacity', 'textOpacity', 'bubbleGroupOpacity', 'blurOpacity', 'shadowOpacity']) {
    s[k] = Math.max(0, Math.min(1, Number(s[k])));
  }
  if (!Number.isFinite(s.burstSeed)) s.burstSeed = (Math.random() * 1e9) | 0;
  return s;
}

/* ------------------------------------------------------------------ *
 *  Seeded RNG (mulberry32) — deterministic, so a seed reproduces a shape
 * ------------------------------------------------------------------ */

export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const sgn = (v) => (v < 0 ? -1 : 1);

/* ------------------------------------------------------------------ *
 *  Body outline generators — each returns a dense closed point loop
 * ------------------------------------------------------------------ */

function shapeExponent(roundness) { return 2 + (1 - clamp01(roundness)) * 6; }

function superellipseLoop(p, samples = 720) {
  const a = p.bubbleWidth / 2, b = p.bubbleHeight / 2;
  const e = 2 / shapeExponent(p.bubbleRoundness);
  const pts = [];
  for (let i = 0; i < samples; i++) {
    const t = (i / samples) * Math.PI * 2;
    const ct = Math.cos(t), st = Math.sin(t);
    pts.push({
      x: p.cx + a * sgn(ct) * Math.pow(Math.abs(ct), e),
      y: p.cy + b * sgn(st) * Math.pow(Math.abs(st), e),
    });
  }
  return pts;
}

/** Thought bubble: gently lumpy cloud (seeded bumps). */
function thoughtLoop(p) {
  const a = p.bubbleWidth / 2, b = p.bubbleHeight / 2;
  const rng = makeRng(p.burstSeed + 99);
  const lobes = 9;
  const amp = 0.14, phase = [], lobeAmp = [];
  for (let k = 0; k < lobes; k++) { phase.push(rng() * Math.PI * 2); lobeAmp.push(0.6 + rng() * 0.8); }
  const N = 720, pts = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    let r = 1 + amp * Math.abs(Math.sin(t * lobes / 2 + phase[0])) * lobeAmp[0];
    // add a couple of slow harmonics for organic variation
    r += 0.03 * Math.sin(t * 3 + phase[1]) + 0.02 * Math.sin(t * 5 + phase[2]);
    pts.push({ x: p.cx + Math.cos(t) * a * r, y: p.cy + Math.sin(t) * b * r });
  }
  return pts;
}

/**
 * Burst / scream outline: alternating outer spikes and inner valleys with seeded
 * irregularity (jittered angle, mixed long/short spikes, per-tip rounding).
 * Angle jitter is bounded to < half the vertex spacing and inner < outer always,
 * which guarantees the outline stays simple (no self-intersection).
 */
export function burstLoop(params) {
  const p = resolveStyle(params);
  const a = p.bubbleWidth / 2, b = p.bubbleHeight / 2;
  const N = Math.max(5, Math.round(p.burstPointCount));
  const rng = makeRng(p.burstSeed);
  const irr = clamp01(p.burstIrregularity);
  const step = (Math.PI * 2) / (N * 2);        // spacing between alternating vertices

  // 1. build the alternating vertex ring
  const verts = [];
  for (let k = 0; k < N * 2; k++) {
    const outer = k % 2 === 0;
    const baseAng = p.burstRotation + k * step;
    // bound jitter to < 0.45×spacing so consecutive angles stay strictly ordered
    // (monotonic angles + alternating radii = simple polygon, no self-intersection)
    const jitter = (rng() * 2 - 1) * irr * step * 0.45;
    const ang = baseAng + jitter;
    let rad;
    if (outer) {
      let lenVar = 1 + (rng() * 2 - 1) * irr * 0.55;       // mixed spike lengths
      if (rng() < 0.22) lenVar *= 1.18 + rng() * 0.22;     // occasional extra-long spike
      rad = p.burstOuterRadius * lenVar;
    } else {
      rad = p.burstInnerRadius * (1 + (rng() * 2 - 1) * irr * 0.16);
    }
    // per-vertex rounding factor (tips not perfectly uniform, never razor sharp)
    const round = Math.max(outer ? 0.06 : 0.35, clamp01(p.burstRoundness) * (0.55 + rng() * 0.9));
    verts.push({ x: p.cx + Math.cos(ang) * a * rad, y: p.cy + Math.sin(ang) * b * rad, round });
  }

  // 2. rounded-polygon: round each corner with a quadratic, then flatten to points
  const pts = [];
  const K = 8;
  for (let i = 0; i < verts.length; i++) {
    const P = verts[(i - 1 + verts.length) % verts.length];
    const C = verts[i];
    const Nx = verts[(i + 1) % verts.length];
    const inLen = Math.hypot(C.x - P.x, C.y - P.y);
    const outLen = Math.hypot(Nx.x - C.x, Nx.y - C.y);
    const r = Math.min(inLen, outLen) * 0.5 * C.round;
    const dInx = (C.x - P.x) / (inLen || 1), dIny = (C.y - P.y) / (inLen || 1);
    const dOutx = (Nx.x - C.x) / (outLen || 1), dOuty = (Nx.y - C.y) / (outLen || 1);
    const pIn = { x: C.x - dInx * r, y: C.y - dIny * r };
    const pOut = { x: C.x + dOutx * r, y: C.y + dOuty * r };
    pts.push(pIn);
    for (let j = 1; j < K; j++) {   // quadratic Bézier pIn -> C -> pOut
      const t = j / K, mt = 1 - t;
      pts.push({
        x: mt * mt * pIn.x + 2 * mt * t * C.x + t * t * pOut.x,
        y: mt * mt * pIn.y + 2 * mt * t * C.y + t * t * pOut.y,
      });
    }
    pts.push(pOut);
  }
  return pts;
}

export function outlineLoop(p) {
  switch (p.shapeType) {
    case 'burst':
    case 'scream': return burstLoop(p);
    case 'thought': return thoughtLoop(p);
    case 'whisper':
    case 'ellipse':
    case 'roundedRect':
    default: return superellipseLoop(p);
  }
}

/* ------------------------------------------------------------------ *
 *  Arc-length LUT over a point loop (monotonic -> never seams)
 * ------------------------------------------------------------------ */

export function buildLUT(points) {
  const N = points.length;
  const pt = points, s = new Array(N + 1);
  s[0] = 0;
  for (let i = 1; i <= N; i++) {
    const a = pt[i - 1], b = pt[i % N];
    s[i] = s[i - 1] + Math.hypot(b.x - a.x, b.y - a.y);
  }
  return { N, pt, s, total: s[N] };
}
// back-compat: build a LUT straight from params (superellipse)
export function buildOutlineLUT(params, samples = 1440) {
  return buildLUT(superellipseLoop(resolveStyle(params), samples));
}

export function pointAtDist(lut, dist) {
  let d = ((dist % lut.total) + lut.total) % lut.total;
  let lo = 0, hi = lut.N;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (lut.s[mid] < d) lo = mid + 1; else hi = mid; }
  const i = Math.max(1, lo);
  const s0 = lut.s[i - 1], s1 = lut.s[i];
  const f = s1 > s0 ? (d - s0) / (s1 - s0) : 0;
  const p0 = lut.pt[(i - 1) % lut.N], p1 = lut.pt[i % lut.N];
  return { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f };
}

export function tangentAtDist(lut, dist) {
  const e = Math.max(0.5, lut.total / 3000);
  const a = pointAtDist(lut, dist - e), b = pointAtDist(lut, dist + e);
  const dx = b.x - a.x, dy = b.y - a.y, m = Math.hypot(dx, dy) || 1;
  return { x: dx / m, y: dy / m };
}

function baseCenterDist(lut, p) {
  const target = Math.atan2(p.tailTipY - p.cy, p.tailTipX - p.cx);
  let best = 0, bestD = Infinity;
  for (let i = 0; i < lut.N; i++) {
    const pt = lut.pt[i];
    const ang = Math.atan2(pt.y - p.cy, pt.x - p.cx);
    let diff = Math.abs(ang - target);
    if (diff > Math.PI) diff = 2 * Math.PI - diff;
    if (diff < bestD) { bestD = diff; best = lut.s[i]; }
  }
  return best + p.tailBaseCenter;
}

/* ------------------------------------------------------------------ *
 *  Full outline loop (body + tail spliced into one continuous loop)
 * ------------------------------------------------------------------ */

export function computeOutline(params) {
  const p = resolveStyle(params);
  const bodyPts = outlineLoop(p);
  const lut = buildLUT(bodyPts);
  const total = lut.total;

  // text safe area (tail excluded; tighter for round shapes)
  const a = p.bubbleWidth / 2, b = p.bubbleHeight / 2;
  const shrink = (p.shapeType === 'burst' || p.shapeType === 'scream') ? p.burstInnerRadius * 0.82
    : (p.shapeType === 'thought') ? 0.72
      : 0.70 + (1 - clamp01(p.bubbleRoundness)) * 0.22;
  const pad = p.strokeWidth + 10;
  const halfW = Math.max(8, a * shrink - pad), halfH = Math.max(8, b * shrink - pad);
  const textRect = { x: p.cx - halfW, y: p.cy - halfH, w: halfW * 2, h: halfH * 2 };

  if (!p.hasTail) {
    return { loop: bodyPts.slice(), textRect, tip: null, baseCenter: null, A: null, B: null, lut };
  }

  const bc = baseCenterDist(lut, p);
  const half = Math.min(p.tailBaseWidth / 2, total / 2 - 4);
  const pA = bc - half, pB = bc + half;
  const A = pointAtDist(lut, pA), B = pointAtDist(lut, pB);
  const baseCenter = pointAtDist(lut, bc);
  const tip = { x: p.tailTipX, y: p.tailTipY };

  const loop = [];
  loop.push({ x: B.x, y: B.y });
  const longLen = total - 2 * half;
  const steps = Math.max(80, Math.round(longLen / 2.5));
  for (let i = 1; i <= steps; i++) loop.push(pointAtDist(lut, pB + (longLen * i) / steps)); // ...to A

  // tail: two cubic Béziers A -> tip -> B, sampled into points (keeps ONE loop)
  const curv = p.tailCurvature;
  let tanA = tangentAtDist(lut, pA), tanB = tangentAtDist(lut, pB);
  // guard: on spiky (burst) outlines the raw tangents can point across the base and
  // make the two tail halves cross. Keep each base handle on its own side of A↔B.
  const abx = A.x - B.x, aby = A.y - B.y;
  if (tanA.x * abx + tanA.y * aby < 0) tanA = { x: -tanA.x, y: -tanA.y };
  if (tanB.x * abx + tanB.y * aby < 0) tanB = { x: -tanB.x, y: -tanB.y };
  const hl = half * 0.9 * curv;
  const c1 = { x: A.x + tanA.x * hl, y: A.y + tanA.y * hl };
  const c4 = { x: B.x - tanB.x * hl, y: B.y - tanB.y * hl };
  const ax = tip.x - baseCenter.x, ay = tip.y - baseCenter.y;
  const am = Math.hypot(ax, ay) || 1;
  const axis = { x: ax / am, y: ay / am };
  const tipHL = Math.min(am * 0.34, half * 1.4);
  const c2 = { x: tip.x - axis.x * tipHL, y: tip.y - axis.y * tipHL };
  const c3 = { x: tip.x - axis.x * tipHL, y: tip.y - axis.y * tipHL };
  const cubic = (P0, C1, C2, P1, n) => {
    for (let i = 1; i <= n; i++) {
      const t = i / n, mt = 1 - t;
      const w0 = mt*mt*mt, w1 = 3*mt*mt*t, w2 = 3*mt*t*t, w3 = t*t*t;
      loop.push({ x: w0*P0.x + w1*C1.x + w2*C2.x + w3*P1.x, y: w0*P0.y + w1*C1.y + w2*C2.y + w3*P1.y });
    }
  };
  cubic(A, c1, c2, tip, 26);
  cubic(tip, c3, c4, B, 26);
  return { loop, textRect, tip, baseCenter, A, B, lut };
}

/* ------------------------------------------------------------------ *
 *  Point-loop -> path helpers
 * ------------------------------------------------------------------ */

export function loopToPath(loop) {
  if (!loop || !loop.length) return '';
  let d = `M ${loop[0].x.toFixed(2)} ${loop[0].y.toFixed(2)}`;
  for (let i = 1; i < loop.length; i++) d += ` L ${loop[i].x.toFixed(2)} ${loop[i].y.toFixed(2)}`;
  return d + ' Z';
}

function centroid(loop) {
  let x = 0, y = 0; for (const p of loop) { x += p.x; y += p.y; } return { x: x / loop.length, y: y / loop.length };
}
function scaleLoop(loop, c, factor) {
  return loop.map((p) => ({ x: c.x + (p.x - c.x) * factor, y: c.y + (p.y - c.y) * factor }));
}

/** Deterministic hand-drawn wobble: perturb the loop along its normal (seeded). */
function wobbleLoop(loop, seed, amount) {
  const rng = makeRng(seed);
  const H = 4, phase = [], freq = [], amp = [];
  for (let k = 0; k < H; k++) { phase.push(rng() * Math.PI * 2); freq.push(2 + k * 3 + Math.floor(rng() * 3)); amp.push((rng() * 0.6 + 0.4) / (k + 1)); }
  const n = loop.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n], next = loop[(i + 1) % n];
    let nx = next.y - prev.y, ny = -(next.x - prev.x);
    const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m;
    const t = (i / n) * Math.PI * 2;
    let w = 0; for (let k = 0; k < H; k++) w += amp[k] * Math.sin(t * freq[k] + phase[k]);
    const off = w * amount;
    out[i] = { x: loop[i].x + nx * off, y: loop[i].y + ny * off };
  }
  return out;
}

/* ------------------------------------------------------------------ *
 *  computeBubblePath — the primary `d` calculator
 * ------------------------------------------------------------------ */

export function computeBubblePath(params) {
  const p = resolveStyle(params);
  const o = computeOutline(p);
  let loop = o.loop;
  if (p.strokeStyle === 'handDrawn') loop = wobbleLoop(loop, p.burstSeed + 7, (p.handIrregularity || 0.5) * (p.strokeWidth * 0.9 + 3));
  return { d: loopToPath(loop), loop, textRect: o.textRect, tip: o.tip, baseCenter: o.baseCenter, A: o.A, B: o.B, lut: o.lut };
}

/* ------------------------------------------------------------------ *
 *  buildBubbleLayers — the single source of truth for rendering.
 *  Returns plain descriptors the editor and the exporter both render,
 *  so on-screen and exported output are identical.
 * ------------------------------------------------------------------ */

export function buildBubbleLayers(params) {
  const p = resolveStyle(params);
  const o = computeOutline(p);
  const c = centroid(o.loop);
  const baseD = loopToPath(o.loop);
  const meanR = (p.bubbleWidth + p.bubbleHeight) / 4 || 1;

  // ---- border layer (from strokeStyle) ----
  const borders = [];
  const cap = 'round', join = 'round';
  const style = p.strokeStyle;
  const forceBlur = style === 'blur';
  const forceNeon = style === 'neon';
  const dashUnit = Math.max(0.5, p.strokeWidth);
  if (style === 'solid' || forceBlur || forceNeon) {
    if (!forceBlur || p.showSharpStroke) borders.push({ d: baseD, stroke: p.strokeColor, strokeWidth: p.strokeWidth, dash: null, cap, join });
  } else if (style === 'dotted') {
    borders.push({ d: baseD, stroke: p.strokeColor, strokeWidth: p.strokeWidth, dash: `0.01 ${(p.dashGap * dashUnit).toFixed(2)}`, cap, join });
  } else if (style === 'dashed') {
    borders.push({ d: baseD, stroke: p.strokeColor, strokeWidth: p.strokeWidth, dash: `${(p.dashLength * dashUnit).toFixed(2)} ${(p.dashGap * dashUnit).toFixed(2)}`, cap: 'butt', join });
  } else if (style === 'double') {
    const outerD = loopToPath(scaleLoop(o.loop, c, 1 + p.doubleGap / meanR));
    borders.push({ d: outerD, stroke: p.strokeColor, strokeWidth: p.strokeWidth, dash: null, cap, join });
    borders.push({ d: baseD, stroke: p.doubleInnerColor, strokeWidth: p.doubleInnerWidth, dash: null, cap, join });
  } else if (style === 'handDrawn') {
    const l1 = wobbleLoop(o.loop, p.burstSeed + 7, (p.handIrregularity || 0.5) * (p.strokeWidth * 0.9 + 3));
    const l2 = wobbleLoop(o.loop, p.burstSeed + 71, (p.handIrregularity || 0.5) * (p.strokeWidth * 0.7 + 2));
    borders.push({ d: loopToPath(l1), stroke: p.strokeColor, strokeWidth: p.strokeWidth, dash: null, cap, join });
    borders.push({ d: loopToPath(l2), stroke: p.strokeColor, strokeWidth: p.strokeWidth * 0.6, dash: null, cap, join, opacity: 0.55 });
  }
  // style === 'none' -> no border

  // ---- effects layer (shadow, blur, neon) ----
  const effects = [];
  const wantBlur = p.blurEnabled || forceBlur;
  const wantNeon = p.neonEnabled || forceNeon;
  if (p.shadowEnabled) {
    effects.push({ kind: 'shadow', d: baseD, fill: p.shadowColor, stroke: 'none', opacity: p.shadowOpacity,
      filter: 'shadow', translate: `${p.shadowOffsetX} ${p.shadowOffsetY}` });
  }
  if (wantNeon) {
    effects.push({ kind: 'neonWide', d: baseD, fill: 'none', stroke: p.neonColor, strokeWidth: p.strokeWidth + p.neonSpread * 2, opacity: 0.55 * p.neonIntensity, filter: 'neonWide' });
    effects.push({ kind: 'neonSoft', d: baseD, fill: 'none', stroke: p.neonColor, strokeWidth: p.strokeWidth + p.neonSpread, opacity: 0.9 * p.neonIntensity, filter: 'neonSoft' });
  }
  if (wantBlur) {
    effects.push({ kind: 'blur', d: baseD, fill: 'none', stroke: p.blurColor, strokeWidth: p.strokeWidth + p.blurSpread * 2, opacity: p.blurOpacity, filter: 'blur' });
  }

  // filter parameter values (userspace; scale with viewBox on export)
  const filters = {
    blur: p.blurRadius,
    neonSoft: p.neonRadius * 0.6,
    neonWide: p.neonRadius * 1.4,
    shadow: p.shadowBlur,
  };

  return {
    resolved: p,
    outline: o,
    fill: { d: baseD, fill: p.fillColor, fillOpacity: p.fillColor === 'none' ? 0 : p.fillOpacity },
    borders, effects, filters,
    opacities: {
      fill: p.fillOpacity, stroke: p.strokeOpacity, effect: p.effectOpacity,
      text: p.textOpacity, group: p.bubbleGroupOpacity,
    },
    textRect: o.textRect,
  };
}

/* ------------------------------------------------------------------ *
 *  buildBubbleSVG — standalone document string (transparent background)
 * ------------------------------------------------------------------ */

function esc(t) { return String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function buildBubbleSVG(params, opts = {}) {
  const L = buildBubbleLayers(params);
  const p = L.resolved;
  const W = opts.width || p.viewWidth;
  const H = opts.height || p.viewHeight;
  const op = L.opacities;

  const filterDefs = `
  <filter id="sb-blur" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="${L.filters.blur}"/></filter>
  <filter id="sb-neonSoft" x="-120%" y="-120%" width="340%" height="340%"><feGaussianBlur stdDeviation="${L.filters.neonSoft}"/></filter>
  <filter id="sb-neonWide" x="-160%" y="-160%" width="420%" height="420%"><feGaussianBlur stdDeviation="${L.filters.neonWide}"/></filter>
  <filter id="sb-shadow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="${L.filters.shadow}"/></filter>`;

  const fmap = { blur: 'sb-blur', neonSoft: 'sb-neonSoft', neonWide: 'sb-neonWide', shadow: 'sb-shadow' };
  const effectsSVG = L.effects.map((e) => {
    const tr = e.translate ? ` transform="translate(${e.translate})"` : '';
    const sw = e.strokeWidth != null ? ` stroke-width="${e.strokeWidth}"` : '';
    return `<path d="${e.d}" fill="${e.fill}" stroke="${e.stroke}"${sw} stroke-linejoin="round" stroke-linecap="round" opacity="${e.opacity}" filter="url(#${fmap[e.filter]})"${tr}/>`;
  }).join('\n    ');

  const bordersSVG = L.borders.map((b) => {
    const dash = b.dash ? ` stroke-dasharray="${b.dash}"` : '';
    const o2 = b.opacity != null ? ` opacity="${b.opacity}"` : '';
    return `<path d="${b.d}" fill="none" stroke="${b.stroke}" stroke-width="${b.strokeWidth}" stroke-linejoin="${b.join}" stroke-linecap="${b.cap}"${dash}${o2}/>`;
  }).join('\n    ');

  let textSVG = '';
  if (p.text) {
    const tr = L.textRect;
    const lines = esc(p.text).split('\n').map((l) => `<div>${l || '&#160;'}</div>`).join('');
    textSVG = `<g opacity="${op.text}"><foreignObject x="${tr.x.toFixed(2)}" y="${tr.y.toFixed(2)}" width="${tr.w.toFixed(2)}" height="${tr.h.toFixed(2)}">`
      + `<div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;text-align:center;`
      + `font-family:Inter,system-ui,sans-serif;font-size:${p.textSize}px;font-weight:500;line-height:1.35;color:${p.textColor};">${lines}</div></foreignObject></g>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${p.viewWidth} ${p.viewHeight}" width="${W}" height="${H}">
  <defs>${filterDefs}
  </defs>
  <g class="bubble-root" opacity="${op.group}">
    <g class="bubble-effects" opacity="${op.effect}">
    ${effectsSVG}
    </g>
    <path class="bubble-fill" d="${L.fill.d}" fill="${L.fill.fill === 'none' ? 'none' : L.fill.fill}" fill-opacity="${op.fill}" stroke="none"/>
    <g class="bubble-stroke" stroke-opacity="${op.stroke}">
    ${bordersSVG}
    </g>
    <g class="bubble-text">${textSVG}</g>
  </g>
</svg>`;
}

/* ------------------------------------------------------------------ *
 *  Raster export (browser) — re-render at target resolution, transparent bg
 * ------------------------------------------------------------------ */

export function rasterizeBubble(params, scale = 1, type = 'image/png', quality = 0.95) {
  const p = resolveStyle(params);
  const W = p.viewWidth * scale, H = p.viewHeight * scale;
  const svg = buildBubbleSVG(p, { width: W, height: H });
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      if (type === 'image/jpeg') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); } // JPEG has no alpha
      ctx.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      cv.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), type, quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('SVG load failed')); };
    img.src = url;
  });
}

/* ------------------------------------------------------------------ *
 *  Migration from legacy raster-bubble descriptors
 * ------------------------------------------------------------------ */

export function migrateRasterBubble(legacy = {}) {
  const width = legacy.width ?? 320, height = legacy.height ?? 200;
  const cx = (legacy.x ?? 0) + width / 2, cy = (legacy.y ?? 0) + height / 2;
  const shapeMap = { rect: 'roundedRect', rounded: 'roundedRect', ellipse: 'ellipse', circle: 'ellipse', burst: 'burst', scream: 'scream', thought: 'thought' };
  const shapeType = shapeMap[legacy.shape] ?? 'ellipse';
  const roundByShape = { roundedRect: 0.4, ellipse: 1 };
  const dirAngles = { down: Math.PI/2, up: -Math.PI/2, right: 0, left: Math.PI,
    'down-right': Math.PI/4, 'down-left': 3*Math.PI/4, 'up-right': -Math.PI/4, 'up-left': -3*Math.PI/4 };
  const angle = legacy.tailAngle ?? dirAngles[legacy.tailDir] ?? Math.PI / 2;
  const reach = legacy.tailLength ?? Math.max(width, height) * 0.7;
  return migrateBubbleStyle({
    shapeType, cx, cy, bubbleWidth: width, bubbleHeight: height,
    bubbleRoundness: legacy.bubbleRoundness ?? roundByShape[shapeType] ?? (Math.abs(width - height) < 4 ? 1 : 0.9),
    hasTail: legacy.hasTail ?? true,
    tailTipX: cx + Math.cos(angle) * (Math.max(width, height) / 2 + reach),
    tailTipY: cy + Math.sin(angle) * (Math.max(width, height) / 2 + reach),
    tailBaseWidth: legacy.tailWidth ?? Math.min(width, height) * 0.36,
    strokeWidth: legacy.stroke ?? legacy.strokeWidth ?? 4,
    strokeColor: legacy.strokeColor ?? '#1a1a1a',
    fillColor: legacy.fill ?? legacy.fillColor ?? '#ffffff',
    text: legacy.text ?? '',
    burstSeed: legacy.burstSeed ?? ((Math.random() * 1e9) | 0),
  });
}

/* ------------------------------------------------------------------ *
 *  Test helpers
 * ------------------------------------------------------------------ */

export function flattenPathPoints(d) {
  const pts = [];
  for (const tok of d.trim().split(/(?=[MLCZ])/)) {
    const t = tok.trim();
    if (t[0] === 'M' || t[0] === 'L') {
      const n = t.slice(1).trim().split(/\s+/).map(Number);
      pts.push({ x: n[0], y: n[1] });
    }
  }
  return pts;
}

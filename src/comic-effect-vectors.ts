export type ComicEffectBounds = { x: number; y: number; width: number; height: number; right: number; bottom: number };
export type ComicEffectMark =
  | { kind: "line"; points: { x: number; y: number }[]; color: string; width: number; opacity: number }
  | { kind: "dot"; x: number; y: number; radius: number; color: string; opacity: number };

export type ComicEffectOptions = {
  preset: string;
  color: string;
  accentColor?: string;
  density?: number;
  thickness?: number;
  spread?: number;
  roughness?: number;
  rotation?: number;
  safeZone?: number;
};

export const COMIC_EFFECT_CATEGORIES = [
  { id: "focus", name: "중앙 집중선", presets: [{ id: "focus-classic", name: "클래식 방사" }, { id: "focus-weight", name: "굵기 혼합" }, { id: "focus-swirl", name: "곡선 소용돌이" }, { id: "focus-double", name: "이중 밀도" }] },
  { id: "explosion", name: "충격 · 폭발", presets: [{ id: "explosion-small", name: "소형 버스트" }, { id: "explosion-medium", name: "중형 폭발" }, { id: "explosion-flash", name: "대형 플래시" }, { id: "explosion-ring", name: "충격파 링" }] },
  { id: "hatch", name: "위압감 해칭", presets: [{ id: "hatch-vertical", name: "상하형" }, { id: "hatch-horizontal", name: "좌우형" }, { id: "hatch-surround", name: "사방 포위" }, { id: "hatch-bottom", name: "하단 밀집" }] },
  { id: "aura", name: "감정 오라", presets: [{ id: "aura-rage", name: "분노" }, { id: "aura-fear", name: "공포" }, { id: "aura-despair", name: "절망" }, { id: "aura-killing", name: "살기" }, { id: "aura-fluster", name: "당황" }] },
  { id: "speed", name: "속도선", presets: [{ id: "speed-horizontal", name: "가로" }, { id: "speed-vertical", name: "세로" }, { id: "speed-diagonal", name: "대각선" }, { id: "speed-wobble", name: "곡선 · 떨림" }] },
  { id: "halftone", name: "망점 그라데이션", presets: [{ id: "halftone-edge", name: "가장자리 집중" }, { id: "halftone-reverse", name: "역 그라데이션" }, { id: "halftone-vignette", name: "원형 비네트" }, { id: "halftone-panel", name: "사각 패널" }] },
] as const;

export const comicEffectPresetName = (preset: string) => {
  for (const category of COMIC_EFFECT_CATEGORIES) {
    for (const item of category.presets as readonly { id: string; name: string }[]) if (item.id === preset) return item.name;
  }
  return "연출 벡터";
};

const hash = (value: string) => Array.from(value).reduce((result, character) => ((result * 31) + character.charCodeAt(0)) >>> 0, 2166136261);
const mulberry32 = (seed: number) => () => {
  let value = seed += 0x6D2B79F5;
  value = Math.imul(value ^ value >>> 15, value | 1);
  value ^= value + Math.imul(value ^ value >>> 7, value | 61);
  return ((value ^ value >>> 14) >>> 0) / 4294967296;
};
const radians = (degrees: number) => degrees * Math.PI / 180;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function createComicEffectMarks(options: ComicEffectOptions, bounds: ComicEffectBounds): ComicEffectMark[] {
  const density = clamp(options.density ?? 55, 0, 100);
  const thickness = clamp(options.thickness ?? 48, 0, 100);
  const spread = clamp(options.spread ?? 55, 0, 100);
  const roughness = clamp(options.roughness ?? 44, 0, 100);
  const rotation = radians(options.rotation ?? 0);
  const safeZone = clamp(options.safeZone ?? 34, 6, 62);
  const random = mulberry32(hash(`${options.preset}:${bounds.width}:${bounds.height}`));
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;
  const min = Math.min(bounds.width, bounds.height);
  const max = Math.hypot(bounds.width, bounds.height);
  const safe = min * (safeZone / 100) * .86;
  const outer = max * (.55 + spread / 180);
  const lineWidth = .7 + thickness / 42;
  const count = Math.round(18 + density * .55);
  const accent = options.accentColor;
  const colorFor = (index: number) => accent && index % 9 === 0 ? accent : options.color;
  const marks: ComicEffectMark[] = [];
  const rayPoint = (angle: number, distance: number) => ({ x: cx + Math.cos(angle) * distance, y: cy + Math.sin(angle) * distance });
  const line = (points: { x: number; y: number }[], index: number, width = lineWidth, opacity = 1) => marks.push({ kind: "line", points, color: colorFor(index), width, opacity });

  if (options.preset.startsWith("focus")) {
    const multiplier = options.preset === "focus-double" ? 1.55 : 1;
    const total = Math.round(count * multiplier);
    for (let index = 0; index < total; index++) {
      const angle = rotation + (index / total) * Math.PI * 2 + (random() - .5) * .045;
      const inner = safe + min * (.025 + random() * .1);
      const end = outer * (.73 + random() * .4);
      const start = rayPoint(angle, inner);
      const finish = rayPoint(angle, end);
      if (options.preset === "focus-swirl") {
        const curve = (random() - .5) * min * (.15 + roughness / 500);
        const middle = rayPoint(angle + .18 + curve / min, (inner + end) / 2);
        line([start, middle, finish], index, lineWidth * (.8 + random() * .9), .6 + random() * .4);
      } else {
        const width = options.preset === "focus-weight" ? lineWidth * (.55 + random() * 1.85) : lineWidth * (.72 + random() * .75);
        line([start, finish], index, width, .62 + random() * .38);
      }
    }
  } else if (options.preset.startsWith("explosion")) {
    const total = Math.round(count * .68);
    for (let index = 0; index < total; index++) {
      const angle = rotation + index / total * Math.PI * 2 + (random() - .5) * .11;
      const burst = options.preset === "explosion-small" ? .58 : options.preset === "explosion-flash" ? 1.14 : .82;
      const inner = safe * (.18 + random() * .45);
      const end = outer * burst * (.48 + random() * .42);
      line([rayPoint(angle, inner), rayPoint(angle, end)], index, lineWidth * (1 + random() * 1.5), .72 + random() * .28);
    }
    if (options.preset === "explosion-ring") {
      for (let ring = 0; ring < 2; ring++) {
        const radius = safe * (1.25 + ring * .6);
        const points = Array.from({ length: 25 }, (_, index) => rayPoint(rotation + index / 24 * Math.PI * 2, radius * (1 + Math.sin(index * 2.4) * .05)));
        line(points, ring, lineWidth * 1.35, .85);
      }
    }
  } else if (options.preset.startsWith("hatch")) {
    const total = Math.round(13 + density * .24);
    const direction = options.preset === "hatch-horizontal" ? Math.PI / 2 : options.preset === "hatch-bottom" ? 0 : options.preset === "hatch-surround" ? Math.PI / 4 : 0;
    for (let index = 0; index < total; index++) {
      const offset = -max * .52 + index / Math.max(1, total - 1) * max * 1.04;
      const angle = direction + rotation + (options.preset === "hatch-surround" && index % 2 ? Math.PI / 2 : 0);
      const dx = Math.cos(angle); const dy = Math.sin(angle);
      const px = -dy; const py = dx;
      const length = max * (.42 + spread / 190) * (.7 + random() * .45);
      const origin = { x: cx + px * offset, y: cy + py * offset };
      const a = { x: origin.x - dx * length, y: origin.y - dy * length };
      const b = { x: origin.x + dx * length, y: origin.y + dy * length };
      if (options.preset === "hatch-bottom" && origin.y < cy - safe * .2) continue;
      line([a, b], index, lineWidth * (.55 + random() * .6), .34 + random() * .42);
    }
  } else if (options.preset.startsWith("aura")) {
    const total = Math.round(19 + density * .4);
    const style = options.preset.split("-")[1];
    for (let index = 0; index < total; index++) {
      const angle = rotation + index / total * Math.PI * 2;
      const spike = style === "rage" || style === "killing" ? 1.25 : style === "fear" ? .8 : 1;
      const inner = safe * (.92 + random() * .22);
      const end = outer * (.38 + random() * .34) * spike;
      const jitter = (random() - .5) * min * (.05 + roughness / 700);
      line([rayPoint(angle - .04, inner), rayPoint(angle + jitter / min, (inner + end) / 2), rayPoint(angle + .025, end)], index, lineWidth * (.9 + random() * 1.2), .42 + random() * .45);
    }
  } else if (options.preset.startsWith("speed")) {
    const total = Math.round(12 + density * .34);
    const base = options.preset === "speed-vertical" ? Math.PI / 2 : options.preset === "speed-diagonal" ? -Math.PI / 5 : rotation;
    const direction = options.preset === "speed-horizontal" ? rotation : base + rotation;
    const dx = Math.cos(direction); const dy = Math.sin(direction);
    const px = -dy; const py = dx;
    for (let index = 0; index < total; index++) {
      const offset = -max * .57 + random() * max * 1.14;
      const length = max * (.28 + random() * (.35 + spread / 300));
      const center = { x: cx + px * offset, y: cy + py * offset };
      const start = { x: center.x - dx * length / 2, y: center.y - dy * length / 2 };
      const end = { x: center.x + dx * length / 2, y: center.y + dy * length / 2 };
      if (options.preset === "speed-wobble") {
        const wobble = (random() - .5) * min * (.06 + roughness / 720);
        line([start, { x: center.x + px * wobble, y: center.y + py * wobble }, end], index, lineWidth * (.72 + random() * 1.1), .36 + random() * .5);
      } else line([start, end], index, lineWidth * (.7 + random() * 1.1), .36 + random() * .5);
    }
  } else {
    const step = Math.max(6, Math.round(16 - density / 13));
    for (let y = bounds.y + step / 2, row = 0; y < bounds.bottom; y += step, row++) {
      for (let x = bounds.x + step / 2, column = 0; x < bounds.right; x += step, column++) {
        const dx = x - cx; const dy = y - cy; const ratio = Math.hypot(dx, dy) / Math.max(1, max / 2);
        const mode = options.preset;
        const amount = mode === "halftone-reverse" ? 1 - clamp(ratio, 0, 1) : mode === "halftone-panel" ? clamp(Math.max(Math.abs(dx) / (bounds.width / 2), Math.abs(dy) / (bounds.height / 2)), 0, 1) : clamp(ratio, 0, 1);
        const vignette = mode === "halftone-vignette" ? Math.pow(clamp(ratio, 0, 1), 1.8) : amount;
        const radius = (step * .07) + vignette * step * (.12 + thickness / 360);
        if (radius > .35) marks.push({ kind: "dot", x, y, radius, color: colorFor(row + column), opacity: .18 + vignette * .65 });
      }
    }
  }
  return marks;
}

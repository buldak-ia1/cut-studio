/**
 * Browser-native image processing services used by the editor.  They deliberately
 * operate on a single image source at a time: callers never hand them a stage or
 * page canvas, which prevents a layer operation from leaking into other layers.
 */

export type LayerMask = {
  enabled: boolean;
  mode: "keep-subject" | "remove-subject";
  source: "auto" | "manual" | "auto-and-manual";
  maskData: string;
  width: number;
  height: number;
  feather: number;
  expand: number;
  smooth: number;
  contrast: number;
  decontaminateColor: number;
  inverted: boolean;
};

export type SegmentationCandidate = {
  id: string;
  label: string;
  maskData: string;
  width: number;
  height: number;
  coverage: number;
};

export type UpscaleImageType = "auto" | "illustration" | "comic" | "photo" | "line-art" | "mono-comic" | "pixel-art";
export type UpscaleRange = "layer" | "mask" | "opaque";
export type UpscaleOptions = {
  scale: number;
  strength: number;
  imageType: UpscaleImageType;
  denoise: boolean;
  deblock: boolean;
  deblur: boolean;
  sharpen: boolean;
  preserveLines: boolean;
  reduceColorBleed: boolean;
  antiAlias: boolean;
  preserveColor: boolean;
  preserveAlpha: boolean;
  range: UpscaleRange;
  maskData?: string;
  tileSize?: number;
};

export type UpscaleProgress = { progress: number; stage: string; completedTiles: number; totalTiles: number };
export type UpscaleResult = { dataUrl: string; width: number; height: number; tileCount: number };
export interface UpscaleProvider {
  upscale(source: string, options: UpscaleOptions, onProgress?: (value: UpscaleProgress) => void, signal?: AbortSignal): Promise<UpscaleResult>;
}

const MAX_IMAGE_PIXELS = 64_000_000;

const assertNotAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException("작업이 취소되었습니다.", "AbortError");
};

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

const createCanvas = (width: number, height: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d", { alpha: true, willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D를 초기화할 수 없습니다.");
  return { canvas, ctx };
};

export const loadRasterImage = (source: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
  image.src = source;
});

const alphaMaskCanvas = async (maskData: string, width: number, height: number) => {
  const mask = await loadRasterImage(maskData);
  const { canvas, ctx } = createCanvas(width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mask, 0, 0, width, height);
  return canvas;
};

/** A small alpha-only morphology pass.  It is cached by the caller's image key. */
const adjustMaskCanvas = (source: HTMLCanvasElement, mask: LayerMask) => {
  const { canvas, ctx } = createCanvas(source.width, source.height);
  ctx.drawImage(source, 0, 0);
  const radius = Math.min(8, Math.abs(Math.round(mask.expand)));
  const needsMorphology = radius > 0;
  if (needsMorphology) {
    const input = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const output = ctx.createImageData(canvas.width, canvas.height);
    const offset = [-radius, 0, radius];
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        let alpha = mask.expand >= 0 ? 0 : 255;
        for (const dy of offset) for (const dx of offset) {
          const sx = Math.max(0, Math.min(canvas.width - 1, x + dx));
          const sy = Math.max(0, Math.min(canvas.height - 1, y + dy));
          const value = input.data[(sy * canvas.width + sx) * 4 + 3];
          alpha = mask.expand >= 0 ? Math.max(alpha, value) : Math.min(alpha, value);
        }
        const index = (y * canvas.width + x) * 4;
        output.data[index] = output.data[index + 1] = output.data[index + 2] = 255;
        output.data[index + 3] = alpha;
      }
    }
    ctx.putImageData(output, 0, 0);
  }
  const blur = Math.max(0, Math.min(48, mask.feather + mask.smooth * .22));
  if (blur) {
    const filtered = createCanvas(canvas.width, canvas.height);
    filtered.ctx.filter = `blur(${blur}px)`;
    filtered.ctx.drawImage(canvas, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(filtered.canvas, 0, 0);
  }
  if (mask.contrast !== 0) {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const multiplier = 1 + Math.max(-.9, Math.min(2.5, mask.contrast / 100));
    for (let index = 3; index < pixels.data.length; index += 4) {
      pixels.data[index] = Math.max(0, Math.min(255, (pixels.data[index] - 128) * multiplier + 128));
    }
    ctx.putImageData(pixels, 0, 0);
  }
  return canvas;
};

/** Applies the mask after original pixels are decoded and before panel transforms. */
export const composeMaskedImage = async (source: string, mask?: LayerMask) => {
  if (!mask?.enabled) return source;
  const image = await loadRasterImage(source);
  const { canvas, ctx } = createCanvas(image.naturalWidth || image.width, image.naturalHeight || image.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const rawMask = await alphaMaskCanvas(mask.maskData, canvas.width, canvas.height);
  const adjusted = adjustMaskCanvas(rawMask, mask);
  const remove = mask.mode === "remove-subject" !== mask.inverted;
  ctx.globalCompositeOperation = remove ? "destination-out" : "destination-in";
  ctx.drawImage(adjusted, 0, 0);
  return canvas.toDataURL("image/png");
};

export const combineSegmentationCandidates = async (candidates: SegmentationCandidate[]) => {
  if (!candidates.length) throw new Error("선택된 피사체가 없습니다.");
  const { canvas, ctx } = createCanvas(candidates[0].width, candidates[0].height);
  const output = ctx.createImageData(canvas.width, canvas.height);
  for (const candidate of candidates) {
    const candidateCanvas = await alphaMaskCanvas(candidate.maskData, canvas.width, canvas.height);
    const data = candidateCanvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let index = 3; index < output.data.length; index += 4) {
      output.data[index - 3] = output.data[index - 2] = output.data[index - 1] = 255;
      output.data[index] = Math.max(output.data[index], data[index]);
    }
  }
  ctx.putImageData(output, 0, 0);
  return canvas.toDataURL("image/png");
};

/**
 * A local foreground estimator.  It keeps the engine interface model-ready while
 * remaining completely offline: border colour modelling plus connected components
 * produces multiple editable subject candidates and never transmits the image.
 */
export const detectForegroundCandidates = async (source: string, onProgress?: (value: number) => void, signal?: AbortSignal): Promise<SegmentationCandidate[]> => {
  assertNotAborted(signal);
  onProgress?.(.05);
  const image = await loadRasterImage(source);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (width * height > MAX_IMAGE_PIXELS) throw new Error("이미지가 너무 큽니다. 더 작은 원본 또는 잘라낸 영역으로 다시 시도하세요.");
  const { canvas, ctx } = createCanvas(width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const border: number[][] = [];
  const step = Math.max(1, Math.floor(Math.max(width, height) / 700));
  const sample = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    if (pixels[index + 3] > 10) border.push([pixels[index], pixels[index + 1], pixels[index + 2]]);
  };
  for (let x = 0; x < width; x += step) { sample(x, 0); sample(x, height - 1); }
  for (let y = 0; y < height; y += step) { sample(0, y); sample(width - 1, y); }
  const background = border.length ? [0, 1, 2].map((channel) => border.reduce((sum, value) => sum + value[channel], 0) / border.length) : [255, 255, 255];
  const variance = border.length ? border.reduce((sum, value) => sum + Math.hypot(value[0] - background[0], value[1] - background[1], value[2] - background[2]), 0) / border.length : 18;
  const threshold = Math.max(24, Math.min(96, 26 + variance * 1.25));
  const foreground = new Uint8Array(width * height);
  for (let index = 0; index < foreground.length; index++) {
    const pixel = index * 4;
    const distance = Math.hypot(pixels[pixel] - background[0], pixels[pixel + 1] - background[1], pixels[pixel + 2] - background[2]);
    foreground[index] = pixels[pixel + 3] > 8 && distance > threshold ? 1 : 0;
  }
  onProgress?.(.42);
  await nextFrame(); assertNotAborted(signal);
  const visited = new Uint8Array(foreground.length);
  const components: number[][] = [];
  const minPixels = Math.max(80, Math.floor(width * height * .0015));
  for (let start = 0; start < foreground.length; start++) {
    if (!foreground[start] || visited[start]) continue;
    const queue = [start]; const component: number[] = []; visited[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head]; component.push(current);
      const x = current % width; const y = Math.floor(current / width);
      const neighbours = [x > 0 ? current - 1 : -1, x + 1 < width ? current + 1 : -1, y > 0 ? current - width : -1, y + 1 < height ? current + width : -1];
      for (const next of neighbours) if (next >= 0 && foreground[next] && !visited[next]) { visited[next] = 1; queue.push(next); }
    }
    if (component.length >= minPixels) components.push(component);
    if (start % Math.max(1, width * 100) === 0) { await nextFrame(); assertNotAborted(signal); }
  }
  components.sort((a, b) => b.length - a.length);
  const major = components.slice(0, 6);
  if (!major.length) {
    // A uniform or already-transparent image is a valid foreground candidate.
    major.push(Array.from({ length: width * height }, (_, index) => index).filter((index) => pixels[index * 4 + 3] > 8));
  }
  const results: SegmentationCandidate[] = [];
  for (let componentIndex = 0; componentIndex < major.length; componentIndex++) {
    const mask = ctx.createImageData(width, height);
    for (const index of major[componentIndex]) {
      const pixel = index * 4;
      mask.data[pixel] = mask.data[pixel + 1] = mask.data[pixel + 2] = 255;
      mask.data[pixel + 3] = 255;
    }
    const maskCanvas = createCanvas(width, height);
    maskCanvas.ctx.putImageData(mask, 0, 0);
    results.push({ id: `subject-${componentIndex}`, label: componentIndex === 0 ? "가장 큰 피사체" : `피사체 ${componentIndex + 1}`, maskData: maskCanvas.canvas.toDataURL("image/png"), width, height, coverage: major[componentIndex].length / (width * height) });
  }
  onProgress?.(1);
  return results;
};

const sharpenTile = (ctx: CanvasRenderingContext2D, amount: number, preserveLines: boolean, denoise: boolean) => {
  if (!amount) return;
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const source = new Uint8ClampedArray(image.data);
  const lineFactor = preserveLines ? 1.25 : 1;
  for (let y = 1; y < ctx.canvas.height - 1; y++) for (let x = 1; x < ctx.canvas.width - 1; x++) {
    const index = (y * ctx.canvas.width + x) * 4;
    if (source[index + 3] < 4) continue;
    for (let channel = 0; channel < 3; channel++) {
      const average = (source[index - 4 + channel] + source[index + 4 + channel] + source[index - ctx.canvas.width * 4 + channel] + source[index + ctx.canvas.width * 4 + channel]) / 4;
      const base = denoise ? source[index + channel] * .82 + average * .18 : source[index + channel];
      image.data[index + channel] = Math.max(0, Math.min(255, base + (source[index + channel] - average) * amount * lineFactor));
    }
  }
  ctx.putImageData(image, 0, 0);
};

/** Conservative, tiled pixel enhancement provider.  It is deterministic and never generates new objects. */
export const upscaleImage = async (source: string, options: UpscaleOptions, onProgress?: (value: UpscaleProgress) => void, signal?: AbortSignal): Promise<UpscaleResult> => {
  assertNotAborted(signal);
  const image = await loadRasterImage(source);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  const scale = Math.max(1, Math.min(4, options.scale));
  const width = Math.round(sourceWidth * scale); const height = Math.round(sourceHeight * scale);
  if (width * height > MAX_IMAGE_PIXELS) throw new Error("결과 이미지가 안전한 메모리 한도를 초과합니다. 배율 또는 처리 범위를 줄이세요.");
  const sourceCanvas = createCanvas(sourceWidth, sourceHeight); sourceCanvas.ctx.drawImage(image, 0, 0);
  const output = createCanvas(width, height);
  const baseline = createCanvas(width, height);
  baseline.ctx.imageSmoothingEnabled = options.imageType !== "pixel-art";
  baseline.ctx.imageSmoothingQuality = "high";
  baseline.ctx.drawImage(sourceCanvas.canvas, 0, 0, width, height);
  const tileSize = Math.max(128, Math.min(1024, options.tileSize ?? (width * height > 24_000_000 ? 384 : 640)));
  const overlap = options.imageType === "pixel-art" ? 0 : 12;
  const columns = Math.ceil(width / tileSize); const rows = Math.ceil(height / tileSize); const totalTiles = columns * rows;
  let complete = 0;
  onProgress?.({ progress: .03, stage: "이미지 데이터 준비", completedTiles: 0, totalTiles });
  for (let tileY = 0; tileY < height; tileY += tileSize) for (let tileX = 0; tileX < width; tileX += tileSize) {
    assertNotAborted(signal);
    const coreWidth = Math.min(tileSize, width - tileX); const coreHeight = Math.min(tileSize, height - tileY);
    const left = Math.min(overlap, tileX); const top = Math.min(overlap, tileY);
    const right = Math.min(overlap, width - (tileX + coreWidth)); const bottom = Math.min(overlap, height - (tileY + coreHeight));
    const drawX = tileX - left; const drawY = tileY - top; const drawWidth = coreWidth + left + right; const drawHeight = coreHeight + top + bottom;
    const tile = createCanvas(drawWidth, drawHeight);
    tile.ctx.imageSmoothingEnabled = options.imageType !== "pixel-art";
    tile.ctx.imageSmoothingQuality = "high";
    if (options.deblock) tile.ctx.filter = "contrast(1.025) saturate(1.015)";
    tile.ctx.drawImage(baseline.canvas, drawX, drawY, drawWidth, drawHeight, 0, 0, drawWidth, drawHeight);
    tile.ctx.filter = "none";
    if (options.imageType !== "pixel-art") {
      const amount = Math.max(0, Math.min(.85, options.strength / 100 * (options.sharpen || options.deblur ? .68 : .3)));
      sharpenTile(tile.ctx, amount, options.preserveLines || options.imageType === "comic" || options.imageType === "line-art", options.denoise);
    }
    output.ctx.drawImage(tile.canvas, left, top, coreWidth, coreHeight, tileX, tileY, coreWidth, coreHeight);
    tile.canvas.width = 0; tile.canvas.height = 0;
    complete++;
    onProgress?.({ progress: .1 + complete / totalTiles * .75, stage: "타일 업스케일 및 디테일 보정", completedTiles: complete, totalTiles });
    await nextFrame();
  }
  assertNotAborted(signal);
  onProgress?.({ progress: .89, stage: "알파 채널 복원", completedTiles: complete, totalTiles });
  if (options.preserveAlpha || options.range !== "layer") {
    const enhanced = output.ctx.getImageData(0, 0, width, height);
    const base = baseline.ctx.getImageData(0, 0, width, height);
    let scope: Uint8ClampedArray | undefined;
    if (options.range === "mask" && options.maskData) {
      const mask = await alphaMaskCanvas(options.maskData, width, height);
      scope = mask.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, width, height).data;
    }
    for (let index = 0; index < enhanced.data.length; index += 4) {
      const factor = options.range === "mask" ? (scope?.[index + 3] ?? 0) / 255 : options.range === "opaque" ? base.data[index + 3] / 255 : 1;
      if (factor < 1) for (let channel = 0; channel < 3; channel++) enhanced.data[index + channel] = Math.round(base.data[index + channel] * (1 - factor) + enhanced.data[index + channel] * factor);
      if (options.preserveAlpha) enhanced.data[index + 3] = base.data[index + 3];
      if (enhanced.data[index + 3] === 0) enhanced.data[index] = enhanced.data[index + 1] = enhanced.data[index + 2] = 0;
    }
    output.ctx.putImageData(enhanced, 0, 0);
  }
  onProgress?.({ progress: 1, stage: "레이어 결과 생성", completedTiles: complete, totalTiles });
  sourceCanvas.canvas.width = sourceCanvas.canvas.height = baseline.canvas.width = baseline.canvas.height = 0;
  return { dataUrl: output.canvas.toDataURL("image/png"), width, height, tileCount: totalTiles };
};

/** Provider boundary: a WebGPU/ONNX or local-native model can replace this without changing editor UI. */
export class BrowserTiledUpscaleProvider implements UpscaleProvider {
  upscale(source: string, options: UpscaleOptions, onProgress?: (value: UpscaleProgress) => void, signal?: AbortSignal) {
    return upscaleImage(source, options, onProgress, signal);
  }
}

export class UpscaleService {
  constructor(private readonly provider: UpscaleProvider = new BrowserTiledUpscaleProvider()) {}
  upscale(source: string, options: UpscaleOptions, onProgress?: (value: UpscaleProgress) => void, signal?: AbortSignal) {
    return this.provider.upscale(source, options, onProgress, signal);
  }
}

export const scaleMaskData = async (mask: LayerMask, width: number, height: number): Promise<LayerMask> => ({
  ...mask,
  maskData: (await alphaMaskCanvas(mask.maskData, width, height)).toDataURL("image/png"),
  width,
  height,
});

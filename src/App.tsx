import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
  type WheelEvent as ReactWheelEvent,
} from "react";
import {
  ArchiveRestore,
  Circle,
  ChevronDown,
  ChevronRight,
  CircleDot,
  ClipboardPaste,
  Copy,
  Download,
  Eye,
  FilePlus2,
  GripVertical,
  Maximize2,
  MonitorPlay,
  FileImage,
  FolderOpen,
  Grid2X2,
  ImagePlus,
  Layers3,
  Lock,
  LockKeyhole,
  Minus,
  MousePointer2,
  PanelTop,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  Circle as KonvaCircle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Path as KonvaPath,
  Rect,
  Shape as KonvaShape,
  Stage,
  Star,
  Text as KonvaText,
} from "react-konva";
import type { KonvaEventObject } from "konva/lib/Node";
import type { Stage as KonvaStage } from "konva/lib/Stage";
import { buildBubbleLayers, migrateBubbleStyle } from "./vector-speech-bubble.js";
import { COMIC_EFFECT_CATEGORIES, comicEffectPresetName, createComicEffectMarks } from "./comic-effect-vectors";
import { applySfxPreset, createSfxStyle, drawSfx, getSfxPreset, normalizeSfxStyle, SFX_PRESETS, type SfxStyle } from "./sfx-style";
import { SfxFullControls } from "./sfx-full-controls";
import {
  combineSegmentationCandidates,
  composeMaskedImage,
  detectForegroundCandidates,
  loadRasterImage,
  scaleMaskData,
  UpscaleService,
  type LayerMask,
  type SegmentationCandidate,
  type UpscaleImageType,
  type UpscaleOptions,
  type UpscaleProgress,
  type UpscaleRange,
} from "./image-processing";

type ElementKind = "panel" | "balloon" | "text" | "sfx";
type BalloonStyle = "dialogue" | "rounded" | "cloud" | "thought" | "shout" | "explosion" | "whisper" | "narration" | "machine" | "custom";
type PanelShape = "rectangle" | "trapezoid" | "triangle" | "diamond" | "polygon" | "custom";
type Point = { x: number; y: number };
type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
type SmartGuide = { axis: "x" | "y"; value: number; label: string };
type PanelLayerBlendMode = "source-over" | "multiply" | "screen" | "overlay" | "soft-light";
type PanelLayerBase = { id: string; name: string; visible: boolean; locked: boolean; opacity: number; blendMode: PanelLayerBlendMode };
type PanelImageLayer = PanelLayerBase & {
  type: "image";
  /** Current rendered source. Original data stays in originalImageSrc and the project asset. */
  imageSrc: string;
  originalImageSrc?: string;
  imageAssetId?: string;
  originalWidth?: number;
  originalHeight?: number;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation: number;
  fitMode: "cover" | "contain" | "free";
  smoothing: "high" | "pixelated";
  layerMask?: LayerMask;
  upscaleMetadata?: { scale: number; imageType: UpscaleImageType; strength: number; appliedAt: number; sourceLayerId?: string };
};
type PanelEffectLayer = PanelLayerBase & { type: "effect"; effect: "tint" | "tone" | "vignette" | "vector"; color: string; strength: number; vectorPreset?: string; accentColor?: string; density?: number; thickness?: number; spread?: number; roughness?: number; rotation?: number; safeZone?: number };
type PanelLayer = PanelImageLayer | PanelEffectLayer;

type BaseElement = {
  id: string;
  type: ElementKind;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
};

type PanelElement = BaseElement & {
  type: "panel";
  shape: PanelShape;
  points?: Point[];
  /** Persisted vector path. It mirrors points for legacy panels. */
  shapePath?: Point[];
  /** A child stores x/y in its immediate parent's local coordinate system. */
  parentPanelId?: string;
  childPanelIds?: string[];
  localX?: number;
  localY?: number;
  clippingMode?: "contain" | "clip";
  childResizeMode?: "scale" | "position";
  fill: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
  imageSrc?: string;
  /** Stable reference to the original upload. imageSrc remains for legacy projects. */
  imageAssetId?: string;
  imageOffsetX?: number;
  imageOffsetY?: number;
  imageScale?: number;
  imageRotation?: number;
  imageFitMode?: "cover" | "contain" | "free";
  imageSmoothing?: "high" | "pixelated";
  imageBackground?: { enabled: boolean; color: string; opacity: number };
  background?: { enabled: boolean; color: string; opacity: number };
  effects?: PanelEffects;
  /** Ordered, clipped content stack inside this panel. Legacy image fields mirror the active image layer. */
  panelLayers?: PanelLayer[];
  activePanelLayerId?: string;
};

type PanelEffects = {
  blur: { enabled: boolean; type: "outer" | "inner" | "both" | "background"; radius: number; spread: number; opacity: number; color: string };
  shadow: { enabled: boolean; type: "outer" | "inner" | "both" | "hard" | "soft" | "comic"; color: string; opacity: number; blur: number; spread: number; offsetX: number; offsetY: number };
  neon: { enabled: boolean; color: string; coreColor: string; coreWidth: number; intensity: number; blur: number; spread: number; glowDirection: "inside" | "outside" | "both"; animation: "none" | "flicker" | "pulse"; animationSpeed: number };
};

type BalloonElement = BaseElement & {
  type: "balloon";
  text: string;
  style: BalloonStyle;
  fill: string;
  stroke: string;
  strokeWidth: number;
  color: string;
  fontSize: number;
  fontId?: string;
  fontFamily?: string;
  fontWeight?: string | number;
  fontStyle?: string;
  letterSpacing?: number;
  lineHeight?: number;
  textColor?: string;
  strokeColor?: string;
  textStrokeWidth?: number;
  tailX: number;
  tailY: number;
  tailBaseX?: number;
  tailBaseY?: number;
  tailWidth?: number;
  tailTipWidth?: number;
  tailCurve?: number;
  padding?: number;
  dash?: number[];
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  textAlign?: "left" | "center" | "right";
  cornerRadius?: number;
  customSrc?: string;
  /** External vector engine parameters. Legacy fields stay in sync for old projects. */
  vectorStyle?: Record<string, string | number | boolean>;
};

type TextElement = BaseElement & {
  type: "text" | "sfx";
  text: string;
  color: string;
  fontSize: number;
  fontStyle: string;
  stroke?: string;
  fontId?: string;
  fontFamily?: string;
  fontWeight?: string | number;
  letterSpacing?: number;
  lineHeight?: number;
  textAlign?: "left" | "center" | "right";
  textColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  textStrokeWidth?: number;
  /** Effect-only editable rendering settings. Text elements keep this undefined. */
  sfxStyle?: SfxStyle;
  /** Embedded TTF/OTF/WOFF source used when the SFX is rendered as vector outlines. */
  fontVectorData?: string;
};

type ComicElement = PanelElement | BalloonElement | TextElement;

type Asset = {
  id: string;
  name: string;
  /** Original upload: never replaced by a preview or a canvas capture. */
  originalSource: string;
  /** Optional lightweight editor preview. The exporter always uses originalSource. */
  previewSource?: string;
  naturalWidth: number;
  naturalHeight: number;
  src?: string;
};
type ProjectCanvasSettings = {
  aspectRatioWidth: number;
  aspectRatioHeight: number;
  canvasWidth: number;
  canvasHeight: number;
  unit: "px" | "mm";
  dpi: number;
  transparentBackground: boolean;
  backgroundColor: string;
};
type WebtoonExportSettings = {
  selectedPageIds: string[];
  widthMode: "first-page" | "largest-page" | "smallest-page" | "custom" | "original";
  customWidth?: number;
  pageGap: number;
  gapColor: string;
  scale: number;
  supersamplingScale?: 1 | 2 | 3 | 4;
  format: "png" | "jpeg" | "webp";
  quality: number;
  transparentBackground: boolean;
  autoSplit: boolean;
  maxSegmentHeight: number;
  preferPageBoundary: boolean;
};
type ExportBackgroundMode = "transparent" | "page-background" | "solid-color";
type SinglePageExportOptions = {
  targetWidth: number;
  targetHeight: number;
  supersamplingScale: 1 | 2 | 3 | 4;
  format: "png" | "jpeg" | "webp";
  quality: number;
  backgroundMode: ExportBackgroundMode;
  backgroundColor: string;
};
type FontMetadata = {
  fontId: string;
  fontFamily: string;
  displayName: string;
  supportedLanguages: string[];
  source: string;
  author: string;
  licenseName: string;
  licenseUrl: string;
  licenseText?: string;
  commercialUseAllowed: boolean;
  modificationAllowed: boolean;
  redistributionAllowed: boolean;
  isBundledFont: boolean;
  isUserFont: boolean;
  licenseVerified: boolean;
  favorite?: boolean;
  lastUsedAt?: number;
  fontData?: string;
};
type EditorViewMode = "edit-page" | "page-overview" | "webtoon-preview" | "export-preview" | "fullscreen-preview";
type Page = {
  id: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
  background: string;
  order?: number;
  backgroundColor?: string;
  elements: ComicElement[];
};
type Project = { id?: string; name: string; pages: Page[]; assets: Asset[]; canvasSettings?: ProjectCanvasSettings; exportSettings?: WebtoonExportSettings; fonts?: FontMetadata[] };
type Dialog = "new" | "export" | "webtoon-export" | "preview" | "fonts" | "remove-background" | "upscale" | null;
type AdaptivePanel = "library" | "layers" | "properties" | null;

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const upscaleService = new UpscaleService();

const DEFAULT_CANVAS_SETTINGS: ProjectCanvasSettings = {
  aspectRatioWidth: 5,
  aspectRatioHeight: 7,
  canvasWidth: 900,
  canvasHeight: 1260,
  unit: "px",
  dpi: 300,
  transparentBackground: false,
  backgroundColor: "#FFFFFF",
};

const DEFAULT_EXPORT_SETTINGS: WebtoonExportSettings = {
  selectedPageIds: [],
  widthMode: "first-page",
  pageGap: 0,
  gapColor: "#FFFFFF",
  scale: 1,
  supersamplingScale: 2,
  format: "png",
  quality: .96,
  transparentBackground: false,
  autoSplit: true,
  maxSegmentHeight: 16000,
  preferPageBoundary: true,
};

const COLDY_WEBTOON_FONT_ID = "ownglyph-coldywebtoonmaker";
const COLDY_WEBTOON_FONT_FAMILY = "Ownglyph Coldywebtoonmaker";

const DEFAULT_FONTS: FontMetadata[] = [
  { fontId: "noto-sans-kr", fontFamily: "Noto Sans KR", displayName: "Noto Sans KR", supportedLanguages: ["ko", "en"], source: "Google Fonts", author: "The Noto Project Authors", licenseName: "SIL Open Font License 1.1", licenseUrl: "https://openfontlicense.org/open-font-license-official-text/", licenseText: "SIL Open Font License 1.1", commercialUseAllowed: true, modificationAllowed: true, redistributionAllowed: true, isBundledFont: false, isUserFont: false, licenseVerified: true },
  { fontId: "ibm-plex-sans-kr", fontFamily: "IBM Plex Sans KR", displayName: "IBM Plex Sans KR", supportedLanguages: ["ko", "en"], source: "IBM / Google Fonts", author: "IBM", licenseName: "SIL Open Font License 1.1", licenseUrl: "https://openfontlicense.org/open-font-license-official-text/", licenseText: "SIL Open Font License 1.1", commercialUseAllowed: true, modificationAllowed: true, redistributionAllowed: true, isBundledFont: false, isUserFont: false, licenseVerified: true },
  { fontId: "do-hyeon", fontFamily: "Do Hyeon", displayName: "Do Hyeon", supportedLanguages: ["ko", "en"], source: "Google Fonts", author: "Woowa Brothers", licenseName: "SIL Open Font License 1.1", licenseUrl: "https://openfontlicense.org/open-font-license-official-text/", licenseText: "SIL Open Font License 1.1", commercialUseAllowed: true, modificationAllowed: true, redistributionAllowed: true, isBundledFont: false, isUserFont: false, licenseVerified: true },
  ...([
    ["black-han-sans", "Black Han Sans", "블랙한산스 · 임팩트"], ["jua", "Jua", "주아 · 둥근"], ["gugi", "Gugi", "구기 · 장식"], ["nanum-brush-script", "Nanum Brush Script", "나눔손글씨 붓"], ["dokdo", "Dokdo", "독도 · 거친 붓"], ["gaegu", "Gaegu", "개구 · 손글씨"], ["bagel-fat-one", "Bagel Fat One", "베이글 팻 원"], ["bungee", "Bungee", "Bungee"], ["bangers", "Bangers", "Bangers"], ["luckiest-guy", "Luckiest Guy", "Luckiest Guy"],
  ] as const).map(([fontId, fontFamily, displayName]): FontMetadata => ({ fontId, fontFamily, displayName, supportedLanguages: ["ko", "en"], source: "Google Fonts · SFX Editor", author: "Google Fonts contributors", licenseName: "SIL Open Font License 1.1", licenseUrl: "https://openfontlicense.org/open-font-license-official-text/", licenseText: "SIL Open Font License 1.1", commercialUseAllowed: true, modificationAllowed: true, redistributionAllowed: true, isBundledFont: false, isUserFont: false, licenseVerified: true })),
  { fontId: COLDY_WEBTOON_FONT_ID, fontFamily: COLDY_WEBTOON_FONT_FAMILY, displayName: "온글잎 콜디 웹툰 메이커", supportedLanguages: ["ko"], source: "현재 Windows 사용자 폰트", author: "미확인", licenseName: "미확인", licenseUrl: "", commercialUseAllowed: false, modificationAllowed: false, redistributionAllowed: false, isBundledFont: false, isUserFont: false, licenseVerified: false },
];

const defaultFontStack = "Noto Sans KR, Pretendard, Arial, sans-serif";
const sanitizeDimension = (value: number, fallback: number) => Number.isFinite(value) && value > 0 && value <= 32767 ? Math.round(value) : fallback;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
const ratioLabel = (width: number, height: number) => {
  const divisor = gcd(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  return `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;
};
const imageSource = (asset?: Asset, fallback?: string) => asset?.originalSource ?? asset?.src ?? fallback;
const pageBackground = (page: Page) => page.backgroundColor ?? page.background ?? "#FFFFFF";

type VectorBubbleStyle = Record<string, string | number | boolean>;

const vectorShapeForLegacyStyle: Record<Exclude<BalloonStyle, "custom">, string> = {
  dialogue: "ellipse",
  rounded: "roundedRect",
  cloud: "thought",
  thought: "thought",
  shout: "burst",
  explosion: "burst",
  whisper: "whisper",
  narration: "roundedRect",
  machine: "roundedRect",
};

const legacyStyleForVectorShape: Record<string, BalloonStyle> = {
  ellipse: "dialogue",
  roundedRect: "rounded",
  thought: "thought",
  whisper: "whisper",
  burst: "explosion",
  scream: "shout",
};

const normaliseAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const normaliseLayerMask = (mask?: Partial<LayerMask>): LayerMask | undefined => !mask?.maskData ? undefined : {
  enabled: mask.enabled ?? true,
  mode: mask.mode === "remove-subject" ? "remove-subject" : "keep-subject",
  source: mask.source ?? "auto",
  maskData: mask.maskData,
  width: Math.max(1, mask.width ?? 1),
  height: Math.max(1, mask.height ?? 1),
  feather: mask.feather ?? 0,
  expand: mask.expand ?? 0,
  smooth: mask.smooth ?? 0,
  contrast: mask.contrast ?? 0,
  decontaminateColor: mask.decontaminateColor ?? 0,
  inverted: mask.inverted ?? false,
};

/**
 * Adapts the editor's persisted element into the user-supplied SVG engine.
 * This is intentionally the only bridge used by both the Konva view and canvas export.
 */
const vectorBubbleStyleFor = (balloon: BalloonElement): VectorBubbleStyle => {
  const saved = balloon.vectorStyle ?? {};
  const center = { x: balloon.width / 2, y: balloon.height / 2 };
  const base = { x: balloon.tailBaseX ?? balloon.width * .62, y: balloon.tailBaseY ?? balloon.height * .92 };
  const tipAngle = Math.atan2(balloon.tailY - center.y, balloon.tailX - center.x);
  const baseAngle = Math.atan2(base.y - center.y, base.x - center.x);
  const inferredBaseCenter = normaliseAngle(baseAngle - tipAngle) * (balloon.width + balloon.height) / 4;
  const shapeType = String(saved.shapeType ?? vectorShapeForLegacyStyle[balloon.style === "custom" ? "dialogue" : balloon.style]);
  return migrateBubbleStyle({
    ...saved,
    shapeType,
    cx: center.x,
    cy: center.y,
    bubbleWidth: balloon.width,
    bubbleHeight: balloon.height,
    viewWidth: Math.max(balloon.width, Math.abs(balloon.tailX) + 48),
    viewHeight: Math.max(balloon.height, Math.abs(balloon.tailY) + 48),
    hasTail: saved.hasTail ?? balloon.style !== "narration",
    tailTipX: balloon.tailX,
    tailTipY: balloon.tailY,
    tailBaseCenter: balloon.tailBaseX !== undefined || balloon.tailBaseY !== undefined ? inferredBaseCenter : saved.tailBaseCenter,
    tailBaseWidth: balloon.tailWidth ?? Number(saved.tailBaseWidth ?? 36),
    tailCurvature: Math.max(.05, 1 + (balloon.tailCurve ?? 0) / 100),
    fillColor: balloon.fill,
    strokeColor: balloon.stroke,
    strokeWidth: balloon.strokeWidth,
    text: balloon.text,
    textColor: balloon.textColor ?? balloon.color,
    textSize: balloon.fontSize,
    shadowEnabled: balloon.shadowEnabled ?? saved.shadowEnabled ?? false,
    shadowColor: balloon.shadowColor ?? saved.shadowColor ?? "#171923",
    shadowBlur: balloon.shadowBlur ?? saved.shadowBlur ?? 8,
    shadowOffsetX: balloon.shadowOffsetX ?? saved.shadowOffsetX ?? 4,
    shadowOffsetY: balloon.shadowOffsetY ?? saved.shadowOffsetY ?? 5,
    bubbleRoundness: saved.bubbleRoundness ?? (balloon.style === "narration" ? .05 : balloon.style === "rounded" || balloon.style === "machine" ? .38 : .88),
  }) as VectorBubbleStyle;
};

/** Migrates pre-quality projects without changing their logical editor coordinates. */
const migrateProject = (value: Project): Project => {
  const pages = (value.pages ?? []).map((page, index) => ({
    ...page,
    width: sanitizeDimension(page.width, 900),
    height: sanitizeDimension(page.height, 1260),
    dpi: sanitizeDimension(page.dpi, 300),
    background: pageBackground(page),
    backgroundColor: pageBackground(page),
    order: page.order ?? index,
    elements: (page.elements ?? []).map((element) => {
      const fontFixed = (element.type === "balloon" || element.type === "text" || element.type === "sfx") && (element.fontId === COLDY_WEBTOON_FONT_ID || element.fontFamily === "Ownglyph Coldywebtoonmaker Regu")
        ? { ...element, fontId: COLDY_WEBTOON_FONT_ID, fontFamily: COLDY_WEBTOON_FONT_FAMILY }
        : element;
      if (fontFixed.type === "balloon") {
        const balloon = fontFixed as BalloonElement;
        return balloon.style === "custom" ? balloon : { ...balloon, vectorStyle: vectorBubbleStyleFor(balloon) };
      }
      if (fontFixed.type === "sfx") {
        const effect = fontFixed as TextElement;
        return { ...effect, sfxStyle: normalizeSfxStyle(effect.sfxStyle, effect.color) };
      }
      if (fontFixed.type !== "panel") return fontFixed;
      const points = fontFixed.points?.length && fontFixed.points.length >= 3 ? fontFixed.points : fontFixed.shapePath;
      const normalized: PanelElement = {
        ...fontFixed,
        points,
        shapePath: points,
        localX: fontFixed.localX ?? fontFixed.x,
        localY: fontFixed.localY ?? fontFixed.y,
        clippingMode: fontFixed.clippingMode ?? "contain",
        childResizeMode: fontFixed.childResizeMode ?? "scale",
      };
      const normalisedLayers = panelLayersFor(normalized).map((layer) => layer.type === "image" ? {
        ...layer,
        originalImageSrc: layer.originalImageSrc ?? layer.imageSrc,
        layerMask: normaliseLayerMask(layer.layerMask),
      } : layer);
      return withPanelLayers(normalized, normalisedLayers, normalized.activePanelLayerId);
    }),
  }));
  pages.forEach(normalizePanelHierarchy);
  const assets = (value.assets ?? []).map((asset) => ({
    ...asset,
    src: asset.src ?? asset.originalSource,
    originalSource: asset.originalSource ?? asset.src ?? "",
    previewSource: asset.previewSource ?? asset.src ?? asset.originalSource,
    naturalWidth: asset.naturalWidth ?? 0,
    naturalHeight: asset.naturalHeight ?? 0,
  }));
  const first = pages[0] ?? { width: 900, height: 1260, dpi: 300, background: "#FFFFFF" } as Page;
  const settings = value.canvasSettings ?? { ...DEFAULT_CANVAS_SETTINGS, canvasWidth: first.width, canvasHeight: first.height, dpi: first.dpi, backgroundColor: pageBackground(first), aspectRatioWidth: first.width, aspectRatioHeight: first.height };
  const fontMap = new Map<string, FontMetadata>();
  [...DEFAULT_FONTS, ...(value.fonts ?? [])].forEach((font) => fontMap.set(font.fontId, font.fontId === COLDY_WEBTOON_FONT_ID ? DEFAULT_FONTS.find((item) => item.fontId === COLDY_WEBTOON_FONT_ID)! : font));
  return {
    ...value,
    id: value.id ?? uid(),
    pages,
    assets,
    fonts: [...fontMap.values()],
    canvasSettings: { ...DEFAULT_CANVAS_SETTINGS, ...settings },
    exportSettings: { ...DEFAULT_EXPORT_SETTINGS, ...value.exportSettings, selectedPageIds: value.exportSettings?.selectedPageIds?.length ? value.exportSettings.selectedPageIds : pages.map((page) => page.id) },
  };
};

const defaultPanelEffects = (): PanelEffects => ({
  blur: { enabled: false, type: "outer", radius: 8, spread: 4, opacity: .38, color: "#6E66FF" },
  shadow: { enabled: false, type: "soft", color: "#11131E", opacity: .42, blur: 14, spread: 0, offsetX: 10, offsetY: 12 },
  neon: { enabled: false, color: "#7B70FF", coreColor: "#F8F7FF", coreWidth: 3, intensity: .9, blur: 18, spread: 7, glowDirection: "outside", animation: "none", animationSpeed: 1 },
});

const getPanelEffects = (panel: PanelElement): PanelEffects => ({
  ...defaultPanelEffects(),
  ...panel.effects,
  blur: { ...defaultPanelEffects().blur, ...panel.effects?.blur },
  shadow: { ...defaultPanelEffects().shadow, ...panel.effects?.shadow },
  neon: { ...defaultPanelEffects().neon, ...panel.effects?.neon },
});

const getPanelBackground = (panel: PanelElement) => ({ enabled: panel.background?.enabled ?? true, color: panel.background?.color ?? panel.fill, opacity: panel.background?.opacity ?? 1 });

const legacyPanelImageLayer = (panel: PanelElement): PanelImageLayer | undefined => !panel.imageSrc ? undefined : {
  id: `image-${panel.id}`,
  type: "image",
  name: "이미지 1",
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: "source-over",
  imageSrc: panel.imageSrc,
  originalImageSrc: panel.imageSrc,
  imageAssetId: panel.imageAssetId,
  offsetX: panel.imageOffsetX ?? 0,
  offsetY: panel.imageOffsetY ?? 0,
  scale: panel.imageScale ?? 1,
  rotation: panel.imageRotation ?? 0,
  fitMode: panel.imageFitMode ?? "cover",
  smoothing: panel.imageSmoothing ?? "high",
};

const panelLayersFor = (panel: PanelElement): PanelLayer[] => panel.panelLayers ?? (legacyPanelImageLayer(panel) ? [legacyPanelImageLayer(panel)!] : []);
const panelImageLayers = (panel: PanelElement) => panelLayersFor(panel).filter((layer): layer is PanelImageLayer => layer.type === "image");
const activePanelImageLayer = (panel: PanelElement) => { const images = panelImageLayers(panel); return images.find((layer) => layer.id === panel.activePanelLayerId) ?? images[images.length - 1]; };

/** Persists the stack and keeps the legacy image fields in sync for old project compatibility. */
const withPanelLayers = (panel: PanelElement, layers: PanelLayer[], activePanelLayerId = panel.activePanelLayerId): PanelElement => {
  const imageLayers = layers.filter((layer): layer is PanelImageLayer => layer.type === "image");
  const activeLayer = layers.find((layer) => layer.id === activePanelLayerId) ?? layers[layers.length - 1];
  const activeImage = activeLayer?.type === "image" ? activeLayer : imageLayers[imageLayers.length - 1];
  return {
    ...panel,
    panelLayers: layers,
    activePanelLayerId: activeLayer?.id,
    imageSrc: activeImage?.imageSrc,
    imageAssetId: activeImage?.imageAssetId,
    imageOffsetX: activeImage?.offsetX,
    imageOffsetY: activeImage?.offsetY,
    imageScale: activeImage?.scale,
    imageRotation: activeImage?.rotation,
    imageFitMode: activeImage?.fitMode,
    imageSmoothing: activeImage?.smoothing,
  };
};

const makePanelImageLayer = (source: string, assetId?: string, name = "이미지 레이어"): PanelImageLayer => ({ id: uid(), type: "image", name, visible: true, locked: false, opacity: 1, blendMode: "source-over", imageSrc: source, originalImageSrc: source, imageAssetId: assetId, offsetX: 0, offsetY: 0, scale: 1, rotation: 0, fitMode: "cover", smoothing: "high" });
const makePanelEffectLayer = (effect: PanelEffectLayer["effect"] = "tint", vectorPreset = "focus-classic"): PanelEffectLayer => ({ id: uid(), type: "effect", name: effect === "vector" ? comicEffectPresetName(vectorPreset) : effect === "tone" ? "스크린톤 효과" : effect === "vignette" ? "비네트 효과" : "색상 오버레이", visible: true, locked: false, opacity: effect === "vector" ? .82 : .45, blendMode: effect === "tint" ? "soft-light" : "source-over", effect, color: effect === "tone" ? "#1E2230" : effect === "vector" ? "#151515" : "#6E66FF", accentColor: effect === "vector" ? "#E60012" : undefined, vectorPreset: effect === "vector" ? vectorPreset : undefined, density: effect === "vector" ? 55 : undefined, thickness: effect === "vector" ? 48 : undefined, spread: effect === "vector" ? 55 : undefined, roughness: effect === "vector" ? 44 : undefined, rotation: effect === "vector" ? 0 : undefined, safeZone: effect === "vector" ? 34 : undefined, strength: effect === "tone" ? .36 : .5 });

const flattenPoints = (points: Point[]) => points.flatMap((point) => [point.x, point.y]);

const getPanelPoints = (panel: PanelElement): Point[] =>
  panel.shapePath?.length && panel.shapePath.length >= 3
    ? panel.shapePath
    : panel.points?.length && panel.points.length >= 3
    ? panel.points
    : [
        { x: 0, y: 0 },
        { x: panel.width, y: 0 },
        { x: panel.width, y: panel.height },
        { x: 0, y: panel.height },
      ];

const getPanelBounds = (points: Point[]) => {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - x);
  const height = Math.max(1, Math.max(...ys) - y);
  return { x, y, width, height, right: x + width, bottom: y + height };
};

const getPanelPageBounds = (panel: PanelElement) => {
  const bounds = getPanelBounds(getPanelPoints(panel));
  return { x: panel.x + bounds.x, y: panel.y + bounds.y, width: bounds.width, height: bounds.height, right: panel.x + bounds.right, bottom: panel.y + bounds.bottom, centerX: panel.x + bounds.x + bounds.width / 2, centerY: panel.y + bounds.y + bounds.height / 2 };
};

const getPanelLocalPosition = (panel: PanelElement) => ({
  x: panel.parentPanelId ? panel.localX ?? panel.x : panel.x,
  y: panel.parentPanelId ? panel.localY ?? panel.y : panel.y,
});

const withPanelLocalPosition = (panel: PanelElement, x: number, y: number): PanelElement => ({ ...panel, x, y, localX: x, localY: y });
const withPanelPath = (panel: PanelElement, points: Point[]): PanelElement => ({ ...panel, points, shapePath: points });
const getPanelElements = (page: Page) => page.elements.filter((element): element is PanelElement => element.type === "panel");

/** Removes retired panel-dependency data while preserving every panel's world position. */
function normalizePanelHierarchy(page: Page) {
  const panels = getPanelElements(page);
  const worldTransforms = new Map(panels.map((panel) => [panel.id, getPanelWorldTransform(page, panel.id)]));
  panels.forEach((panel) => {
    const world = worldTransforms.get(panel.id);
    panel.x = world?.x ?? panel.x;
    panel.y = world?.y ?? panel.y;
    panel.localX = panel.x;
    panel.localY = panel.y;
    panel.rotation = world?.rotation ?? panel.rotation;
    panel.parentPanelId = undefined;
    panel.childPanelIds = [];
    panel.clippingMode = undefined;
    panel.childResizeMode = undefined;
    const points = panel.points?.length && panel.points.length >= 3 ? panel.points : panel.shapePath?.length && panel.shapePath.length >= 3 ? panel.shapePath : panelPointsForShape(panel.shape === "custom" ? "rectangle" : panel.shape, panel.width, panel.height);
    panel.points = points;
    panel.shapePath = points;
  });
}

const rotatePoint = (point: Point, degrees: number): Point => {
  const radians = degrees * Math.PI / 180;
  const cos = Math.cos(radians); const sin = Math.sin(radians);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
};

type PanelWorldTransform = { x: number; y: number; rotation: number };
const getPanelWorldTransform = (page: Page, panelId: string, seen = new Set<string>()): PanelWorldTransform | null => {
  if (seen.has(panelId)) return null;
  const panel = getPanelElements(page).find((item) => item.id === panelId);
  if (!panel) return null;
  const local = getPanelLocalPosition(panel);
  if (!panel.parentPanelId) return { x: local.x, y: local.y, rotation: panel.rotation };
  seen.add(panelId);
  const parent = getPanelWorldTransform(page, panel.parentPanelId, seen);
  if (!parent) return { x: local.x, y: local.y, rotation: panel.rotation };
  const translated = rotatePoint(local, parent.rotation);
  return { x: parent.x + translated.x, y: parent.y + translated.y, rotation: parent.rotation + panel.rotation };
};

const panelPointsForShape = (shape: Exclude<PanelShape, "custom">, width: number, height: number): Point[] => {
  if (shape === "trapezoid") return [{ x: width * .14, y: 0 }, { x: width * .86, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  if (shape === "triangle") return [{ x: width * .5, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  if (shape === "diamond") return [{ x: width * .5, y: 0 }, { x: width, y: height * .5 }, { x: width * .5, y: height }, { x: 0, y: height * .5 }];
  if (shape === "polygon") return [{ x: width * .18, y: 0 }, { x: width * .82, y: 0 }, { x: width, y: height * .24 }, { x: width * .82, y: height }, { x: width * .18, y: height }, { x: 0, y: height * .76 }, { x: 0, y: height * .24 }];
  return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
};

const getClosestEdgeIndex = (points: Point[], target: Point) => {
  let bestIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  points.forEach((start, index) => {
    const end = points[(index + 1) % points.length];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSq = dx * dx + dy * dy || 1;
    const ratio = Math.max(0, Math.min(1, ((target.x - start.x) * dx + (target.y - start.y) * dy) / lengthSq));
    const closestX = start.x + ratio * dx;
    const closestY = start.y + ratio * dy;
    const distance = (target.x - closestX) ** 2 + (target.y - closestY) ** 2;
    if (distance < bestDistance) { bestDistance = distance; bestIndex = index; }
  });
  return bestIndex;
};

const resizePanelWithHandle = (panel: PanelElement, handle: ResizeHandle, position: Point): PanelElement => {
  const points = getPanelPoints(panel);
  const bounds = getPanelBounds(points);
  let left = bounds.x;
  let right = bounds.right;
  let top = bounds.y;
  let bottom = bounds.bottom;
  const minSize = 54;
  if (handle.includes("w")) left = Math.min(position.x, right - minSize);
  if (handle.includes("e")) right = Math.max(position.x, left + minSize);
  if (handle.includes("n")) top = Math.min(position.y, bottom - minSize);
  if (handle.includes("s")) bottom = Math.max(position.y, top + minSize);
  const width = right - left;
  const height = bottom - top;
  const scaleX = width / bounds.width;
  const scaleY = height / bounds.height;
  const nextPoints = points.map((point) => ({ x: left + (point.x - bounds.x) * scaleX, y: top + (point.y - bounds.y) * scaleY }));
  return { ...withPanelPath(panel, nextPoints), width, height };
};

const bubbleContour = (style: BalloonStyle, width: number, height: number, cornerRadius = 18): Point[] => {
  const cx = width / 2;
  const cy = height / 2;
  if (style === "shout" || style === "explosion") {
    const points: Point[] = [];
    const count = style === "explosion" ? 18 : 14;
    for (let index = 0; index < count * 2; index++) {
      const angle = -Math.PI / 2 + (Math.PI * 2 * index) / (count * 2);
      const radius = index % 2 === 0 ? (style === "explosion" ? 1 : .94) : (style === "explosion" ? .57 : .67);
      points.push({ x: cx + Math.cos(angle) * (width / 2) * radius, y: cy + Math.sin(angle) * (height / 2) * radius });
    }
    return points;
  }
  if (style === "rounded" || style === "narration" || style === "machine") {
    const radius = style === "machine" ? 4 : Math.min(cornerRadius, width / 3, height / 3);
    const points: Point[] = [];
    const corners = [{ x: width - radius, y: radius, start: -Math.PI / 2 }, { x: width - radius, y: height - radius, start: 0 }, { x: radius, y: height - radius, start: Math.PI / 2 }, { x: radius, y: radius, start: Math.PI }];
    corners.forEach((corner) => {
      for (let step = 0; step < 5; step++) {
        const angle = corner.start + (Math.PI / 2) * (step / 4);
        points.push({ x: corner.x + Math.cos(angle) * radius, y: corner.y + Math.sin(angle) * radius });
      }
    });
    return points;
  }
  const points: Point[] = [];
  const count = style === "cloud" || style === "thought" ? 28 : 30;
  for (let index = 0; index < count; index++) {
    const angle = -Math.PI / 2 + (Math.PI * 2 * index) / count;
    const wobble = style === "cloud" || style === "thought" ? 1 + .1 * Math.sin(angle * 7) + .045 * Math.sin(angle * 13) : 1;
    points.push({ x: cx + Math.cos(angle) * width * .5 * wobble, y: cy + Math.sin(angle) * height * .5 * wobble });
  }
  return points;
};

const makeBubblePath = (balloon: BalloonElement) => {
  const contour = bubbleContour(balloon.style, balloon.width, balloon.height, balloon.cornerRadius ?? 18);
  const requestedBase = { x: balloon.tailBaseX ?? balloon.width * .62, y: balloon.tailBaseY ?? balloon.height * .92 };
  const tailTip = { x: balloon.tailX, y: balloon.tailY };
  let anchorIndex = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  contour.forEach((point, index) => {
    const distance = (point.x - requestedBase.x) ** 2 + (point.y - requestedBase.y) ** 2;
    if (distance < bestDistance) { bestDistance = distance; anchorIndex = index; }
  });
  const anchor = contour[anchorIndex];
  const previous = contour[(anchorIndex - 1 + contour.length) % contour.length];
  const next = contour[(anchorIndex + 1) % contour.length];
  const tangentLength = Math.hypot(next.x - previous.x, next.y - previous.y) || 1;
  const tangent = { x: (next.x - previous.x) / tangentLength, y: (next.y - previous.y) / tangentLength };
  const baseWidth = balloon.tailWidth ?? 34;
  const rootA = { x: anchor.x - tangent.x * baseWidth / 2, y: anchor.y - tangent.y * baseWidth / 2 };
  const rootB = { x: anchor.x + tangent.x * baseWidth / 2, y: anchor.y + tangent.y * baseWidth / 2 };
  const vector = { x: tailTip.x - anchor.x, y: tailTip.y - anchor.y };
  const vectorLength = Math.hypot(vector.x, vector.y) || 1;
  const normal = { x: -vector.y / vectorLength, y: vector.x / vectorLength };
  const curve = balloon.tailCurve ?? 0;
  const tipWidth = balloon.tailTipWidth ?? 1;
  const firstControl = { x: rootB.x + vector.x * .32 + normal.x * curve, y: rootB.y + vector.y * .32 + normal.y * curve };
  const secondControl = { x: tailTip.x - vector.x * .2 + normal.x * tipWidth, y: tailTip.y - vector.y * .2 + normal.y * tipWidth };
  const thirdControl = { x: tailTip.x - vector.x * .2 - normal.x * tipWidth, y: tailTip.y - vector.y * .2 - normal.y * tipWidth };
  const fourthControl = { x: rootA.x + vector.x * .32 - normal.x * curve, y: rootA.y + vector.y * .32 - normal.y * curve };
  const around = Array.from({ length: contour.length }, (_, index) => contour[(anchorIndex + 1 + index) % contour.length]);
  const body = around.map((point) => `L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(" ");
  return `M ${rootA.x.toFixed(2)} ${rootA.y.toFixed(2)} ${body} L ${rootB.x.toFixed(2)} ${rootB.y.toFixed(2)} C ${firstControl.x.toFixed(2)} ${firstControl.y.toFixed(2)} ${secondControl.x.toFixed(2)} ${secondControl.y.toFixed(2)} ${tailTip.x.toFixed(2)} ${tailTip.y.toFixed(2)} C ${thirdControl.x.toFixed(2)} ${thirdControl.y.toFixed(2)} ${fourthControl.x.toFixed(2)} ${fourthControl.y.toFixed(2)} ${rootA.x.toFixed(2)} ${rootA.y.toFixed(2)} Z`;
};

/*
 * Export renderer. It deliberately does not read the Konva stage: all output is
 * rebuilt from logical element data and original image sources at target size.
 */
const renderImageCache = new Map<string, Promise<HTMLImageElement>>();
const getRenderImage = (source?: string) => {
  if (!source) return Promise.resolve(undefined);
  if (!renderImageCache.has(source)) {
    renderImageCache.set(source, new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => {
        if (typeof image.decode !== "function") { resolve(image); return; }
        image.decode().catch(() => undefined).then(() => resolve(image));
      };
      image.onerror = reject;
      image.src = source;
    }));
  }
  return renderImageCache.get(source)!.then((image) => image);
};

/** Mask composition is cached separately from the original asset so the asset remains untouched. */
const processedLayerImageCache = new Map<string, Promise<HTMLImageElement>>();
const maskCacheKey = (source: string, mask?: LayerMask) => mask?.enabled ? `${source}|${mask.maskData}|${mask.mode}|${mask.inverted}|${mask.feather}|${mask.expand}|${mask.smooth}|${mask.contrast}` : source;
const getLayerRenderImage = (layer: PanelImageLayer) => {
  const key = maskCacheKey(layer.imageSrc, layer.layerMask);
  if (!processedLayerImageCache.has(key)) {
    processedLayerImageCache.set(key, composeMaskedImage(layer.imageSrc, layer.layerMask).then(async (result) => {
      const image = await getRenderImage(result);
      if (!image) throw new Error("마스크 처리 이미지를 만들 수 없습니다.");
      return image;
    }));
  }
  return processedLayerImageCache.get(key)!;
};

const configureHighQualityContext = (ctx: CanvasRenderingContext2D) => {
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
};

const polygonPath = (ctx: CanvasRenderingContext2D, points: Point[]) => {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  points.slice(1).forEach((point) => ctx.lineTo(point.x, point.y));
  ctx.closePath();
};

const traceBalloon = (ctx: CanvasRenderingContext2D, balloon: BalloonElement) => {
  const contour = bubbleContour(balloon.style, balloon.width, balloon.height, balloon.cornerRadius ?? 18);
  const requestedBase = { x: balloon.tailBaseX ?? balloon.width * .62, y: balloon.tailBaseY ?? balloon.height * .92 };
  const tailTip = { x: balloon.tailX, y: balloon.tailY };
  let anchorIndex = 0;
  contour.forEach((point, index) => {
    if ((point.x - requestedBase.x) ** 2 + (point.y - requestedBase.y) ** 2 < (contour[anchorIndex].x - requestedBase.x) ** 2 + (contour[anchorIndex].y - requestedBase.y) ** 2) anchorIndex = index;
  });
  const anchor = contour[anchorIndex];
  const previous = contour[(anchorIndex - 1 + contour.length) % contour.length];
  const next = contour[(anchorIndex + 1) % contour.length];
  const tangentLength = Math.hypot(next.x - previous.x, next.y - previous.y) || 1;
  const tangent = { x: (next.x - previous.x) / tangentLength, y: (next.y - previous.y) / tangentLength };
  const baseWidth = balloon.tailWidth ?? 34;
  const rootA = { x: anchor.x - tangent.x * baseWidth / 2, y: anchor.y - tangent.y * baseWidth / 2 };
  const rootB = { x: anchor.x + tangent.x * baseWidth / 2, y: anchor.y + tangent.y * baseWidth / 2 };
  const vector = { x: tailTip.x - anchor.x, y: tailTip.y - anchor.y };
  const vectorLength = Math.hypot(vector.x, vector.y) || 1;
  const normal = { x: -vector.y / vectorLength, y: vector.x / vectorLength };
  const curve = balloon.tailCurve ?? 0;
  const tipWidth = balloon.tailTipWidth ?? 1;
  ctx.beginPath();
  ctx.moveTo(rootA.x, rootA.y);
  for (let index = 1; index <= contour.length; index++) {
    const point = contour[(anchorIndex + index) % contour.length];
    ctx.lineTo(point.x, point.y);
  }
  ctx.lineTo(rootB.x, rootB.y);
  ctx.bezierCurveTo(rootB.x + vector.x * .32 + normal.x * curve, rootB.y + vector.y * .32 + normal.y * curve, tailTip.x - vector.x * .2 + normal.x * tipWidth, tailTip.y - vector.y * .2 + normal.y * tipWidth, tailTip.x, tailTip.y);
  ctx.bezierCurveTo(tailTip.x - vector.x * .2 - normal.x * tipWidth, tailTip.y - vector.y * .2 - normal.y * tipWidth, rootA.x + vector.x * .32 - normal.x * curve, rootA.y + vector.y * .32 - normal.y * curve, rootA.x, rootA.y);
  ctx.closePath();
};

const drawCanvasText = (ctx: CanvasRenderingContext2D, element: TextElement | BalloonElement, x: number, y: number, width: number, height: number, balloon = false) => {
  const fontFamily = element.fontFamily || (balloon ? defaultFontStack : element.type === "sfx" ? "Impact, Arial Black, sans-serif" : defaultFontStack);
  const fontStyle = "fontStyle" in element ? element.fontStyle ?? "normal" : "normal";
  const fontWeight = element.fontWeight ?? (element.type === "sfx" ? "bold" : "normal");
  const fontSize = element.fontSize;
  const lineHeight = element.lineHeight ?? (balloon ? 1.25 : 1.05);
  const align = (element.textAlign ?? (balloon ? "center" : "left")) as CanvasTextAlign;
  const fill = element.textColor ?? element.color;
  ctx.save();
  ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = align;
  ctx.fillStyle = fill;
  ctx.lineJoin = "round";
  const stroke = element.strokeColor ?? ("stroke" in element ? element.stroke : undefined);
  const strokeWidth = element.textStrokeWidth ?? element.strokeWidth ?? (element.type === "sfx" ? 2.5 : 0);
  if (stroke && strokeWidth) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; }
  if (!balloon && element.type === "sfx") { ctx.shadowColor = "#1D2030"; ctx.shadowBlur = 2; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2; }
  const rawLines = element.text.split("\n");
  const lines: string[] = [];
  rawLines.forEach((raw) => {
    if (ctx.measureText(raw).width <= width) { lines.push(raw); return; }
    let line = "";
    for (const char of raw) {
      if (ctx.measureText(line + char).width > width && line) { lines.push(line); line = char; }
      else line += char;
    }
    if (line) lines.push(line);
  });
  const linePx = fontSize * lineHeight;
  const startY = y + (height - lines.length * linePx) / 2 + linePx / 2;
  const textX = align === "left" ? x : align === "right" ? x + width : x + width / 2;
  const letterSpacing = element.letterSpacing ?? 0;
  lines.forEach((line, index) => {
    const textY = startY + index * linePx;
    if (!letterSpacing) {
      if (stroke && strokeWidth) ctx.strokeText(line, textX, textY, width);
      ctx.fillText(line, textX, textY, width);
      return;
    }
    const lineWidth = [...line].reduce((total, char) => total + ctx.measureText(char).width, 0) + Math.max(0, line.length - 1) * letterSpacing;
    let cursor = align === "left" ? x : align === "right" ? x + width - lineWidth : x + (width - lineWidth) / 2;
    ctx.textAlign = "left";
    [...line].forEach((char) => { if (stroke && strokeWidth) ctx.strokeText(char, cursor, textY); ctx.fillText(char, cursor, textY); cursor += ctx.measureText(char).width + letterSpacing; });
    ctx.textAlign = align;
  });
  ctx.restore();
};

const drawPanelToCanvas = async (ctx: CanvasRenderingContext2D, panel: PanelElement, assets: Asset[]) => {
  if (!panel.visible) return;
  const points = getPanelPoints(panel);
  const bounds = getPanelBounds(points);
  const effects = getPanelEffects(panel);
  const background = getPanelBackground(panel);
  ctx.save();
  const position = getPanelLocalPosition(panel);
  ctx.translate(position.x, position.y);
  ctx.rotate(panel.rotation * Math.PI / 180);
  ctx.globalAlpha = panel.opacity;
  const paintStroke = (color: string, width: number, fill?: string) => {
    polygonPath(ctx, points);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.stroke();
  };
  if (effects.shadow.enabled) {
    ctx.save();
    ctx.shadowColor = effects.shadow.color;
    ctx.shadowBlur = effects.shadow.type === "hard" || effects.shadow.type === "comic" ? 0 : effects.shadow.blur;
    ctx.shadowOffsetX = effects.shadow.offsetX;
    ctx.shadowOffsetY = effects.shadow.offsetY;
    ctx.globalAlpha *= effects.shadow.opacity;
    if (effects.shadow.type === "comic") { ctx.translate(effects.shadow.offsetX, effects.shadow.offsetY); paintStroke(effects.shadow.color, panel.strokeWidth + effects.shadow.spread * 2, effects.shadow.color); }
    else paintStroke(effects.shadow.color, panel.strokeWidth + effects.shadow.spread * 2, effects.shadow.type === "inner" || !background.enabled ? undefined : background.color);
    ctx.restore();
  }
  if (effects.blur.enabled && effects.blur.type !== "inner") {
    ctx.save(); ctx.shadowColor = effects.blur.color; ctx.shadowBlur = effects.blur.radius; ctx.globalAlpha *= effects.blur.opacity; paintStroke(effects.blur.color, panel.strokeWidth + effects.blur.spread * 2); ctx.restore();
  }
  if (effects.neon.enabled) {
    ctx.save(); ctx.shadowColor = effects.neon.color; ctx.shadowBlur = effects.neon.blur * 1.35; ctx.globalAlpha *= effects.neon.intensity * .38; paintStroke(effects.neon.color, panel.strokeWidth + effects.neon.spread * 2); ctx.restore();
  }
  if (background.enabled) { ctx.save(); ctx.globalAlpha *= background.opacity; polygonPath(ctx, points); ctx.fillStyle = background.color; ctx.fill(); ctx.restore(); }
  if (panel.imageBackground?.enabled) { ctx.save(); ctx.globalAlpha *= panel.imageBackground.opacity; polygonPath(ctx, points); ctx.fillStyle = panel.imageBackground.color; ctx.fill(); ctx.restore(); }
  // Layer list is front-to-back: the first item is painted last so it remains visually on top.
  for (const layer of [...panelLayersFor(panel)].reverse()) {
    if (!layer.visible) continue;
    ctx.save();
    polygonPath(ctx, points); ctx.clip();
    ctx.globalAlpha *= layer.opacity;
    ctx.globalCompositeOperation = layer.blendMode;
    if (layer.type === "image") {
      const image = await getLayerRenderImage(layer).catch(() => undefined);
      if (image) {
        ctx.translate(layer.offsetX, layer.offsetY);
        ctx.rotate(layer.rotation * Math.PI / 180);
        const baseFit = layer.fitMode === "contain" ? Math.min(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight) : Math.max(bounds.width / image.naturalWidth, bounds.height / image.naturalHeight);
        const fit = baseFit * layer.scale;
        const imageWidth = image.naturalWidth * fit;
        const imageHeight = image.naturalHeight * fit;
        ctx.imageSmoothingEnabled = layer.smoothing !== "pixelated";
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, bounds.x + (bounds.width - imageWidth) / 2, bounds.y + (bounds.height - imageHeight) / 2, imageWidth, imageHeight);
      }
    } else if (layer.effect === "vector") {
      const marks = createComicEffectMarks({ preset: layer.vectorPreset ?? "focus-classic", color: layer.color, accentColor: layer.accentColor, density: layer.density, thickness: layer.thickness, spread: layer.spread, roughness: layer.roughness, rotation: layer.rotation, safeZone: layer.safeZone }, bounds);
      marks.forEach((mark) => {
        ctx.save();
        ctx.globalAlpha *= layer.strength * mark.opacity;
        ctx.fillStyle = mark.color;
        ctx.strokeStyle = mark.color;
        if (mark.kind === "dot") { ctx.beginPath(); ctx.arc(mark.x, mark.y, mark.radius, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.beginPath(); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = mark.width; ctx.moveTo(mark.points[0].x, mark.points[0].y); mark.points.slice(1).forEach((point) => ctx.lineTo(point.x, point.y)); ctx.stroke(); }
        ctx.restore();
      });
    } else if (layer.effect === "tint") {
      ctx.globalAlpha *= layer.strength;
      ctx.fillStyle = layer.color;
      ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
    } else if (layer.effect === "tone") {
      ctx.globalAlpha *= layer.strength;
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = 1;
      for (let y = bounds.y - bounds.width; y < bounds.bottom + bounds.width; y += 8) { ctx.beginPath(); ctx.moveTo(bounds.x, y); ctx.lineTo(bounds.right, y + bounds.width); ctx.stroke(); }
    } else {
      ctx.globalAlpha *= layer.strength;
      const gradient = ctx.createRadialGradient(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, Math.min(bounds.width, bounds.height) * .16, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, Math.max(bounds.width, bounds.height) * .72);
      gradient.addColorStop(0, "rgba(0,0,0,0)");
      gradient.addColorStop(1, layer.color);
      ctx.fillStyle = gradient;
      ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
    }
    ctx.restore();
  }
  if (effects.blur.enabled && (effects.blur.type === "inner" || effects.blur.type === "both")) {
    ctx.save(); ctx.shadowColor = effects.blur.color; ctx.shadowBlur = effects.blur.radius * .7; ctx.globalAlpha *= effects.blur.opacity * .55; paintStroke(effects.blur.color, panel.strokeWidth + effects.blur.spread * 2); ctx.restore();
  }
  paintStroke(panel.stroke, panel.strokeWidth);
  if (effects.neon.enabled) { ctx.save(); ctx.shadowColor = effects.neon.color; ctx.shadowBlur = effects.neon.blur * .2; ctx.globalAlpha *= effects.neon.intensity; paintStroke(effects.neon.coreColor, effects.neon.coreWidth); ctx.restore(); }
  ctx.restore();
};

const dashNumbers = (dash?: string | null) => dash ? dash.split(/\s+/).map(Number).filter(Number.isFinite) : [];

/** Paints the archive's layer descriptors directly on canvas for DPI-independent export. */
const drawVectorBubbleToCanvas = (ctx: CanvasRenderingContext2D, balloon: BalloonElement) => {
  const layers = buildBubbleLayers(vectorBubbleStyleFor(balloon));
  const pathFor = (d: string) => new Path2D(d);
  const paintEffect = (effect: any) => {
    const [offsetX = 0, offsetY = 0] = String(effect.translate ?? "0 0").split(/\s+/).map(Number);
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.globalAlpha *= Number(layers.opacities.effect) * Number(effect.opacity ?? 1);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const path = pathFor(effect.d);
    if (effect.kind === "shadow") {
      ctx.fillStyle = effect.fill;
      ctx.shadowColor = effect.fill;
      ctx.shadowBlur = Number(layers.filters.shadow);
      ctx.fill(path);
    } else {
      ctx.strokeStyle = effect.stroke;
      ctx.lineWidth = effect.strokeWidth;
      ctx.shadowColor = effect.stroke;
      ctx.shadowBlur = Number(effect.kind === "blur" ? layers.filters.blur : effect.kind === "neonWide" ? layers.filters.neonWide : layers.filters.neonSoft);
      ctx.stroke(path);
    }
    ctx.restore();
  };
  layers.effects.forEach(paintEffect);
  ctx.save();
  ctx.globalAlpha *= Number(layers.opacities.fill) * Number(layers.fill.fillOpacity ?? 1);
  ctx.fillStyle = layers.fill.fill;
  ctx.fill(pathFor(layers.fill.d));
  ctx.restore();
  layers.borders.forEach((border: any) => {
    ctx.save();
    ctx.globalAlpha *= Number(layers.opacities.stroke) * Number(border.opacity ?? 1);
    ctx.strokeStyle = border.stroke;
    ctx.lineWidth = border.strokeWidth;
    ctx.lineCap = border.cap ?? "round";
    ctx.lineJoin = border.join ?? "round";
    ctx.setLineDash(dashNumbers(border.dash));
    ctx.stroke(pathFor(border.d));
    ctx.restore();
  });
  const text = { ...balloon, fontSize: Number(layers.resolved.textSize), color: String(layers.resolved.textColor), textColor: String(layers.resolved.textColor) };
  ctx.save();
  ctx.globalAlpha *= Number(layers.opacities.text);
  drawCanvasText(ctx, text, layers.textRect.x, layers.textRect.y, layers.textRect.w, layers.textRect.h, true);
  ctx.restore();
};

const drawBalloonToCanvas = async (ctx: CanvasRenderingContext2D, balloon: BalloonElement) => {
  if (!balloon.visible) return;
  ctx.save(); ctx.translate(balloon.x, balloon.y); ctx.rotate(balloon.rotation * Math.PI / 180); ctx.globalAlpha = balloon.opacity;
  if (balloon.style === "custom" && balloon.customSrc) {
    const image = await getRenderImage(balloon.customSrc).catch(() => undefined);
    if (image) ctx.drawImage(image, 0, 0, balloon.width, balloon.height);
    const padding = balloon.padding ?? 18;
    drawCanvasText(ctx, balloon, padding, padding * .7, balloon.width - padding * 2, balloon.height - padding * 1.4, true);
  } else drawVectorBubbleToCanvas(ctx, balloon);
  ctx.restore();
};

const drawTextToCanvas = (ctx: CanvasRenderingContext2D, element: TextElement) => {
  if (!element.visible) return;
  ctx.save(); ctx.translate(element.x, element.y); ctx.rotate(element.rotation * Math.PI / 180); ctx.globalAlpha = element.opacity;
  if (element.type === "sfx") drawSfx(ctx, element);
  else drawCanvasText(ctx, element, 0, 0, element.width, Math.max(element.height, element.fontSize));
  ctx.restore();
};

const renderPageToContext = async (ctx: CanvasRenderingContext2D, page: Page, assets: Asset[], scale: number | { x: number; y: number }, originX = 0, originY = 0, transparent = false) => {
  configureHighQualityContext(ctx);
  const scaleX = typeof scale === "number" ? scale : scale.x;
  const scaleY = typeof scale === "number" ? scale : scale.y;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.translate(originX, originY);
  ctx.scale(scaleX, scaleY);
  if (!transparent) { ctx.fillStyle = pageBackground(page); ctx.fillRect(0, 0, page.width, page.height); }
  for (const panel of getPanelElements(page)) await drawPanelToCanvas(ctx, panel, assets);
  for (const element of page.elements) {
    if (element.type === "balloon") await drawBalloonToCanvas(ctx, element);
    else if (element.type === "text" || element.type === "sfx") drawTextToCanvas(ctx, element);
  }
  ctx.restore();
};

const MAX_EXPORT_DIMENSION = 32767;
const MAX_EXPORT_PIXELS = 96_000_000;

const createHighQualityCanvas = (width: number, height: number) => {
  const safeWidth = Math.round(width); const safeHeight = Math.round(height);
  if (safeWidth < 1 || safeHeight < 1 || safeWidth > MAX_EXPORT_DIMENSION || safeHeight > MAX_EXPORT_DIMENSION || safeWidth * safeHeight > MAX_EXPORT_PIXELS) {
    throw new Error(`요청한 고해상도 렌더링 ${safeWidth} × ${safeHeight}px은(는) 안전 한도를 초과합니다.`);
  }
  const canvas = document.createElement("canvas"); canvas.width = safeWidth; canvas.height = safeHeight;
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) throw new Error("Canvas 2D context is unavailable");
  configureHighQualityContext(ctx); ctx.clearRect(0, 0, safeWidth, safeHeight);
  return { canvas, ctx };
};

const downsampleCanvas = (source: HTMLCanvasElement, targetWidth: number, targetHeight: number) => {
  let current = source;
  const targetW = Math.max(1, Math.round(targetWidth)); const targetH = Math.max(1, Math.round(targetHeight));
  while (current.width > targetW * 2 || current.height > targetH * 2) {
    const width = Math.max(targetW, Math.floor(current.width / 2)); const height = Math.max(targetH, Math.floor(current.height / 2));
    const next = document.createElement("canvas"); next.width = width; next.height = height;
    const nextCtx = next.getContext("2d", { alpha: true }); if (!nextCtx) throw new Error("Canvas 2D context is unavailable");
    configureHighQualityContext(nextCtx); nextCtx.clearRect(0, 0, width, height); nextCtx.globalCompositeOperation = "source-over"; nextCtx.drawImage(current, 0, 0, width, height);
    if (current !== source) { current.width = 0; current.height = 0; }
    current = next;
  }
  if (current.width === targetW && current.height === targetH) return current;
  const output = document.createElement("canvas"); output.width = targetW; output.height = targetH;
  const outputCtx = output.getContext("2d", { alpha: true }); if (!outputCtx) throw new Error("Canvas 2D context is unavailable");
  configureHighQualityContext(outputCtx); outputCtx.clearRect(0, 0, targetW, targetH); outputCtx.globalCompositeOperation = "source-over"; outputCtx.drawImage(current, 0, 0, targetW, targetH);
  if (current !== source) { current.width = 0; current.height = 0; }
  source.width = 0; source.height = 0;
  return output;
};

const createSupersampledPageExport = async (page: Page, assets: Asset[], options: SinglePageExportOptions) => {
  await (document.fonts?.ready ?? Promise.resolve());
  const targetWidth = sanitizeDimension(options.targetWidth, page.width);
  const targetHeight = sanitizeDimension(options.targetHeight, Math.round(page.height * targetWidth / page.width));
  const highWidth = targetWidth * options.supersamplingScale;
  const highHeight = targetHeight * options.supersamplingScale;
  const { canvas, ctx } = createHighQualityCanvas(highWidth, highHeight);
  const transparent = options.backgroundMode === "transparent";
  if (options.backgroundMode === "solid-color") { ctx.fillStyle = options.backgroundColor; ctx.fillRect(0, 0, highWidth, highHeight); }
  await renderPageToContext(ctx, page, assets, { x: highWidth / page.width, y: highHeight / page.height }, 0, 0, transparent || options.backgroundMode === "solid-color");
  return downsampleCanvas(canvas, targetWidth, targetHeight);
};

const canvasToBlob = (canvas: HTMLCanvasElement, format: "png" | "jpeg" | "webp", quality = .96) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("이미지를 인코딩할 수 없습니다")), `image/${format === "jpeg" ? "jpeg" : format}`, format === "png" ? undefined : Math.max(.95, Math.min(1, quality))));
const downloadBlob = (blob: Blob, name: string) => { const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = name; link.click(); window.setTimeout(() => URL.revokeObjectURL(link.href), 1000); };

type WebtoonPagePlan = { page: Page; width: number; height: number; scale: number; y: number };
const buildWebtoonPlan = (pages: Page[], settings: WebtoonExportSettings) => {
  const selected = settings.selectedPageIds.map((id) => pages.find((page) => page.id === id)).filter((page): page is Page => Boolean(page));
  const source = selected.length ? selected : pages;
  const baseWidths = source.map((page) => page.width);
  const width = settings.widthMode === "largest-page" ? Math.max(...baseWidths) : settings.widthMode === "smallest-page" ? Math.min(...baseWidths) : settings.widthMode === "custom" ? sanitizeDimension(settings.customWidth ?? source[0]?.width ?? 900, source[0]?.width ?? 900) : settings.widthMode === "original" ? Math.max(...baseWidths) : source[0]?.width ?? 900;
  let y = 0;
  const plans = source.map((page) => {
    const renderedWidth = settings.widthMode === "original" ? page.width : width * settings.scale;
    const scale = renderedWidth / page.width;
    const item = { page, width: renderedWidth, height: page.height * scale, scale, y };
    y += item.height + settings.pageGap;
    return item;
  });
  return { pages: plans, width: settings.widthMode === "original" ? width : width * settings.scale, height: Math.max(0, y - (plans.length > 1 ? settings.pageGap : 0)) };
};

const getResolutionWarnings = (pages: Page[], assets: Asset[], settings: WebtoonExportSettings) => {
  const plan = buildWebtoonPlan(pages, settings);
  const warnings: string[] = [];
  plan.pages.forEach(({ page, scale }) => page.elements.forEach((element) => {
    if (element.type !== "panel") return;
    const bounds = getPanelBounds(getPanelPoints(element));
    panelImageLayers(element).forEach((layer) => {
      const asset = assets.find((item) => item.id === layer.imageAssetId);
      const sourceWidth = asset?.naturalWidth ?? 0;
      const sourceHeight = asset?.naturalHeight ?? 0;
      if (!sourceWidth || !sourceHeight || sourceWidth < bounds.width * scale || sourceHeight < bounds.height * scale) warnings.push(`${page.name} · ${element.name} · ${layer.name}: 이 이미지는 최종 출력 시 확대되어 화질이 저하될 수 있습니다.`);
    });
  }));
  return warnings;
};

const getFontWarnings = (pages: Page[], fonts: FontMetadata[]) => {
  const known = new Map(fonts.map((font) => [font.fontId, font]));
  const warnings = new Set<string>();
  pages.forEach((page) => page.elements.forEach((element) => {
    if (element.type !== "balloon" && element.type !== "text" && element.type !== "sfx") return;
    const font = element.fontId ? known.get(element.fontId) : undefined;
    const label = `${page.name} · ${element.name}`;
    if (element.fontId && !font) warnings.add(`${label}: 사용 중인 폰트를 찾을 수 있어 대체 폰트가 적용될 수 있습니다.`);
    else if (font && !font.licenseVerified) warnings.add(`${label}: ${font.displayName}의 라이선스 확인이 필요합니다.`);
    else if (font && !font.commercialUseAllowed) warnings.add(`${label}: ${font.displayName}은 상업적 이용 가능으로 확인되지 않았습니다.`);
  }));
  return [...warnings];
};

const crc32 = (bytes: Uint8Array) => {
  let crc = -1;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0); }
  return (crc ^ -1) >>> 0;
};
const u16 = (value: number) => [value & 255, (value >>> 8) & 255];
const u32 = (value: number) => [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, (value >>> 24) & 255];
/** Small store-only ZIP writer so split webtoon downloads do not need a runtime dependency. */
const zipBlobs = async (entries: { name: string; blob: Blob }[]) => {
  const encoder = new TextEncoder();
  const files = await Promise.all(entries.map(async (entry) => ({ name: encoder.encode(entry.name), bytes: new Uint8Array(await entry.blob.arrayBuffer()) })));
  const chunks: number[] = []; const central: number[] = []; let offset = 0;
  files.forEach(({ name, bytes }) => {
    const checksum = crc32(bytes);
    chunks.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(checksum), ...u32(bytes.length), ...u32(bytes.length), ...u16(name.length), ...u16(0), ...name, ...bytes);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(checksum), ...u32(bytes.length), ...u32(bytes.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name);
    offset += 30 + name.length + bytes.length;
  });
  const result = new Uint8Array([...chunks, ...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(chunks.length), ...u16(0)]);
  return new Blob([result], { type: "application/zip" });
};

function artSvg(background: string, accent: string, mood: "sunset" | "city" | "room") {
  const scene =
    mood === "sunset"
      ? `<circle cx="690" cy="145" r="88" fill="#FFE98A" opacity=".92"/><path d="M0 390 C160 290 270 375 404 302 C530 233 690 335 900 230V560H0Z" fill="#345B70"/><path d="M0 440 C190 335 320 460 510 354 C650 276 770 365 900 312V560H0Z" fill="#192F48"/><path d="M120 390l75-125 73 125m100 0l55-95 60 95m120 0l88-160 89 160" fill="none" stroke="#F7C9A9" stroke-width="12" opacity=".7"/>`
      : mood === "city"
        ? `<circle cx="180" cy="132" r="75" fill="#F2F7FF" opacity=".9"/><path d="M0 510V310h68v-145h88v345h64V245h94v265h64V115h120v395h66V230h115v280h81V178h90v332Z" fill="#243F71"/><path d="M80 205h28v28H80zm45 0h28v28h-28zm270-40h30v30h-30zm52 0h30v30h-30zm223 120h30v30h-30zm52 0h30v30h-30z" fill="#B6E7FF"/><path d="M0 445 C210 390 375 475 550 424 C690 383 800 403 900 364" fill="none" stroke="#F5C769" stroke-width="12"/>`
        : `<path d="M0 0h900v560H0z" fill="#F4E8D7"/><path d="M0 80h900M0 160h900M0 240h900M0 320h900" stroke="#D1BFA9" stroke-width="4" opacity=".65"/><path d="M595 0v560M710 0v560" stroke="#C9B49C" stroke-width="10"/><rect x="74" y="104" width="240" height="190" rx="10" fill="#B9D7DD"/><path d="M74 250l70-55 47 30 52-69 71 94v44H74z" fill="#658D89"/><circle cx="250" cy="152" r="27" fill="#FFF2AF"/><ellipse cx="465" cy="410" rx="110" ry="90" fill="#F0B793"/><path d="M360 430c15-174 205-215 235 0" fill="${accent}"/><circle cx="427" cy="390" r="15" fill="#2E2231"/><circle cx="502" cy="390" r="15" fill="#2E2231"/><path d="M445 442q22 20 45 0" fill="none" stroke="#2E2231" stroke-width="8" stroke-linecap="round"/>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 560"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${background}"/><stop offset="1" stop-color="${accent}"/></linearGradient></defs><rect width="900" height="560" fill="url(#g)"/>${scene}</svg>`)}`;
}

const sampleAssets: Asset[] = [
  { id: "art-sunset", name: "노을이 지는 언덕", originalSource: artSvg("#F88F9D", "#F7C262", "sunset"), naturalWidth: 900, naturalHeight: 560 },
  { id: "art-city", name: "밤의 도시", originalSource: artSvg("#655DDC", "#9EDBFF", "city"), naturalWidth: 900, naturalHeight: 560 },
  { id: "art-room", name: "창가의 오후", originalSource: artSvg("#F5DDBA", "#E79080", "room"), naturalWidth: 900, naturalHeight: 560 },
];

const newPanel = (index: number, x = 90, y = 120): PanelElement => ({
  id: uid(),
  type: "panel",
  shape: "rectangle",
  name: `컷 ${index}`,
  x,
  y,
  width: 330,
  height: 225,
  rotation: 0,
  opacity: 1,
  visible: true,
  locked: false,
  fill: "#E9EDF5",
  stroke: "#1E2230",
  strokeWidth: 6,
  cornerRadius: 3,
  imageFitMode: "cover",
  imageScale: 1,
  imageRotation: 0,
  background: { enabled: true, color: "#E9EDF5", opacity: 1 },
  effects: defaultPanelEffects(),
});

const createSampleProject = (): Project => {
  const leftPanel: PanelElement = {
    ...newPanel(1, 70, 86),
    width: 360,
    height: 298,
    name: "컷 1 · 하늘",
    imageSrc: sampleAssets[0].originalSource,
    imageAssetId: sampleAssets[0].id,
  };
  const rightPanel: PanelElement = {
    ...newPanel(2, 450, 86),
    width: 380,
    height: 298,
    name: "컷 2 · 도시",
    imageSrc: sampleAssets[1].originalSource,
    imageAssetId: sampleAssets[1].id,
  };
  const bottomPanel: PanelElement = {
    ...newPanel(3, 70, 410),
    width: 760,
    height: 580,
    name: "컷 3 · 창가",
    imageSrc: sampleAssets[2].originalSource,
    imageAssetId: sampleAssets[2].id,
  };
  const balloon: BalloonElement = {
    id: uid(),
    type: "balloon",
    name: "말풍선 · 대화",
    x: 110,
    y: 465,
    width: 274,
    height: 138,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    text: "오늘은 왠지\n좋은 일이 생길 것 같아.",
    style: "dialogue",
    fill: "#FFFDF7",
    stroke: "#1E2230",
    strokeWidth: 4,
    color: "#191B22",
    fontSize: 25,
    tailX: 300,
    tailY: 190,
  };
  const sfx: TextElement = {
    id: uid(),
    type: "sfx",
    name: "효과음 · 두근",
    x: 620,
    y: 797,
    width: 180,
    height: 76,
    rotation: -10,
    opacity: 1,
    visible: true,
    locked: false,
    text: "두근",
    color: "#EF557B",
    stroke: "#FFF6EF",
    fontSize: 66,
    fontStyle: "bold",
    fontId: "do-hyeon",
    fontFamily: "Do Hyeon",
    sfxStyle: createSfxStyle("cute", "#EF557B"),
  };
  const caption: TextElement = {
    id: uid(),
    type: "text",
    name: "텍스트 · 시간",
    x: 490,
    y: 448,
    width: 255,
    height: 46,
    rotation: 0,
    opacity: 0.95,
    visible: true,
    locked: false,
    text: "오후 4시, 창가",
    color: "#FFFFFF",
    fontSize: 23,
    fontStyle: "bold",
  };

  return {
    id: uid(),
    name: "여름의 오후",
    assets: sampleAssets,
    fonts: DEFAULT_FONTS,
    canvasSettings: { ...DEFAULT_CANVAS_SETTINGS, canvasWidth: 900, canvasHeight: 1080, aspectRatioWidth: 5, aspectRatioHeight: 6 },
    exportSettings: { ...DEFAULT_EXPORT_SETTINGS },
    pages: [
      {
        id: uid(),
        name: "페이지 1",
        width: 900,
        height: 1080,
        dpi: 300,
        background: "#FFFFFF",
        elements: [leftPanel, rightPanel, bottomPanel, caption, balloon, sfx],
      },
    ],
  };
};

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const getActivePage = (project: Project, pageId: string) =>
  project.pages.find((page) => page.id === pageId) ?? project.pages[0];

function useRasterImage(src?: string) {
  const [image, setImage] = useState<HTMLImageElement>();
  useEffect(() => {
    if (!src) {
      setImage(undefined);
      return;
    }
    const next = new window.Image();
    next.onload = () => setImage(next);
    next.src = src;
    return () => {
      next.onload = null;
    };
  }, [src]);
  return image;
}

function useLayerRasterImage(layer: PanelImageLayer) {
  const [image, setImage] = useState<HTMLImageElement>();
  const key = maskCacheKey(layer.imageSrc, layer.layerMask);
  useEffect(() => {
    let active = true;
    getLayerRenderImage(layer).then((next) => { if (active) setImage(next); }).catch(() => { if (active) setImage(undefined); });
    return () => { active = false; };
  }, [key, layer]);
  return image;
}

function MaskBrushEditor({
  source,
  maskData,
  autoMaskData,
  onChange,
}: {
  source: string;
  maskData: string;
  autoMaskData?: string;
  onChange: (maskData: string, source: LayerMask["source"]) => void;
}) {
  const previewRef = useRef<HTMLCanvasElement>(null);
  const maskRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>();
  const drawRect = useRef({ x: 0, y: 0, width: 1, height: 1 });
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const [tool, setTool] = useState<"add" | "remove">("add");
  const [brushSize, setBrushSize] = useState(28);
  const [hardness, setHardness] = useState(84);
  const [view, setView] = useState<"overlay" | "mask" | "edge">("overlay");
  const redraw = useCallback(() => {
    const preview = previewRef.current; const mask = maskRef.current; const image = imageRef.current;
    if (!preview || !mask || !image) return;
    const ctx = preview.getContext("2d"); if (!ctx) return;
    const width = preview.width; const height = preview.height;
    ctx.clearRect(0, 0, width, height);
    for (let y = 0; y < height; y += 18) for (let x = 0; x < width; x += 18) { ctx.fillStyle = (x / 18 + y / 18) % 2 ? "#252733" : "#1b1d25"; ctx.fillRect(x, y, 18, 18); }
    const fit = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * fit; const drawHeight = image.naturalHeight * fit;
    const x = (width - drawWidth) / 2; const y = (height - drawHeight) / 2;
    drawRect.current = { x, y, width: drawWidth, height: drawHeight };
    if (view !== "mask") ctx.drawImage(image, x, y, drawWidth, drawHeight);
    if (view === "mask") { ctx.drawImage(mask, x, y, drawWidth, drawHeight); return; }
    const overlay = document.createElement("canvas"); overlay.width = Math.max(1, Math.round(drawWidth)); overlay.height = Math.max(1, Math.round(drawHeight));
    const overlayCtx = overlay.getContext("2d");
    if (!overlayCtx) return;
    overlayCtx.drawImage(mask, 0, 0, overlay.width, overlay.height);
    overlayCtx.globalCompositeOperation = "source-atop";
    overlayCtx.fillStyle = view === "edge" ? "rgba(255,215,80,.95)" : "rgba(97,104,255,.5)";
    overlayCtx.fillRect(0, 0, overlay.width, overlay.height);
    ctx.drawImage(overlay, x, y);
  }, [view]);
  useEffect(() => {
    let active = true;
    Promise.all([loadRasterImage(source), loadRasterImage(maskData)]).then(([image, mask]) => {
      if (!active) return;
      imageRef.current = image;
      const backing = maskRef.current;
      if (!backing) return;
      backing.width = image.naturalWidth; backing.height = image.naturalHeight;
      backing.getContext("2d")?.drawImage(mask, 0, 0, backing.width, backing.height);
      redraw();
    }).catch(() => undefined);
    return () => { active = false; };
  }, [maskData, redraw, source]);
  const pointFor = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect(); const draw = drawRect.current;
    const x = (event.clientX - rect.left) * (event.currentTarget.width / rect.width);
    const y = (event.clientY - rect.top) * (event.currentTarget.height / rect.height);
    const mask = maskRef.current!;
    return { x: Math.max(0, Math.min(mask.width, (x - draw.x) / draw.width * mask.width)), y: Math.max(0, Math.min(mask.height, (y - draw.y) / draw.height * mask.height)) };
  };
  const paint = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const mask = maskRef.current; if (!mask) return;
    const ctx = mask.getContext("2d"); if (!ctx) return;
    const scale = mask.width / Math.max(1, drawRect.current.width);
    ctx.save(); ctx.globalCompositeOperation = tool === "add" ? "source-over" : "destination-out";
    ctx.strokeStyle = "#ffffff"; ctx.fillStyle = "#ffffff"; ctx.globalAlpha = Math.max(.08, hardness / 100);
    ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.lineWidth = brushSize * scale;
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke(); ctx.restore();
    redraw();
  };
  const endStroke = () => {
    const mask = maskRef.current; if (mask && lastPoint.current) onChange(mask.toDataURL("image/png"), "auto-and-manual");
    lastPoint.current = null;
  };
  const replaceMask = (value?: string, full = false) => {
    const mask = maskRef.current; if (!mask) return;
    const ctx = mask.getContext("2d"); if (!ctx) return;
    ctx.clearRect(0, 0, mask.width, mask.height);
    if (full) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, mask.width, mask.height); }
    else if (value) loadRasterImage(value).then((image) => { ctx.drawImage(image, 0, 0, mask.width, mask.height); redraw(); onChange(mask.toDataURL("image/png"), "auto-and-manual"); });
    redraw(); if (full || !value) onChange(mask.toDataURL("image/png"), "auto-and-manual");
  };
  return <div className="mask-brush-editor">
    <div className="mask-editor-toolbar"><button className={tool === "add" ? "active" : ""} onClick={() => setTool("add")}>영역 추가</button><button className={tool === "remove" ? "active" : ""} onClick={() => setTool("remove")}>영역 제거</button><button className={view === "overlay" ? "active" : ""} onClick={() => setView("overlay")}>오버레이</button><button className={view === "mask" ? "active" : ""} onClick={() => setView("mask")}>흑백 마스크</button><button className={view === "edge" ? "active" : ""} onClick={() => setView("edge")}>경계</button></div>
    <canvas ref={previewRef} className="mask-editor-canvas" width={820} height={480} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); const point = pointFor(event); lastPoint.current = point; paint(point, point); }} onPointerMove={(event) => { if (lastPoint.current) { const point = pointFor(event); paint(lastPoint.current, point); lastPoint.current = point; } }} onPointerUp={endStroke} onPointerCancel={endStroke} />
    <div className="mask-editor-controls"><label>브러시 크기 <input type="range" min="2" max="180" value={brushSize} onChange={(event) => setBrushSize(Number(event.target.value))} /><span>{brushSize}px</span></label><label>경도 <input type="range" min="5" max="100" value={hardness} onChange={(event) => setHardness(Number(event.target.value))} /><span>{hardness}%</span></label><button onClick={() => replaceMask(undefined, true)}>전체 선택</button><button onClick={() => replaceMask()}>전체 해제</button><button onClick={() => replaceMask(autoMaskData)}>자동 결과로 되돌리기</button></div>
  </div>;
}

function RemoveBackgroundDialog({ layer, onClose, onApply }: { layer: PanelImageLayer; onClose: () => void; onApply: (mask: LayerMask) => void }) {
  const [candidates, setCandidates] = useState<SegmentationCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [draft, setDraft] = useState<LayerMask | undefined>(layer.layerMask);
  const [isDetecting, setIsDetecting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string>();
  const controller = useRef<AbortController>();
  const detect = async () => {
    controller.current?.abort(); const nextController = new AbortController(); controller.current = nextController;
    setIsDetecting(true); setError(undefined); setProgress(0);
    try {
      const detected = await detectForegroundCandidates(layer.imageSrc, setProgress, nextController.signal);
      const first = detected[0]; const maskData = await combineSegmentationCandidates(first ? [first] : []);
      setCandidates(detected); setSelectedIds(first ? [first.id] : []);
      setDraft({ enabled: true, mode: "keep-subject", source: "auto", maskData, width: first.width, height: first.height, feather: 0, expand: 0, smooth: 0, contrast: 0, decontaminateColor: 0, inverted: false });
    } catch (reason) { if ((reason as Error).name !== "AbortError") setError((reason as Error).message || "자동 누끼에 실패했습니다."); }
    finally { setIsDetecting(false); }
  };
  const chooseCandidate = async (id: string, multi: boolean) => {
    const next = multi ? (selectedIds.includes(id) ? selectedIds.filter((item) => item !== id) : [...selectedIds, id]) : [id];
    if (!next.length) return;
    const chosen = candidates.filter((item) => next.includes(item.id)); const maskData = await combineSegmentationCandidates(chosen);
    setSelectedIds(next); setDraft((current) => current ? { ...current, maskData, source: "auto" } : current);
  };
  const setMaskData = (maskData: string, source: LayerMask["source"]) => setDraft((current) => current ? { ...current, maskData, source } : current);
  const actualDraft = draft;
  return <div className="modal-backdrop"><div className="dialog processing-dialog mask-dialog"><div className="dialog-heading"><div><span className="eyebrow">LAYER MASK</span><h2>누끼 / 배경 제거</h2><p>{layer.name} · 현재 선택된 이미지 레이어만 처리합니다.</p></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>
    <div className="processing-actions"><button className="primary-button" disabled={isDetecting} onClick={detect}><Sparkles size={16} /> {isDetecting ? `피사체 분석 ${Math.round(progress * 100)}%` : "자동 누끼"}</button>{draft && <><button className={draft.mode === "keep-subject" ? "active-choice" : "subtle-button"} onClick={() => setDraft({ ...draft, mode: "keep-subject" })}>피사체만 남기기</button><button className={draft.mode === "remove-subject" ? "active-choice" : "subtle-button"} onClick={() => setDraft({ ...draft, mode: "remove-subject" })}>피사체 지우기</button><button className="subtle-button" onClick={() => setDraft({ ...draft, inverted: !draft.inverted })}>마스크 반전</button></>}</div>
    {error && <div className="processing-error">{error}<button onClick={detect}>재시도</button></div>}
    {candidates.length > 0 && <div className="subject-candidates"><strong>감지된 피사체 · 클릭, Shift+클릭으로 복수 선택</strong><div>{candidates.map((candidate) => <button key={candidate.id} className={selectedIds.includes(candidate.id) ? "selected" : ""} onClick={(event) => chooseCandidate(candidate.id, event.shiftKey)}><img src={candidate.maskData} alt="" /><span>{candidate.label}</span><small>{Math.round(candidate.coverage * 100)}%</small></button>)}</div></div>}
    {actualDraft ? <><MaskBrushEditor source={layer.imageSrc} maskData={actualDraft.maskData} autoMaskData={candidates.length ? candidates[0].maskData : layer.layerMask?.maskData} onChange={setMaskData} /><div className="mask-adjustments"><label>페더 <input type="range" min="0" max="40" value={actualDraft.feather} onChange={(event) => setDraft({ ...actualDraft, feather: Number(event.target.value) })} /><span>{actualDraft.feather}px</span></label><label>가장자리 확장/축소 <input type="range" min="-20" max="20" value={actualDraft.expand} onChange={(event) => setDraft({ ...actualDraft, expand: Number(event.target.value) })} /><span>{actualDraft.expand}px</span></label><label>매끄럽게 <input type="range" min="0" max="40" value={actualDraft.smooth} onChange={(event) => setDraft({ ...actualDraft, smooth: Number(event.target.value) })} /><span>{actualDraft.smooth}</span></label><label>경계 대비 <input type="range" min="-80" max="140" value={actualDraft.contrast} onChange={(event) => setDraft({ ...actualDraft, contrast: Number(event.target.value) })} /><span>{actualDraft.contrast}</span></label></div></> : <div className="processing-empty">자동 누끼를 실행하면 원본을 보존한 알파 마스크 미리보기를 보여줍니다.</div>}
    <div className="dialog-actions"><button className="subtle-button" onClick={onClose}>취소</button><button className="primary-button" disabled={!actualDraft || isDetecting} onClick={() => actualDraft && onApply(actualDraft)}>적용</button></div>
  </div></div>;
}

function UpscaleDialog({ layer, onClose, onApply }: { layer: PanelImageLayer; onClose: () => void; onApply: (result: { dataUrl: string; width: number; height: number }, options: UpscaleOptions, asNewLayer: boolean) => void }) {
  const [dimensions, setDimensions] = useState({ width: layer.originalWidth ?? 0, height: layer.originalHeight ?? 0 });
  const [options, setOptions] = useState<UpscaleOptions>({ scale: 2, strength: 50, imageType: "comic", denoise: true, deblock: true, deblur: true, sharpen: true, preserveLines: true, reduceColorBleed: true, antiAlias: false, preserveColor: true, preserveAlpha: true, range: layer.layerMask?.enabled ? "mask" : "layer", maskData: layer.layerMask?.maskData });
  const [result, setResult] = useState<{ dataUrl: string; width: number; height: number }>();
  const [progress, setProgress] = useState<UpscaleProgress>();
  const [error, setError] = useState<string>();
  const controller = useRef<AbortController>();
  useEffect(() => { loadRasterImage(layer.imageSrc).then((image) => setDimensions({ width: image.naturalWidth, height: image.naturalHeight })).catch(() => undefined); }, [layer.imageSrc]);
  const process = async () => {
    controller.current?.abort(); const nextController = new AbortController(); controller.current = nextController;
    setError(undefined); setProgress({ progress: 0, stage: "이미지 데이터 준비", completedTiles: 0, totalTiles: 0 });
    try { const next = await upscaleService.upscale(layer.imageSrc, options, setProgress, nextController.signal); setResult(next); }
    catch (reason) { if ((reason as Error).name !== "AbortError") setError((reason as Error).message || "화질 향상에 실패했습니다."); }
  };
  const setOption = <K extends keyof UpscaleOptions>(key: K, value: UpscaleOptions[K]) => { setResult(undefined); setOptions((current) => ({ ...current, [key]: value })); };
  const estimatedMb = Math.round((dimensions.width * options.scale) * (dimensions.height * options.scale) * 4 / 1024 / 1024);
  return <div className="modal-backdrop"><div className="dialog processing-dialog upscale-dialog"><div className="dialog-heading"><div><span className="eyebrow">PIXEL ENHANCEMENT</span><h2>AI 화질 향상</h2><p>{layer.name} · 원본 {dimensions.width || "…"} × {dimensions.height || "…"} → 결과 {Math.round(dimensions.width * options.scale)} × {Math.round(dimensions.height * options.scale)}px · 약 {estimatedMb}MB</p></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>
    <div className="upscale-grid"><label>확대 배율<select value={options.scale} onChange={(event) => setOption("scale", Number(event.target.value))}><option value={1}>1배 화질 개선</option><option value={2}>2배</option><option value={3}>3배</option><option value={4}>4배</option></select></label><label>이미지 유형<select value={options.imageType} onChange={(event) => setOption("imageType", event.target.value as UpscaleImageType)}><option value="auto">자동 감지</option><option value="illustration">일러스트</option><option value="comic">애니메이션·만화</option><option value="photo">실사</option><option value="line-art">선화</option><option value="mono-comic">흑백 만화</option><option value="pixel-art">픽셀 아트</option></select></label><label className="range-row">개선 강도 <input type="range" min="0" max="100" value={options.strength} onChange={(event) => setOption("strength", Number(event.target.value))} /><span>{options.strength}</span></label><label>처리 범위<select value={options.range} onChange={(event) => setOption("range", event.target.value as UpscaleRange)}><option value="layer">레이어 전체</option><option value="mask" disabled={!layer.layerMask?.enabled}>마스크 내부만</option><option value="opaque">투명하지 않은 픽셀만</option></select></label></div>
    <div className="upscale-checks">{([ ["denoise", "노이즈 제거"], ["deblock", "JPEG 압축 자국 제거"], ["deblur", "흐림 복원"], ["sharpen", "선명도 향상"], ["preserveLines", "선화 보존"], ["reduceColorBleed", "색 번짐 감소"], ["antiAlias", "계단 현상 완화"], ["preserveColor", "색상 유지"], ["preserveAlpha", "투명 배경 유지"] ] as const).map(([key, label]) => <label key={key}><input type="checkbox" checked={Boolean(options[key])} onChange={(event) => setOption(key, event.target.checked)} /> {label}</label>)}</div>
    <div className="upscale-preview"><div><span>원본</span><img src={layer.imageSrc} alt="원본" /></div><div><span>결과 미리보기</span>{result ? <img src={result.dataUrl} alt="화질 향상 결과" /> : <div className="upscale-preview-placeholder">설정을 고른 뒤 미리보기를 생성하세요.</div>}</div></div>
    {progress && progress.progress < 1 && <div className="processing-progress"><div><span style={{ width: `${Math.round(progress.progress * 100)}%` }} /></div><span>{progress.stage} · {progress.completedTiles}/{progress.totalTiles} 타일</span><button onClick={() => controller.current?.abort()}>취소</button></div>}{error && <div className="processing-error">{error}</div>}
    <div className="dialog-actions"><button className="subtle-button" onClick={onClose}>취소</button><button className="subtle-button" disabled={Boolean(progress && progress.progress < 1)} onClick={process}>미리보기 생성</button><button className="primary-button" disabled={!result} onClick={() => result && onApply(result, options, true)}>새 레이어로 생성</button><button className="primary-button" disabled={!result} onClick={() => result && onApply(result, options, false)}>현재 레이어에 적용</button></div>
  </div></div>;
}

function ToolButton({
  icon,
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button className={`tool-button ${active ? "active" : ""}`} onClick={onClick} disabled={disabled} title={label}>
      {icon}
      <span>{label}</span>
    </button>
  );
}

function Field({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <span className="input-wrap">
        <input type="number" value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} />
        {suffix && <small>{suffix}</small>}
      </span>
    </label>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="color-field">
      <span>{label}</span>
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function PanelImageArtwork({ panel, layer, editing, onImageMove, onImageScale, onImageStart, onImageEnd }: {
  panel: PanelElement;
  layer: PanelImageLayer;
  editing: boolean;
  onImageMove: (id: string, x: number, y: number) => void;
  onImageScale: (id: string, scale: number) => void;
  onImageStart: () => void;
  onImageEnd: () => void;
}) {
  const image = useLayerRasterImage(layer);
  if (!image || !layer.visible) return null;
  const points = getPanelPoints(panel);
  const bounds = getPanelBounds(points);
  const fitMode = layer.fitMode;
  const baseFit = fitMode === "contain" ? Math.min(bounds.width / image.width, bounds.height / image.height) : Math.max(bounds.width / image.width, bounds.height / image.height);
  const fit = baseFit * layer.scale;
  const width = image.width * fit;
  const height = image.height * fit;
  const offsetX = layer.offsetX;
  const offsetY = layer.offsetY;
  return (
    <Group
      listening={editing}
      opacity={layer.opacity}
      globalCompositeOperation={layer.blendMode}
    >
      <Group
        x={offsetX}
        y={offsetY}
        rotation={layer.rotation}
        draggable={editing && !layer.locked}
        onMouseDown={(event) => { if (editing) event.cancelBubble = true; }}
        onTouchStart={(event) => { if (editing) event.cancelBubble = true; }}
        onClick={(event) => { if (editing) event.cancelBubble = true; }}
        onTap={(event) => { if (editing) event.cancelBubble = true; }}
        onDragStart={(event) => { event.cancelBubble = true; onImageStart(); }}
        onDragMove={(event) => { event.cancelBubble = true; onImageMove(layer.id, event.target.x(), event.target.y()); }}
        onDragEnd={(event) => { event.cancelBubble = true; onImageEnd(); }}
      >
        <KonvaImage image={image} x={bounds.x + (bounds.width - width) / 2} y={bounds.y + (bounds.height - height) / 2} width={width} height={height} imageSmoothing={layer.smoothing !== "pixelated"} onWheel={(event) => { if (!editing || event.evt.ctrlKey) return; event.evt.preventDefault(); event.cancelBubble = true; onImageStart(); onImageScale(layer.id, Math.max(.35, Math.min(4, layer.scale * (event.evt.deltaY < 0 ? 1.06 : .94)))); onImageEnd(); }} />
        {editing && <>
          <Rect x={bounds.x + (bounds.width - width) / 2} y={bounds.y + (bounds.height - height) / 2} width={width} height={height} stroke="#FF9D4C" strokeWidth={2} dash={[7, 5]} listening={false} />
          <Rect x={bounds.x + (bounds.width + width) / 2 - 7} y={bounds.y + (bounds.height + height) / 2 - 7} width={14} height={14} fill="#FFFFFF" stroke="#FF9D4C" strokeWidth={3} cornerRadius={2} draggable onDragMove={(event) => { const dx = event.target.x() + 7 - (bounds.x + (bounds.width - width) / 2); const dy = event.target.y() + 7 - (bounds.y + (bounds.height - height) / 2); const next = Math.max(.35, Math.min(4, Math.max(dx / Math.max(1, width), dy / Math.max(1, height)) * layer.scale)); onImageScale(layer.id, next); }} />
        </>}
      </Group>
    </Group>
  );
}

function PanelImageTransformOverlay({ panel, layer, onImageMove, onImageScale, onImageStart, onImageEnd }: {
  panel: PanelElement;
  layer: PanelImageLayer;
  onImageMove: (panelId: string, layerId: string, x: number, y: number) => void;
  onImageScale: (panelId: string, layerId: string, scale: number) => void;
  onImageStart: () => void;
  onImageEnd: () => void;
}) {
  const image = useLayerRasterImage(layer);
  if (!image || !layer.visible) return null;
  const panelPosition = getPanelLocalPosition(panel);
  const bounds = getPanelBounds(getPanelPoints(panel));
  const baseFit = layer.fitMode === "contain" ? Math.min(bounds.width / image.width, bounds.height / image.height) : Math.max(bounds.width / image.width, bounds.height / image.height);
  const baseWidth = image.width * baseFit;
  const baseHeight = image.height * baseFit;
  const width = baseWidth * layer.scale;
  const height = baseHeight * layer.scale;
  const imageX = bounds.x + (bounds.width - width) / 2;
  const imageY = bounds.y + (bounds.height - height) / 2;
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const handleSize = 16;
  const stop = (event: KonvaEventObject<MouseEvent | TouchEvent>) => { event.cancelBubble = true; };
  const resize = (event: KonvaEventObject<globalThis.DragEvent>) => {
    event.cancelBubble = true;
    const handleX = event.target.x() + handleSize / 2;
    const handleY = event.target.y() + handleSize / 2;
    const scaleX = Math.abs(handleX - centerX) / Math.max(1, baseWidth / 2);
    const scaleY = Math.abs(handleY - centerY) / Math.max(1, baseHeight / 2);
    onImageScale(panel.id, layer.id, Math.max(.2, Math.min(8, Math.max(scaleX, scaleY))));
  };
  return <Group x={panelPosition.x} y={panelPosition.y} rotation={panel.rotation} listening>
    <Group
      x={layer.offsetX}
      y={layer.offsetY}
      rotation={layer.rotation}
      draggable={!layer.locked}
      onMouseDown={stop}
      onTouchStart={stop}
      onClick={stop}
      onTap={stop}
      onDragStart={(event) => { event.cancelBubble = true; onImageStart(); }}
      onDragMove={(event) => { event.cancelBubble = true; onImageMove(panel.id, layer.id, event.target.x(), event.target.y()); }}
      onDragEnd={(event) => { event.cancelBubble = true; onImageEnd(); }}
    >
      <Rect x={imageX} y={imageY} width={width} height={height} fill="#101116" opacity={.001} />
      <KonvaImage image={image} x={imageX} y={imageY} width={width} height={height} opacity={Math.max(.24, Math.min(.58, layer.opacity * .58))} imageSmoothing={layer.smoothing !== "pixelated"} />
      <Rect x={imageX} y={imageY} width={width} height={height} stroke="#FF9D4C" strokeWidth={2.5} dash={[8, 5]} listening={false} />
      <KonvaCircle
        x={imageX + width}
        y={imageY + height}
        radius={handleSize / 2}
        fill="#FFFFFF"
        stroke="#FF9D4C"
        strokeWidth={3}
        draggable={!layer.locked}
        onMouseDown={stop}
        onTouchStart={stop}
        onDragStart={(event) => { event.cancelBubble = true; onImageStart(); }}
        onDragMove={resize}
        onDragEnd={(event) => { event.cancelBubble = true; onImageEnd(); }}
      />
    </Group>
  </Group>;
}

function PanelEffectArtwork({ panel, layer, selectable, onSelect }: { panel: PanelElement; layer: PanelEffectLayer; selectable: boolean; onSelect: () => void }) {
  if (!layer.visible) return null;
  const bounds = getPanelBounds(getPanelPoints(panel));
  const points = getPanelPoints(panel);
  const opacity = layer.opacity * layer.strength;
  const vectorMarks = layer.effect === "vector" ? createComicEffectMarks({ preset: layer.vectorPreset ?? "focus-classic", color: layer.color, accentColor: layer.accentColor, density: layer.density, thickness: layer.thickness, spread: layer.spread, roughness: layer.roughness, rotation: layer.rotation, safeZone: layer.safeZone }, bounds) : [];
  const choose = (event: KonvaEventObject<MouseEvent | TouchEvent>) => { event.cancelBubble = true; onSelect(); };
  const preventPanelDrag = (event: KonvaEventObject<MouseEvent | TouchEvent>) => { event.cancelBubble = true; };
  return <Group listening={selectable}>
    {layer.effect === "vector" ? <Group opacity={opacity} globalCompositeOperation={layer.blendMode} listening={false}>{vectorMarks.map((mark, index) => mark.kind === "dot" ? <KonvaCircle key={index} x={mark.x} y={mark.y} radius={mark.radius} fill={mark.color} opacity={mark.opacity} /> : <Line key={index} points={flattenPoints(mark.points)} stroke={mark.color} strokeWidth={mark.width} opacity={mark.opacity} lineCap="round" lineJoin="round" tension={mark.points.length > 2 ? .24 : 0} />)}</Group> : layer.effect === "tone" ? <Group opacity={opacity} globalCompositeOperation={layer.blendMode} listening={false}>{Array.from({ length: Math.ceil((bounds.width + bounds.height) / 10) }, (_, index) => <Line key={index} points={[bounds.x, bounds.y - bounds.width + index * 10, bounds.right, bounds.y + index * 10]} stroke={layer.color} strokeWidth={1} />)}</Group> : layer.effect === "vignette" ? <Rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} opacity={opacity} globalCompositeOperation={layer.blendMode} fillRadialGradientStartPoint={{ x: bounds.width / 2, y: bounds.height / 2 }} fillRadialGradientStartRadius={Math.min(bounds.width, bounds.height) * .15} fillRadialGradientEndPoint={{ x: bounds.width / 2, y: bounds.height / 2 }} fillRadialGradientEndRadius={Math.max(bounds.width, bounds.height) * .75} fillRadialGradientColorStops={[0, "rgba(0,0,0,0)", 1, layer.color]} listening={false} /> : <Line points={flattenPoints(points)} closed fill={layer.color} opacity={opacity} globalCompositeOperation={layer.blendMode} listening={false} />}
    {selectable && <Rect x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height} fill="#010101" opacity={.001} onMouseDown={preventPanelDrag} onTouchStart={preventPanelDrag} onClick={choose} onTap={choose} />}
  </Group>;
}

function PanelArtwork({ panel, editing, onImageMove, onImageScale, onImageStart, onImageEnd, onLayerSelect }: {
  panel: PanelElement;
  editing: boolean;
  onImageMove: (id: string, x: number, y: number) => void;
  onImageScale: (id: string, scale: number) => void;
  onImageStart: () => void;
  onImageEnd: () => void;
  onLayerSelect: (layerId: string) => void;
}) {
  const points = getPanelPoints(panel);
  const activeId = panel.activePanelLayerId;
  return <Group clipFunc={(context) => { context.beginPath(); context.moveTo(points[0].x, points[0].y); points.slice(1).forEach((point) => context.lineTo(point.x, point.y)); context.closePath(); }}>
    {[...panelLayersFor(panel)].reverse().map((layer) => layer.type === "image" ? (editing && layer.id === activeId ? null : <PanelImageArtwork key={layer.id} panel={panel} layer={layer} editing={false} onImageMove={onImageMove} onImageScale={onImageScale} onImageStart={onImageStart} onImageEnd={onImageEnd} />) : <PanelEffectArtwork key={layer.id} panel={panel} layer={layer} selectable={!editing} onSelect={() => onLayerSelect(layer.id)} />)}
  </Group>;
}

type ElementEvents = {
  selected: boolean;
  primary?: boolean;
  preview: boolean;
  interactionLocked?: boolean;
  onSelect: (id: string, multi?: boolean) => void;
  onMove: (id: string, x: number, y: number) => void;
  shapeEditing?: boolean;
  selectedVertex?: number | null;
  imageEditing?: boolean;
  onResizeStart?: () => void;
  onResize?: (panel: PanelElement) => void;
  onResizeEnd?: () => void;
  onVertexStart?: () => void;
  onVertexMove?: (index: number, point: Point) => void;
  onVertexEnd?: () => void;
  onVertexSelect?: (index: number) => void;
  onAddVertex?: (point: Point) => void;
  onPanelContext?: (id: string, clientX: number, clientY: number) => void;
  onImageStart?: () => void;
  onImageMove?: (layerId: string, x: number, y: number) => void;
  onImageScale?: (layerId: string, scale: number) => void;
  onImageEnter?: (id: string) => void;
  onImageEnd?: () => void;
  onPanelLayerSelect?: (layerId: string) => void;
  onBalloonResize?: (balloon: BalloonElement) => void;
  onBalloonTail?: (balloon: BalloonElement) => void;
  onPanelMoveStart?: () => void;
  onPanelMovePreview?: (panel: PanelElement) => void;
  onPanelMoveEnd?: (id: string) => void;
};

function PanelNode({ panel, children, ...events }: { panel: PanelElement; children?: ReactNode } & ElementEvents) {
  if (!panel.visible) return null;
  const position = getPanelLocalPosition(panel);
  const points = getPanelPoints(panel);
  const bounds = getPanelBounds(points);
  const effects = getPanelEffects(panel);
  const background = getPanelBackground(panel);
  const choose = (event: KonvaEventObject<MouseEvent>) => {
    event.cancelBubble = true;
    if (events.selected && panelImageLayers(panel).length && !events.shapeEditing && !events.imageEditing) {
      events.onImageEnter?.(panel.id);
      return;
    }
    events.onSelect(panel.id, event.evt.shiftKey || event.evt.ctrlKey || event.evt.metaKey);
  };
  const localPointer = (event: KonvaEventObject<MouseEvent | TouchEvent>) => {
    const pointer = event.target.getStage()?.getPointerPosition();
    if (!pointer) return null;
    return event.currentTarget.getAbsoluteTransform().copy().invert().point(pointer);
  };
  const resizeHandles: { id: ResizeHandle; x: number; y: number; cursor: string }[] = [
    { id: "nw", x: bounds.x, y: bounds.y, cursor: "nwse-resize" },
    { id: "n", x: bounds.x + bounds.width / 2, y: bounds.y, cursor: "ns-resize" },
    { id: "ne", x: bounds.right, y: bounds.y, cursor: "nesw-resize" },
    { id: "e", x: bounds.right, y: bounds.y + bounds.height / 2, cursor: "ew-resize" },
    { id: "se", x: bounds.right, y: bounds.bottom, cursor: "nwse-resize" },
    { id: "s", x: bounds.x + bounds.width / 2, y: bounds.bottom, cursor: "ns-resize" },
    { id: "sw", x: bounds.x, y: bounds.bottom, cursor: "nesw-resize" },
    { id: "w", x: bounds.x, y: bounds.y + bounds.height / 2, cursor: "ew-resize" },
  ];
  return (
    <Group
      x={position.x}
      y={position.y}
      rotation={panel.rotation}
      opacity={panel.opacity}
      listening={!events.interactionLocked}
      draggable={!panel.locked && !events.interactionLocked && !events.preview && !events.shapeEditing && !events.imageEditing}
      onClick={choose}
      onTap={choose}
      onDragStart={() => events.onPanelMoveStart?.()}
      onDragMove={(event) => {
        if (events.onPanelMovePreview) events.onPanelMovePreview(withPanelLocalPosition(panel, event.target.x(), event.target.y()));
      }}
      onDragEnd={(event) => {
        if (events.onPanelMoveEnd) events.onPanelMoveEnd(panel.id);
        else events.onMove(panel.id, event.target.x(), event.target.y());
      }}
      onDblClick={(event) => {
        event.cancelBubble = true;
        if (!events.shapeEditing) return;
        const point = localPointer(event);
        if (point) events.onAddVertex?.(point);
      }}
      onContextMenu={(event) => {
        event.evt.preventDefault();
        event.cancelBubble = true;
        if (events.shapeEditing) {
          const point = localPointer(event);
          if (point) events.onAddVertex?.(point);
          return;
        }
        events.onPanelContext?.(panel.id, event.evt.clientX, event.evt.clientY);
      }}
    >
      {effects.shadow.enabled && effects.shadow.type === "comic" && <Line points={flattenPoints(points)} x={effects.shadow.offsetX} y={effects.shadow.offsetY} closed fill={effects.shadow.color} opacity={effects.shadow.opacity} stroke={effects.shadow.color} strokeWidth={panel.strokeWidth + effects.shadow.spread * 2} lineJoin="round" listening={false} />}
      {effects.shadow.enabled && effects.shadow.type !== "comic" && <Line points={flattenPoints(points)} closed fill={effects.shadow.type === "inner" || !background.enabled ? undefined : background.color} opacity={effects.shadow.type === "inner" ? 1 : background.opacity} stroke={effects.shadow.color} strokeWidth={panel.strokeWidth + effects.shadow.spread * 2} lineJoin="round" shadowColor={effects.shadow.color} shadowOpacity={effects.shadow.opacity} shadowBlur={effects.shadow.type === "hard" ? 0 : effects.shadow.blur} shadowOffsetX={effects.shadow.offsetX} shadowOffsetY={effects.shadow.offsetY} listening={false} />}
      {effects.blur.enabled && effects.blur.type !== "inner" && <Line points={flattenPoints(points)} closed stroke={effects.blur.color} strokeWidth={panel.strokeWidth + effects.blur.spread * 2} opacity={effects.blur.opacity} lineJoin="round" shadowColor={effects.blur.color} shadowOpacity={effects.blur.opacity} shadowBlur={effects.blur.radius} listening={false} />}
      {effects.neon.enabled && <>
        <Line points={flattenPoints(points)} closed stroke={effects.neon.color} strokeWidth={panel.strokeWidth + effects.neon.spread * 2} opacity={effects.neon.intensity * .38} lineJoin="round" shadowColor={effects.neon.color} shadowOpacity={effects.neon.intensity} shadowBlur={effects.neon.blur * 1.35} listening={false} />
        <Line points={flattenPoints(points)} closed stroke={effects.neon.color} strokeWidth={panel.strokeWidth + effects.neon.spread} opacity={effects.neon.intensity * .72} lineJoin="round" shadowColor={effects.neon.color} shadowOpacity={effects.neon.intensity} shadowBlur={effects.neon.blur * .55} listening={false} />
      </>}
      {background.enabled && <Line points={flattenPoints(points)} closed fill={background.color} opacity={background.opacity} lineJoin="round" />}
      {panel.imageBackground?.enabled && <Line points={flattenPoints(points)} closed fill={panel.imageBackground.color} opacity={panel.imageBackground.opacity} lineJoin="round" listening={false} />}
      <PanelArtwork panel={panel} editing={Boolean(events.imageEditing)} onImageStart={() => events.onImageStart?.()} onImageMove={(layerId, x, y) => events.onImageMove?.(layerId, x, y)} onImageScale={(layerId, imageScale) => events.onImageScale?.(layerId, imageScale)} onImageEnd={() => events.onImageEnd?.()} onLayerSelect={(layerId) => events.onPanelLayerSelect?.(layerId)} />
      {children && <Group clipFunc={(context) => { polygonPath(context as unknown as CanvasRenderingContext2D, points); }}>{children}</Group>}
      {effects.blur.enabled && (effects.blur.type === "inner" || effects.blur.type === "both") && <Line points={flattenPoints(points)} closed stroke={effects.blur.color} strokeWidth={panel.strokeWidth + effects.blur.spread * 2} opacity={effects.blur.opacity * .55} lineJoin="round" shadowColor={effects.blur.color} shadowOpacity={effects.blur.opacity} shadowBlur={effects.blur.radius * .7} listening={false} />}
      <Line points={flattenPoints(points)} closed stroke={panel.stroke} strokeWidth={panel.strokeWidth} lineJoin="round" />
      {effects.neon.enabled && <Line points={flattenPoints(points)} closed stroke={effects.neon.coreColor} strokeWidth={effects.neon.coreWidth} lineJoin="round" shadowColor={effects.neon.color} shadowOpacity={effects.neon.intensity} shadowBlur={effects.neon.blur * .2} listening={false} />}
      {events.selected && !events.preview && !events.shapeEditing && <>
        <Rect x={bounds.x - 9} y={bounds.y - 9} width={bounds.width + 18} height={bounds.height + 18} stroke="#6257FF" strokeWidth={3} dash={[10, 7]} listening={false} />
        {events.primary && resizeHandles.map((handle) => <Rect
          key={handle.id}
          x={handle.x - 7}
          y={handle.y - 7}
          width={14}
          height={14}
          fill="#FFFFFF"
          stroke="#6257FF"
          strokeWidth={3}
          cornerRadius={2}
          draggable={!panel.locked && !events.imageEditing}
          onMouseEnter={(event) => { const container = event.target.getStage()?.container(); if (container) container.style.cursor = handle.cursor; }}
          onMouseLeave={(event) => { const container = event.target.getStage()?.container(); if (container) container.style.cursor = "default"; }}
          onDragStart={(event) => { event.cancelBubble = true; events.onResizeStart?.(); }}
          onDragMove={(event) => { event.cancelBubble = true; events.onResize?.(resizePanelWithHandle(panel, handle.id, { x: event.target.x() + 7, y: event.target.y() + 7 })); }}
          onDragEnd={(event) => { event.cancelBubble = true; events.onResizeEnd?.(); }}
        />)}
      </>}
      {events.selected && !events.preview && events.shapeEditing && <>
        <Line points={flattenPoints(points)} closed stroke="#6257FF" strokeWidth={3} dash={[8, 5]} listening={false} />
        {points.map((point, index) => <KonvaCircle
          key={`${panel.id}-${index}`}
          x={point.x}
          y={point.y}
          radius={events.selectedVertex === index ? 10 : 8}
          fill={events.selectedVertex === index ? "#6257FF" : "#FFFFFF"}
          stroke="#6257FF"
          strokeWidth={3}
          draggable={!panel.locked}
          onClick={(event) => { event.cancelBubble = true; events.onVertexSelect?.(index); }}
          onDragStart={(event) => { event.cancelBubble = true; events.onVertexStart?.(); events.onVertexSelect?.(index); }}
          onDragMove={(event) => { event.cancelBubble = true; events.onVertexMove?.(index, { x: event.target.x(), y: event.target.y() }); }}
          onDragEnd={(event) => { event.cancelBubble = true; events.onVertexEnd?.(); }}
        />)}
      </>}
      {events.imageEditing && <Rect x={bounds.x - 5} y={bounds.y - 5} width={bounds.width + 10} height={bounds.height + 10} stroke="#FF9D4C" strokeWidth={3} dash={[7, 5]} listening={false} />}
    </Group>
  );
}

function VectorBubbleArtwork({ balloon, layers }: { balloon: BalloonElement; layers: any }) {
  return <>
    {layers.effects.map((effect: any, index: number) => {
      const [x = 0, y = 0] = String(effect.translate ?? "0 0").split(/\s+/).map(Number);
      const opacity = Number(layers.opacities.effect) * Number(effect.opacity ?? 1);
      if (effect.kind === "shadow") return <KonvaPath key={`effect-${index}`} data={effect.d} x={x} y={y} fill={effect.fill} opacity={opacity} shadowColor={effect.fill} shadowOpacity={.7} shadowBlur={Number(layers.filters.shadow)} listening={false} />;
      const blur = Number(effect.kind === "blur" ? layers.filters.blur : effect.kind === "neonWide" ? layers.filters.neonWide : layers.filters.neonSoft);
      return <KonvaPath key={`effect-${index}`} data={effect.d} stroke={effect.stroke} strokeWidth={effect.strokeWidth} opacity={opacity} lineCap="round" lineJoin="round" shadowColor={effect.stroke} shadowOpacity={.95} shadowBlur={blur} listening={false} />;
    })}
    <KonvaPath data={layers.fill.d} fill={layers.fill.fill} opacity={Number(layers.opacities.fill) * Number(layers.fill.fillOpacity ?? 1)} />
    {layers.borders.map((border: any, index: number) => <KonvaPath key={`border-${index}`} data={border.d} stroke={border.stroke} strokeWidth={border.strokeWidth} opacity={Number(layers.opacities.stroke) * Number(border.opacity ?? 1)} dash={dashNumbers(border.dash)} lineCap={border.cap ?? "round"} lineJoin={border.join ?? "round"} listening={false} />)}
    <KonvaText text={balloon.text} width={layers.textRect.w} height={layers.textRect.h} x={layers.textRect.x} y={layers.textRect.y} fontFamily={balloon.fontFamily ?? defaultFontStack} fontSize={Number(layers.resolved.textSize)} fontStyle={balloon.fontStyle ?? "normal"} fill={String(layers.resolved.textColor)} opacity={Number(layers.opacities.text)} stroke={balloon.strokeColor} strokeWidth={balloon.textStrokeWidth ?? 0} letterSpacing={balloon.letterSpacing ?? 0} align={balloon.textAlign ?? "center"} verticalAlign="middle" lineHeight={balloon.lineHeight ?? 1.25} listening={false} />
  </>;
}

function BalloonNode({ balloon, ...events }: { balloon: BalloonElement } & ElementEvents) {
  const customImage = useRasterImage(balloon.customSrc);
  if (!balloon.visible) return null;
  const choose = (event: KonvaEventObject<MouseEvent>) => {
    event.cancelBubble = true;
    events.onSelect(balloon.id);
  };
  const vectorLayers = balloon.style === "custom" && balloon.customSrc ? null : buildBubbleLayers(vectorBubbleStyleFor(balloon));
  const resize = (corner: "nw" | "ne" | "se" | "sw", x: number, y: number) => {
    const minWidth = 90;
    const minHeight = 58;
    let next = { ...balloon };
    if (corner.includes("e")) next.width = Math.max(minWidth, x);
    if (corner.includes("s")) next.height = Math.max(minHeight, y);
    if (corner.includes("w")) {
      const width = Math.max(minWidth, balloon.width - x);
      next = { ...next, x: balloon.x + balloon.width - width, width, tailBaseX: (balloon.tailBaseX ?? balloon.width * .62) - x, tailX: balloon.tailX - x };
    }
    if (corner.includes("n")) {
      const height = Math.max(minHeight, balloon.height - y);
      next = { ...next, y: balloon.y + balloon.height - height, height, tailBaseY: (balloon.tailBaseY ?? balloon.height * .92) - y, tailY: balloon.tailY - y };
    }
    events.onBalloonResize?.(next);
  };
  return (
    <Group
      x={balloon.x}
      y={balloon.y}
      rotation={balloon.rotation}
      opacity={balloon.opacity}
      listening={!events.interactionLocked}
      draggable={!balloon.locked && !events.interactionLocked && !events.preview}
      onClick={choose}
      onTap={choose}
      onDragEnd={(event) => events.onMove(balloon.id, event.target.x(), event.target.y())}
    >
      {balloon.style === "custom" && customImage ? <><KonvaImage image={customImage} width={balloon.width} height={balloon.height} /><KonvaText text={balloon.text} width={balloon.width - (balloon.padding ?? 18) * 2} height={balloon.height - (balloon.padding ?? 18) * 1.4} x={balloon.padding ?? 18} y={(balloon.padding ?? 18) * .7} fontFamily={balloon.fontFamily ?? defaultFontStack} fontSize={balloon.fontSize} fontStyle={balloon.fontStyle ?? "normal"} fill={balloon.textColor ?? balloon.color} align={balloon.textAlign ?? "center"} verticalAlign="middle" lineHeight={balloon.lineHeight ?? 1.25} listening={false} /></> : vectorLayers && <VectorBubbleArtwork balloon={balloon} layers={vectorLayers} />}
      {events.selected && !events.preview && <>
        <Rect x={-7} y={-7} width={balloon.width + 14} height={balloon.height + 14} stroke="#6257FF" strokeWidth={3} dash={[10, 7]} listening={false} />
        {([ ["nw", 0, 0], ["ne", balloon.width, 0], ["se", balloon.width, balloon.height], ["sw", 0, balloon.height] ] as const).map(([corner, x, y]) => <Rect key={corner} x={x - 6} y={y - 6} width={12} height={12} fill="#FFFFFF" stroke="#6257FF" strokeWidth={3} cornerRadius={2} draggable onDragMove={(event) => resize(corner, event.target.x() + 6, event.target.y() + 6)} />)}
        <Line points={[balloon.width / 2, -7, balloon.width / 2, -31]} stroke="#6257FF" strokeWidth={2} listening={false} />
        <KonvaCircle x={balloon.width / 2} y={-33} radius={7} fill="#FFFFFF" stroke="#6257FF" strokeWidth={3} draggable onDragMove={(event) => { const angle = Math.atan2(event.target.y() - balloon.height / 2, event.target.x() - balloon.width / 2) * 180 / Math.PI + 90; events.onBalloonResize?.({ ...balloon, rotation: angle }); }} />
        {vectorLayers?.outline.tip && <KonvaCircle x={vectorLayers.outline.tip.x} y={vectorLayers.outline.tip.y} radius={8} fill="#FF9D4C" stroke="#FFFFFF" strokeWidth={3} draggable onDragMove={(event) => events.onBalloonTail?.({ ...balloon, tailX: event.target.x(), tailY: event.target.y(), vectorStyle: { ...balloon.vectorStyle, tailTipX: event.target.x(), tailTipY: event.target.y() } })} />}
        {vectorLayers?.outline.baseCenter && <KonvaCircle x={vectorLayers.outline.baseCenter.x} y={vectorLayers.outline.baseCenter.y} radius={7} fill="#20C7C3" stroke="#FFFFFF" strokeWidth={3} draggable onDragMove={(event) => events.onBalloonTail?.({ ...balloon, tailBaseX: event.target.x(), tailBaseY: event.target.y() })} />}
      </>}
    </Group>
  );
}

function TextNode({ element, ...events }: { element: TextElement } & ElementEvents) {
  if (!element.visible) return null;
  const choose = (event: KonvaEventObject<MouseEvent>) => {
    event.cancelBubble = true;
    events.onSelect(element.id);
  };
  return (
    <Group
      x={element.x}
      y={element.y}
      rotation={element.rotation}
      opacity={element.opacity}
      listening={!events.interactionLocked}
      draggable={!element.locked && !events.interactionLocked && !events.preview}
      onClick={choose}
      onTap={choose}
      onDragEnd={(event) => events.onMove(element.id, event.target.x(), event.target.y())}
    >
      {element.type === "sfx" ? <KonvaShape
        width={element.width}
        height={element.height}
        sceneFunc={(context) => drawSfx((context as unknown as { _context: CanvasRenderingContext2D })._context, element)}
        hitFunc={(context, shape) => { context.beginPath(); context.rect(0, 0, element.width, Math.max(element.height, element.fontSize)); context.closePath(); context.fillStrokeShape(shape); }}
      /> : <KonvaText
        text={element.text}
        width={element.width}
        height={element.height}
        fontFamily={element.fontFamily ?? defaultFontStack}
        fontSize={element.fontSize}
        fontStyle={element.fontStyle}
        fill={element.textColor ?? element.color}
        stroke={element.strokeColor ?? element.stroke}
        strokeWidth={element.strokeWidth ?? 0}
        letterSpacing={element.letterSpacing ?? 0}
        lineHeight={element.lineHeight ?? 1.05}
      />}
      {events.selected && !events.preview && <Rect x={-7} y={-7} width={element.width + 14} height={Math.max(element.height, element.fontSize) + 14} stroke="#6257FF" strokeWidth={3} dash={[10, 7]} listening={false} />}
    </Group>
  );
}

function CanvasEditor({
  page,
  selectedId,
  selectedPanelIds,
  setSelectedId,
  moveElement,
  zoom,
  setZoom,
  showGrid,
  preview,
  stageRef,
  onScale,
  onDropImage,
  shapeEditingPanelId,
  selectedVertex,
  imageEditingPanelId,
  onPanelInteractionStart,
  onPanelPreview,
  onPanelInteractionEnd,
  onVertexSelect,
  onVertexMove,
  onVertexAdd,
  onPanelContext,
  onExitShapeEdit,
  onImageMove,
  onImageScale,
  onImageEnter,
  onPanelLayerSelect,
  onBalloonResize,
  onBalloonTail,
  onAlignPanels,
  onDistributePanels,
  onApplyPanelGap,
  smartGuides,
  snapEnabled,
  onSnapToggle,
  onPanelMovePreview,
  onPanelMoveEnd,
}: {
  page: Page;
  selectedId: string | null;
  selectedPanelIds: string[];
  setSelectedId: (id: string | null, multi?: boolean) => void;
  moveElement: (id: string, x: number, y: number) => void;
  zoom: number;
  setZoom: (zoom: number) => void;
  showGrid: boolean;
  preview: boolean;
  stageRef: RefObject<KonvaStage>;
  onScale: (scale: number) => void;
  onDropImage: (file: File) => void;
  shapeEditingPanelId: string | null;
  selectedVertex: number | null;
  imageEditingPanelId: string | null;
  onPanelInteractionStart: () => void;
  onPanelPreview: (panel: PanelElement) => void;
  onPanelInteractionEnd: () => void;
  onVertexSelect: (index: number | null) => void;
  onVertexMove: (panelId: string, index: number, point: Point) => void;
  onVertexAdd: (panelId: string, point: Point) => void;
  onPanelContext: (panelId: string, clientX: number, clientY: number) => void;
  onExitShapeEdit: () => void;
  onImageMove: (panelId: string, layerId: string, x: number, y: number) => void;
  onImageScale: (panelId: string, layerId: string, scale: number) => void;
  onImageEnter: (panelId: string) => void;
  onPanelLayerSelect: (panelId: string, layerId: string) => void;
  onBalloonResize: (balloon: BalloonElement) => void;
  onBalloonTail: (balloon: BalloonElement) => void;
  onAlignPanels: (mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "page-center") => void;
  onDistributePanels: (axis: "horizontal" | "vertical") => void;
  onApplyPanelGap: (axis: "horizontal" | "vertical", value: number) => void;
  smartGuides: SmartGuide[];
  snapEnabled: boolean;
  onSnapToggle: () => void;
  onPanelMovePreview: (panel: PanelElement) => void;
  onPanelMoveEnd: (id: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 750, height: 650 });
  const [panelGap, setPanelGap] = useState(20);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const update = () => setViewport({ width: host.clientWidth, height: host.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  const baseScale = Math.min((viewport.width - 70) / page.width, (viewport.height - 70) / page.height);
  const scale = Math.min(4, Math.max(0.16, baseScale * zoom));
  // Konva owns the visible canvas, but its backing buffers must track DPR.
  // Coordinates remain page/CSS logical pixels; only the internal bitmap grows.
  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  useEffect(() => onScale(scale), [scale, onScale]);

  const lines = [] as React.ReactNode[];
  if (showGrid) {
    for (let position = 0; position <= page.width; position += 50) lines.push(<Line key={`v${position}`} points={[position, 0, position, page.height]} stroke="rgba(92, 99, 125, .17)" strokeWidth={1} listening={false} />);
    for (let position = 0; position <= page.height; position += 50) lines.push(<Line key={`h${position}`} points={[0, position, page.width, position]} stroke="rgba(92, 99, 125, .17)" strokeWidth={1} listening={false} />);
  }

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file?.type.startsWith("image/")) onDropImage(file);
  };

  const zoomWithWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey || preview) return;

    event.preventDefault();
    const step = event.deltaY < 0 ? 0.12 : -0.12;
    setZoom(Math.min(6, Math.max(0.2, Number((zoom + step).toFixed(2)))));
  };
  const panels = getPanelElements(page);
  const editingPanel = imageEditingPanelId ? panels.find((panel) => panel.id === imageEditingPanelId) : undefined;
  const editingImageLayer = editingPanel ? activePanelImageLayer(editingPanel) : undefined;

  return (
    <section className="canvas-column">
      {!preview && (
        <div className="context-toolbar">
          <span><MousePointer2 size={15} /> 선택</span>
          {selectedPanelIds.length >= 2 && <div className="alignment-toolbar">
            <span>{selectedPanelIds.length}개 패널</span>
            <button title="왼쪽 맞춤" onClick={() => onAlignPanels("left")}>↤</button><button title="가로 중앙 맞춤" onClick={() => onAlignPanels("hcenter")}>↔</button><button title="오른쪽 맞춤" onClick={() => onAlignPanels("right")}>↦</button>
            <button title="위쪽 맞춤" onClick={() => onAlignPanels("top")}>↥</button><button title="세로 중앙 맞춤" onClick={() => onAlignPanels("vcenter")}>↕</button><button title="아래쪽 맞춤" onClick={() => onAlignPanels("bottom")}>↧</button>
            <button title="페이지 정중앙" onClick={() => onAlignPanels("page-center")}>◎</button><button title="가로 균등 분배" onClick={() => onDistributePanels("horizontal")}>⇆</button><button title="세로 균등 분배" onClick={() => onDistributePanels("vertical")}>⇅</button>
            <input aria-label="간격" type="number" value={panelGap} onChange={(event) => setPanelGap(Number(event.target.value))} /><button title="가로 간격 적용" onClick={() => onApplyPanelGap("horizontal", panelGap)}>H</button><button title="세로 간격 적용" onClick={() => onApplyPanelGap("vertical", panelGap)}>V</button>
          </div>}
          <button className={snapEnabled ? "snap-enabled" : ""} title="스마트 스냅" onClick={onSnapToggle}>⌁ 스냅</button>
          <button onClick={() => setZoom(Math.max(0.5, zoom - 0.1))}><ZoomOut size={16} /></button>
          <span className="zoom-label">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom(Math.min(6, zoom + 0.1))}><ZoomIn size={16} /></button>
          <span className="canvas-meta" title="Ctrl + 휠로 확대/축소">{page.width} × {page.height}px · {page.dpi} DPI · Ctrl + 휠</span>
        </div>
      )}
      <div className="canvas-host" ref={hostRef} onWheel={zoomWithWheel} onDragOver={(event) => event.preventDefault()} onDrop={drop}>
        <div className="canvas-shadow" style={{ width: page.width * scale, height: page.height * scale }}>
          <Stage
            ref={stageRef}
            width={page.width * scale}
            height={page.height * scale}
            scaleX={scale}
            scaleY={scale}
            pixelRatio={dpr}
            onMouseDown={(event) => {
              if (!imageEditingPanelId && event.target === event.target.getStage()) {
                setSelectedId(null);
                onExitShapeEdit();
              }
            }}
          >
            <Layer>
              <Rect width={page.width} height={page.height} fill={page.background} />
              {lines}
              {panels.map((element) => {
                const events: ElementEvents = {
                  selected: selectedPanelIds.includes(element.id),
                  primary: selectedId === element.id,
                  preview,
                  interactionLocked: Boolean(imageEditingPanelId && imageEditingPanelId !== element.id),
                  onSelect: setSelectedId,
                  onMove: moveElement,
                  shapeEditing: shapeEditingPanelId === element.id,
                  selectedVertex,
                  imageEditing: imageEditingPanelId === element.id,
                  onResizeStart: onPanelInteractionStart,
                  onResize: onPanelPreview,
                  onResizeEnd: onPanelInteractionEnd,
                  onVertexStart: onPanelInteractionStart,
                  onVertexMove: (index, point) => onVertexMove(element.id, index, point),
                  onVertexEnd: onPanelInteractionEnd,
                  onVertexSelect,
                  onAddVertex: (point) => onVertexAdd(element.id, point),
                  onPanelContext,
                  onImageStart: onPanelInteractionStart,
                  onImageMove: (layerId, x, y) => onImageMove(element.id, layerId, x, y),
                  onImageScale: (layerId, imageScale) => onImageScale(element.id, layerId, imageScale),
                  onImageEnter,
                  onPanelLayerSelect: (layerId) => onPanelLayerSelect(element.id, layerId),
                  onImageEnd: onPanelInteractionEnd,
                  onBalloonResize,
                  onBalloonTail,
                  onPanelMoveStart: onPanelInteractionStart,
                  onPanelMovePreview,
                  onPanelMoveEnd,
                };
                return <PanelNode key={element.id} panel={element} {...events} />;
              })}
              {page.elements.filter((element) => element.type !== "panel").map((element) => {
                const events: ElementEvents = {
                  selected: selectedId === element.id,
                  primary: selectedId === element.id,
                  preview,
                  interactionLocked: Boolean(imageEditingPanelId),
                  onSelect: setSelectedId,
                  onMove: moveElement,
                  onBalloonResize,
                  onBalloonTail,
                };
                if (element.type === "balloon") return <BalloonNode key={element.id} balloon={element} {...events} />;
                return <TextNode key={element.id} element={element} {...events} />;
              })}
              {editingPanel && editingImageLayer && <PanelImageTransformOverlay panel={editingPanel} layer={editingImageLayer} onImageMove={onImageMove} onImageScale={onImageScale} onImageStart={onPanelInteractionStart} onImageEnd={onPanelInteractionEnd} />}
              {smartGuides.map((guide, index) => guide.axis === "x" ? <Group key={`guide-${index}`} listening={false}><Line points={[guide.value, 0, guide.value, page.height]} stroke="#FFB35C" strokeWidth={2} dash={[6, 4]} /><KonvaText x={guide.value + 7} y={12} text={guide.label} fontSize={13} fill="#D67C27" /></Group> : <Group key={`guide-${index}`} listening={false}><Line points={[0, guide.value, page.width, guide.value]} stroke="#FFB35C" strokeWidth={2} dash={[6, 4]} /><KonvaText x={12} y={guide.value + 7} text={guide.label} fontSize={13} fill="#D67C27" /></Group>)}
            </Layer>
          </Stage>
        </div>
        {!preview && <p className="drop-hint"><Upload size={14} /> 이미지를 여기로 끌어 놓으세요</p>}
      </div>
    </section>
  );
}

function FontPicker({
  fonts,
  fontId,
  fontFamily,
  onChange,
}: {
  fonts: FontMetadata[];
  fontId?: string;
  fontFamily?: string;
  onChange: (font: FontMetadata) => void;
}) {
  const selected = fonts.find((font) => font.fontId === fontId) ?? fonts.find((font) => font.fontFamily === fontFamily) ?? fonts[0];
  return <label className="field single-top-gap"><span>폰트</span><select value={selected?.fontId ?? ""} onChange={(event) => { const font = fonts.find((item) => item.fontId === event.target.value); if (font) onChange(font); }}>{fonts.map((font) => <option key={font.fontId} value={font.fontId}>{font.displayName}{font.licenseVerified && font.commercialUseAllowed ? " · 상업 이용 가능" : " · 라이선스 확인 필요"}</option>)}</select>{selected && <small className={selected.licenseVerified && selected.commercialUseAllowed ? "font-safe" : "font-warning"} style={{ fontFamily: selected.fontFamily }}>{selected.licenseVerified && selected.commercialUseAllowed ? "상업 이용 가능 · 라이선스 확인됨" : "라이선스 확인 필요"} — 웹툰과 만화를 자유롭게 만들어 보세요.</small>}</label>;
}

function PropertiesPanel({
  element,
  update,
  remove,
  uploadImage,
  uploadCustomBubble,
  imageEditing,
  onToggleImageEditing,
  onStartShapeEditing,
  onOpenEffectLibrary,
  onOpenRemoveBackground,
  onOpenUpscale,
  onClose,
  fonts,
}: {
  element?: ComicElement;
  update: (patch: Partial<ComicElement>) => void;
  remove: () => void;
  uploadImage: () => void;
  uploadCustomBubble: () => void;
  imageEditing: boolean;
  onToggleImageEditing: () => void;
  onStartShapeEditing: () => void;
  onOpenEffectLibrary: () => void;
  onOpenRemoveBackground: (layer: PanelImageLayer) => void;
  onOpenUpscale: (layer: PanelImageLayer) => void;
  onClose: () => void;
  fonts: FontMetadata[];
}) {
  if (!element) {
    return (
      <aside className="properties-panel empty-properties">
        <div className="properties-heading"><span>속성</span><button className="icon-button adaptive-close-button" aria-label="속성 패널 닫기" onClick={onClose}><X size={17} /></button></div>
        <div className="empty-state"><CircleDot size={30} /><strong>요소를 선택하세요</strong><p>캔버스에서 컷, 말풍선 또는 텍스트를 선택하면 세부 속성을 편집할 수 있습니다.</p></div>
      </aside>
    );
  }

  const panelEffects = element.type === "panel" ? getPanelEffects(element) : null;
  const panelBackground = element.type === "panel" ? getPanelBackground(element) : null;
  const contentLayers = element.type === "panel" ? panelLayersFor(element) : [];
  const selectedContentLayer = element.type === "panel" ? contentLayers.find((layer) => layer.id === element.activePanelLayerId) ?? contentLayers[contentLayers.length - 1] : undefined;
  const updateEffects = (patch: Partial<PanelEffects>) => {
    if (!panelEffects) return;
    update({ effects: { ...panelEffects, ...patch } } as Partial<PanelElement>);
  };
  const updatePanelLayers = (layers: PanelLayer[], activeLayerId?: string) => {
    if (element.type !== "panel") return;
    update(withPanelLayers(element, layers, activeLayerId) as Partial<PanelElement>);
  };
  const vectorBubble = element.type === "balloon" && element.style !== "custom" ? vectorBubbleStyleFor(element) : null;
  const sfxStyle = element.type === "sfx" ? normalizeSfxStyle(element.sfxStyle, element.color) : null;
  const updateSfxStyle = (patch: Partial<SfxStyle>) => {
    if (element.type !== "sfx" || !sfxStyle) return;
    update({ sfxStyle: { ...sfxStyle, ...patch } } as Partial<TextElement>);
  };
  const updateVectorBubble = (patch: VectorBubbleStyle) => {
    if (element.type !== "balloon") return;
    const next: Partial<BalloonElement> = { vectorStyle: { ...element.vectorStyle, ...patch } };
    if (typeof patch.fillColor === "string") next.fill = patch.fillColor;
    if (typeof patch.strokeColor === "string") next.stroke = patch.strokeColor;
    if (typeof patch.strokeWidth === "number") next.strokeWidth = patch.strokeWidth;
    if (typeof patch.textColor === "string") { next.color = patch.textColor; next.textColor = patch.textColor; }
    if (typeof patch.textSize === "number") next.fontSize = patch.textSize;
    if (typeof patch.tailTipX === "number") next.tailX = patch.tailTipX;
    if (typeof patch.tailTipY === "number") next.tailY = patch.tailTipY;
    if (typeof patch.tailBaseWidth === "number") next.tailWidth = patch.tailBaseWidth;
    if (typeof patch.tailCurvature === "number") next.tailCurve = (patch.tailCurvature - 1) * 100;
    update(next);
  };

  return (
    <aside className="properties-panel">
      <div className="properties-heading">
        <span>{element.type === "panel" ? "컷 속성" : element.type === "balloon" ? "말풍선 속성" : element.type === "sfx" ? "효과음 속성" : "텍스트 속성"}</span>
        <div className="properties-actions"><button className="icon-button adaptive-close-button" aria-label="속성 패널 닫기" onClick={onClose}><X size={17} /></button><button className="icon-button danger" onClick={remove} title="삭제"><Trash2 size={17} /></button></div>
      </div>
      <section className="property-section">
        <h3>위치 및 크기</h3>
        <div className="field-grid">
          <Field label="X" value={element.x} onChange={(x) => update({ x })} suffix="px" />
          <Field label="Y" value={element.y} onChange={(y) => update({ y })} suffix="px" />
          <Field label="너비" value={element.width} min={30} onChange={(width) => update({ width })} suffix="px" />
          <Field label="높이" value={element.height} min={20} onChange={(height) => update({ height })} suffix="px" />
        </div>
        <div className="field-grid single-top-gap">
          <Field label="회전" value={element.rotation} onChange={(rotation) => update({ rotation })} suffix="°" />
          <Field label="불투명도" value={element.opacity * 100} min={0} max={100} onChange={(opacity) => update({ opacity: opacity / 100 })} suffix="%" />
        </div>
        <label className="dialog-checkbox"><input type="checkbox" checked={element.locked} onChange={(event) => update({ locked: event.target.checked })} /> 요소 잠금</label>
      </section>

      {element.type === "panel" && (
        <>
          <section className="property-section">
            <h3>컷 내부 레이어</h3>
            <div className="panel-layer-actions"><button className="upload-wide" onClick={uploadImage}><ImagePlus size={16} /> 이미지 레이어 추가</button><button className="subtle-button" onClick={onOpenEffectLibrary}><Sparkles size={15} /> 효과 레이어 추가</button></div>
            <div className="panel-layer-list">{contentLayers.length ? contentLayers.map((layer, index) => <div key={layer.id} className={`panel-layer-row ${selectedContentLayer?.id === layer.id ? "selected" : ""}`}><button onClick={() => updatePanelLayers(contentLayers, layer.id)}><strong>레이어 {index + 1} · 위</strong><span>{layer.name}</span></button><label title="표시"><input type="checkbox" checked={layer.visible} onChange={(event) => updatePanelLayers(contentLayers.map((item) => item.id === layer.id ? { ...item, visible: event.target.checked } : item), layer.id)} /></label><button title="위로" disabled={index === 0} onClick={() => { const next = [...contentLayers]; [next[index], next[index - 1]] = [next[index - 1], next[index]]; updatePanelLayers(next, layer.id); }}>↑</button><button title="아래로" disabled={index === contentLayers.length - 1} onClick={() => { const next = [...contentLayers]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; updatePanelLayers(next, layer.id); }}>↓</button></div>) : <p className="hierarchy-note">이미지 또는 효과 레이어를 추가하세요.</p>}</div>
            {selectedContentLayer?.type === "image" && <>
              <button className={`subtle-button mode-button ${imageEditing ? "active" : ""}`} onClick={onToggleImageEditing}><MousePointer2 size={15} /> {imageEditing ? "이미지 상세 변형 완료" : "이미지 상세 변형"}</button>
              {imageEditing && <p className="image-transform-note">반투명 원본 이미지를 좌클릭으로 끌어 이동하고, 오른쪽 아래 핸들로 비율을 유지한 채 확대·축소하세요.</p>}
              <div className="field-grid single-top-gap"><Field label="레이어 불투명도" value={selectedContentLayer.opacity * 100} min={0} max={100} onChange={(value) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id ? { ...layer, opacity: value / 100 } : layer), selectedContentLayer.id)} suffix="%" /><Field label="이미지 확대" value={selectedContentLayer.scale * 100} min={25} max={400} onChange={(value) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "image" ? { ...layer, scale: value / 100 } : layer), selectedContentLayer.id)} suffix="%" /></div>
              <label className="field single-top-gap"><span>이미지 맞춤</span><select value={selectedContentLayer.fitMode} onChange={(event) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "image" ? { ...layer, fitMode: event.target.value as PanelImageLayer["fitMode"] } : layer), selectedContentLayer.id)}><option value="cover">칸 채우기</option><option value="contain">이미지 전체 보기</option><option value="free">자유 배치</option></select></label>
              <div className="image-ai-actions"><button className="subtle-button" onClick={() => onOpenRemoveBackground(selectedContentLayer)}><Sparkles size={15} /> 누끼 / 배경 제거</button><button className="subtle-button" onClick={() => onOpenUpscale(selectedContentLayer)}><ImagePlus size={15} /> 화질 향상</button></div>
              {selectedContentLayer.layerMask && <div className="layer-mask-summary"><span>마스크</span><small>{selectedContentLayer.layerMask.enabled ? selectedContentLayer.layerMask.mode === "keep-subject" ? "피사체만 남기기" : "피사체 지우기" : "일시적으로 꺼짐"}</small><button onClick={() => updatePanelLayers(contentLayers.map((item) => item.id === selectedContentLayer.id && item.type === "image" && item.layerMask ? { ...item, layerMask: { ...item.layerMask, enabled: !item.layerMask.enabled } } : item), selectedContentLayer.id)}>{selectedContentLayer.layerMask.enabled ? "끄기" : "켜기"}</button><button onClick={() => updatePanelLayers(contentLayers.map((item) => item.id === selectedContentLayer.id && item.type === "image" ? { ...item, layerMask: undefined } : item), selectedContentLayer.id)}>마스크 삭제</button></div>}
              <button className="subtle-button" onClick={() => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "image" ? { ...layer, offsetX: 0, offsetY: 0, scale: 1, rotation: 0, fitMode: "cover" } : layer), selectedContentLayer.id)}>이미지 변형 초기화</button>
            </>}
            {selectedContentLayer?.type === "effect" && <>
              <label className="field single-top-gap"><span>효과 종류</span><select value={selectedContentLayer.effect} onChange={(event) => { const effect = event.target.value as PanelEffectLayer["effect"]; updatePanelLayers(contentLayers.map((layer) => {
                if (layer.id !== selectedContentLayer.id || layer.type !== "effect") return layer;
                const defaults = effect === "vector" ? makePanelEffectLayer("vector", layer.vectorPreset ?? "focus-classic") : layer;
                return { ...defaults, ...layer, effect, name: effect === "vector" ? comicEffectPresetName(layer.vectorPreset ?? "focus-classic") : effect === "tone" ? "스크린톤 효과" : effect === "vignette" ? "비네트 효과" : "색상 오버레이" };
              }), selectedContentLayer.id); }}><option value="tint">색상 오버레이</option><option value="tone">스크린톤</option><option value="vignette">비네트</option><option value="vector">만화 연출 벡터</option></select></label>
              <div className="color-row single-top-gap"><ColorField label="효과색" value={selectedContentLayer.color} onChange={(color) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, color } : layer), selectedContentLayer.id)} /><Field label="강도" value={selectedContentLayer.strength * 100} min={0} max={100} onChange={(value) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, strength: value / 100 } : layer), selectedContentLayer.id)} suffix="%" /></div>
              {selectedContentLayer.effect === "vector" && <>
                <label className="field single-top-gap"><span>벡터 프리셋</span><select value={selectedContentLayer.vectorPreset ?? "focus-classic"} onChange={(event) => { const vectorPreset = event.target.value; updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, vectorPreset, name: comicEffectPresetName(vectorPreset) } : layer), selectedContentLayer.id); }}>{COMIC_EFFECT_CATEGORIES.map((category) => <optgroup key={category.id} label={category.name}>{category.presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</optgroup>)}</select></label>
                <div className="color-row single-top-gap"><ColorField label="강조색" value={selectedContentLayer.accentColor ?? "#E60012"} onChange={(accentColor) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, accentColor } : layer), selectedContentLayer.id)} /><Field label="밀도" value={selectedContentLayer.density ?? 55} min={0} max={100} onChange={(density) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, density } : layer), selectedContentLayer.id)} suffix="%" /></div>
                <div className="field-grid single-top-gap"><Field label="선 굵기" value={selectedContentLayer.thickness ?? 48} min={0} max={100} onChange={(thickness) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, thickness } : layer), selectedContentLayer.id)} suffix="%" /><Field label="확산" value={selectedContentLayer.spread ?? 55} min={0} max={100} onChange={(spread) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, spread } : layer), selectedContentLayer.id)} suffix="%" /></div>
                <div className="field-grid single-top-gap"><Field label="거칠기" value={selectedContentLayer.roughness ?? 44} min={0} max={100} onChange={(roughness) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, roughness } : layer), selectedContentLayer.id)} suffix="%" /><Field label="회전" value={selectedContentLayer.rotation ?? 0} min={-180} max={180} onChange={(rotation) => updatePanelLayers(contentLayers.map((layer) => layer.id === selectedContentLayer.id && layer.type === "effect" ? { ...layer, rotation } : layer), selectedContentLayer.id)} suffix="°" /></div>
              </>}
            </>}
            {selectedContentLayer && <button className="subtle-button" onClick={() => updatePanelLayers(contentLayers.filter((layer) => layer.id !== selectedContentLayer.id))}>선택 레이어 삭제</button>}
          </section>
          <section className="property-section">
            <h3>프레임</h3>
            <button className="shape-edit-button" onClick={onStartShapeEditing}><Sparkles size={15} /> 모양 편집 {element.shape === "custom" ? "· 사용자 지정" : ""}</button>
            {panelBackground && <label className="dialog-checkbox"><input type="checkbox" checked={panelBackground.enabled} onChange={(event) => update({ background: { ...panelBackground, enabled: event.target.checked } } as Partial<PanelElement>)} /> 컷 배경 표시</label>}
            <div className="color-row"><ColorField label="배경" value={panelBackground?.color ?? element.fill} onChange={(color) => update({ fill: color, background: { ...(panelBackground ?? { enabled: true, color, opacity: 1 }), color } } as Partial<PanelElement>)} /><ColorField label="테두리" value={element.stroke} onChange={(stroke) => update({ stroke } as Partial<PanelElement>)} /></div>
            {panelBackground && <Field label="배경 투명도" value={panelBackground.opacity * 100} min={0} max={100} onChange={(value) => update({ background: { ...panelBackground, opacity: value / 100 } } as Partial<PanelElement>)} suffix="%" />}
            <div className="field-grid single-top-gap"><Field label="선 굵기" value={element.strokeWidth} min={0} max={24} onChange={(strokeWidth) => update({ strokeWidth } as Partial<PanelElement>)} suffix="px" /><Field label="모서리" value={element.cornerRadius} min={0} max={60} onChange={(cornerRadius) => update({ cornerRadius } as Partial<PanelElement>)} suffix="px" /></div>
          </section>
          {panelEffects && <section className="property-section panel-effects">
            <h3>칸 효과</h3>
            <div className="effect-heading"><label><input type="checkbox" checked={panelEffects.blur.enabled} onChange={(event) => updateEffects({ blur: { ...panelEffects.blur, enabled: event.target.checked } })} /> 프레임 블러</label><select value={panelEffects.blur.type} onChange={(event) => updateEffects({ blur: { ...panelEffects.blur, type: event.target.value as PanelEffects["blur"]["type"] } })}><option value="outer">바깥</option><option value="inner">안쪽</option><option value="both">양쪽</option><option value="background">배경</option></select></div>
            <div className="field-grid"><Field label="반경" value={panelEffects.blur.radius} min={0} max={50} onChange={(radius) => updateEffects({ blur: { ...panelEffects.blur, radius } })} suffix="px" /><Field label="확산" value={panelEffects.blur.spread} min={0} max={50} onChange={(spread) => updateEffects({ blur: { ...panelEffects.blur, spread } })} suffix="px" /></div>
            <div className="color-row single-top-gap"><ColorField label="블러색" value={panelEffects.blur.color} onChange={(color) => updateEffects({ blur: { ...panelEffects.blur, color } })} /><Field label="투명도" value={panelEffects.blur.opacity * 100} min={0} max={100} onChange={(value) => updateEffects({ blur: { ...panelEffects.blur, opacity: value / 100 } })} suffix="%" /></div>
            <div className="effect-heading single-top-gap"><label><input type="checkbox" checked={panelEffects.shadow.enabled} onChange={(event) => updateEffects({ shadow: { ...panelEffects.shadow, enabled: event.target.checked } })} /> 그림자</label><select value={panelEffects.shadow.type} onChange={(event) => updateEffects({ shadow: { ...panelEffects.shadow, type: event.target.value as PanelEffects["shadow"]["type"] } })}><option value="soft">부드럽게</option><option value="hard">하드</option><option value="comic">만화식 오프셋</option><option value="inner">안쪽</option></select></div>
            <div className="field-grid"><Field label="X 오프셋" value={panelEffects.shadow.offsetX} min={-80} max={80} onChange={(offsetX) => updateEffects({ shadow: { ...panelEffects.shadow, offsetX } })} suffix="px" /><Field label="Y 오프셋" value={panelEffects.shadow.offsetY} min={-80} max={80} onChange={(offsetY) => updateEffects({ shadow: { ...panelEffects.shadow, offsetY } })} suffix="px" /></div>
            <div className="color-row single-top-gap"><ColorField label="그림자색" value={panelEffects.shadow.color} onChange={(color) => updateEffects({ shadow: { ...panelEffects.shadow, color } })} /><Field label="흐림" value={panelEffects.shadow.blur} min={0} max={50} onChange={(blur) => updateEffects({ shadow: { ...panelEffects.shadow, blur } })} suffix="px" /></div>
            <div className="effect-heading single-top-gap"><label><input type="checkbox" checked={panelEffects.neon.enabled} onChange={(event) => updateEffects({ neon: { ...panelEffects.neon, enabled: event.target.checked } })} /> 네온</label><select value={panelEffects.neon.animation} onChange={(event) => updateEffects({ neon: { ...panelEffects.neon, animation: event.target.value as PanelEffects["neon"]["animation"] } })}><option value="none">고정</option><option value="flicker">깜빡임</option><option value="pulse">펄스</option></select></div>
            <div className="color-row"><ColorField label="발광색" value={panelEffects.neon.color} onChange={(color) => updateEffects({ neon: { ...panelEffects.neon, color } })} /><ColorField label="중심선" value={panelEffects.neon.coreColor} onChange={(coreColor) => updateEffects({ neon: { ...panelEffects.neon, coreColor } })} /></div>
            <div className="field-grid single-top-gap"><Field label="밝기" value={panelEffects.neon.intensity * 100} min={0} max={100} onChange={(value) => updateEffects({ neon: { ...panelEffects.neon, intensity: value / 100 } })} suffix="%" /><Field label="발광" value={panelEffects.neon.blur} min={0} max={50} onChange={(blur) => updateEffects({ neon: { ...panelEffects.neon, blur } })} suffix="px" /></div>
          </section>}
        </>
      )}

      {element.type === "balloon" && (
        <>
          <section className="property-section">
            <h3>대사</h3>
            <textarea value={element.text} onChange={(event) => update({ text: event.target.value } as Partial<BalloonElement>)} rows={4} />
          </section>
          <section className="property-section">
            <h3>모양</h3>
            <select value={element.style} onChange={(event) => { const style = event.target.value as BalloonStyle; update({ style, vectorStyle: style === "custom" ? element.vectorStyle : { ...element.vectorStyle, shapeType: vectorShapeForLegacyStyle[style] } } as Partial<BalloonElement>); }}>
              <option value="dialogue">타원형 말풍선</option><option value="rounded">둥근 사각형</option><option value="cloud">구름형 말풍선</option><option value="thought">생각 말풍선</option><option value="shout">외침형 말풍선</option><option value="explosion">폭발형 말풍선</option><option value="whisper">속삭임 점선</option><option value="narration">내레이션 박스</option><option value="machine">기계음 말풍선</option><option value="custom">사용자 말풍선</option>
            </select>
            {element.style === "custom" && <button className="upload-wide single-top-gap" onClick={uploadCustomBubble}><Upload size={16} /> SVG 또는 PNG 불러오기</button>}
            <div className="color-row single-top-gap"><ColorField label="배경" value={element.fill} onChange={(fill) => updateVectorBubble({ fillColor: fill })} /><ColorField label="테두리" value={element.stroke} onChange={(stroke) => updateVectorBubble({ strokeColor: stroke })} /></div>
            <div className="field-grid single-top-gap"><Field label="선 굵기" value={element.strokeWidth} min={0} max={20} onChange={(strokeWidth) => updateVectorBubble({ strokeWidth })} suffix="px" /><Field label="모서리" value={element.cornerRadius ?? 18} min={0} max={70} onChange={(cornerRadius) => { update({ cornerRadius, vectorStyle: { ...element.vectorStyle, bubbleRoundness: Math.max(0, Math.min(1, cornerRadius / 70)) } } as Partial<BalloonElement>); }} suffix="px" /></div>
          </section>
          {vectorBubble && <section className="property-section">
            <h3>벡터 테두리 · 효과</h3>
            <label className="field"><span>테두리 스타일</span><select value={String(vectorBubble.strokeStyle)} onChange={(event) => updateVectorBubble({ strokeStyle: event.target.value })}><option value="solid">실선</option><option value="dotted">점선</option><option value="dashed">대시</option><option value="double">이중선</option><option value="handDrawn">손그림</option><option value="blur">블러 선</option><option value="neon">네온 선</option><option value="none">테두리 없음</option></select></label>
            <div className="field-grid single-top-gap"><Field label="채우기" value={Number(vectorBubble.fillOpacity) * 100} min={0} max={100} onChange={(fillOpacity) => updateVectorBubble({ fillOpacity: fillOpacity / 100 })} suffix="%" /><Field label="테두리" value={Number(vectorBubble.strokeOpacity) * 100} min={0} max={100} onChange={(strokeOpacity) => updateVectorBubble({ strokeOpacity: strokeOpacity / 100 })} suffix="%" /></div>
            {(vectorBubble.strokeStyle === "dashed" || vectorBubble.strokeStyle === "dotted") && <div className="field-grid single-top-gap"><Field label="대시 길이" value={Number(vectorBubble.dashLength)} min={.1} max={30} step={.1} onChange={(dashLength) => updateVectorBubble({ dashLength })} suffix="×" /><Field label="대시 간격" value={Number(vectorBubble.dashGap)} min={.1} max={30} step={.1} onChange={(dashGap) => updateVectorBubble({ dashGap })} suffix="×" /></div>}
            <label className="dialog-checkbox"><input type="checkbox" checked={Boolean(vectorBubble.shadowEnabled)} onChange={(event) => updateVectorBubble({ shadowEnabled: event.target.checked })} /> 그림자</label>
            {vectorBubble.shadowEnabled && <div className="field-grid"><Field label="X 오프셋" value={Number(vectorBubble.shadowOffsetX)} min={-60} max={60} onChange={(shadowOffsetX) => updateVectorBubble({ shadowOffsetX })} suffix="px" /><Field label="Y 오프셋" value={Number(vectorBubble.shadowOffsetY)} min={-60} max={60} onChange={(shadowOffsetY) => updateVectorBubble({ shadowOffsetY })} suffix="px" /></div>}
            <label className="dialog-checkbox single-top-gap"><input type="checkbox" checked={Boolean(vectorBubble.neonEnabled)} onChange={(event) => updateVectorBubble({ neonEnabled: event.target.checked })} /> 네온 효과</label>
            <label className="dialog-checkbox"><input type="checkbox" checked={Boolean(vectorBubble.blurEnabled)} onChange={(event) => updateVectorBubble({ blurEnabled: event.target.checked })} /> 블러 효과</label>
            {(vectorBubble.shapeType === "burst" || vectorBubble.shapeType === "scream") && <div className="field-grid single-top-gap"><Field label="가시 수" value={Number(vectorBubble.burstPointCount)} min={4} max={40} onChange={(burstPointCount) => updateVectorBubble({ burstPointCount: Math.round(burstPointCount) })} suffix="개" /><button className="subtle-button" onClick={() => updateVectorBubble({ burstSeed: Math.floor(Math.random() * 1_000_000_000) })}>불규칙 모양 다시 생성</button></div>}
          </section>}
          <section className="property-section">
            <h3>꼬리 · 360°</h3>
            <div className="field-grid"><Field label="끝 X" value={element.tailX} onChange={(tailX) => update({ tailX } as Partial<BalloonElement>)} suffix="px" /><Field label="끝 Y" value={element.tailY} onChange={(tailY) => update({ tailY } as Partial<BalloonElement>)} suffix="px" /><Field label="뿌리 X" value={element.tailBaseX ?? element.width * .62} onChange={(tailBaseX) => update({ tailBaseX } as Partial<BalloonElement>)} suffix="px" /><Field label="뿌리 Y" value={element.tailBaseY ?? element.height * .92} onChange={(tailBaseY) => update({ tailBaseY } as Partial<BalloonElement>)} suffix="px" /></div>
            <div className="field-grid single-top-gap"><Field label="시작 폭" value={element.tailWidth ?? 36} min={4} max={140} onChange={(tailWidth) => update({ tailWidth } as Partial<BalloonElement>)} suffix="px" /><Field label="끝 폭" value={element.tailTipWidth ?? 1} min={0} max={80} onChange={(tailTipWidth) => update({ tailTipWidth } as Partial<BalloonElement>)} suffix="px" /></div>
            <div className="field-grid single-top-gap"><Field label="휘어짐" value={element.tailCurve ?? 0} min={-120} max={120} onChange={(tailCurve) => update({ tailCurve } as Partial<BalloonElement>)} suffix="px" /></div>
          </section>
          <section className="property-section">
            <h3>글자</h3>
            <div className="field-grid"><Field label="글자 크기" value={element.fontSize} min={8} max={120} onChange={(fontSize) => update({ fontSize } as Partial<BalloonElement>)} suffix="px" /><ColorField label="색상" value={element.color} onChange={(color) => update({ color } as Partial<BalloonElement>)} /></div>
            <FontPicker fonts={fonts} fontId={element.fontId} fontFamily={element.fontFamily} onChange={(font) => update({ fontId: font.fontId, fontFamily: font.fontFamily } as Partial<BalloonElement>)} />
            <div className="field-grid single-top-gap"><Field label="자간" value={element.letterSpacing ?? 0} min={-10} max={30} onChange={(letterSpacing) => update({ letterSpacing } as Partial<BalloonElement>)} suffix="px" /><Field label="줄 간격" value={element.lineHeight ?? 1.25} min={.7} max={3} step={.05} onChange={(lineHeight) => update({ lineHeight } as Partial<BalloonElement>)} /></div>
            <div className="field-grid single-top-gap"><Field label="내부 여백" value={element.padding ?? 18} min={0} max={80} onChange={(padding) => update({ padding } as Partial<BalloonElement>)} suffix="px" /><label className="field"><span>정렬</span><select value={element.textAlign ?? "center"} onChange={(event) => update({ textAlign: event.target.value as BalloonElement["textAlign"] } as Partial<BalloonElement>)}><option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option></select></label></div>
          </section>
        </>
      )}

      {(element.type === "text" || element.type === "sfx") && (
        <>
          <section className="property-section">
            <h3>{element.type === "sfx" ? "효과음" : "텍스트"}</h3>
            <textarea value={element.text} onChange={(event) => update({ text: event.target.value } as Partial<TextElement>)} rows={3} />
          </section>
          <section className="property-section">
            <h3>글자 스타일</h3>
            <div className="field-grid"><Field label="글자 크기" value={element.fontSize} min={8} max={150} onChange={(fontSize) => update({ fontSize } as Partial<TextElement>)} suffix="px" /><ColorField label="색상" value={element.color} onChange={(color) => { if (element.type === "sfx") { const style = normalizeSfxStyle(element.sfxStyle, element.color); update({ color, sfxStyle: { ...style, fill: { ...style.fill, color } } } as Partial<TextElement>); } else update({ color } as Partial<TextElement>); }} /></div>
            <FontPicker fonts={fonts} fontId={element.fontId} fontFamily={element.fontFamily} onChange={(font) => update({ fontId: font.fontId, fontFamily: font.fontFamily, fontVectorData: element.type === "sfx" ? font.fontData : undefined } as Partial<TextElement>)} />
            <div className="field-grid single-top-gap"><Field label="자간" value={element.letterSpacing ?? 0} min={-10} max={30} onChange={(letterSpacing) => update({ letterSpacing } as Partial<TextElement>)} suffix="px" /><Field label="줄 간격" value={element.lineHeight ?? 1.05} min={.7} max={3} step={.05} onChange={(lineHeight) => update({ lineHeight } as Partial<TextElement>)} /></div>
            <select className="single-top-gap" value={element.fontStyle} onChange={(event) => update({ fontStyle: event.target.value } as Partial<TextElement>)}><option value="normal">보통</option><option value="bold">굵게</option><option value="italic">기울임</option><option value="bold italic">굵게 기울임</option></select>
          </section>
          {element.type === "sfx" && sfxStyle && <>
            <section className="property-section sfx-style-section">
              <h3>효과음 프리셋</h3>
              <label className="field"><span>스타일</span><select value={sfxStyle.preset} onChange={(event) => { const next = applySfxPreset(event.target.value, element.color); update({ color: next.fill.color, sfxStyle: next } as Partial<TextElement>); }}>{SFX_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}</select></label>
              <div className="field-grid single-top-gap"><label className="field"><span>채우기</span><select value={sfxStyle.fill.type} onChange={(event) => updateSfxStyle({ fill: { ...sfxStyle.fill, type: event.target.value as SfxStyle["fill"]["type"] } })}><option value="solid">단색</option><option value="gradient">그라데이션</option></select></label><Field label="그라데이션 각도" value={sfxStyle.fill.angle} min={0} max={360} onChange={(angle) => updateSfxStyle({ fill: { ...sfxStyle.fill, angle } })} suffix="°" /></div>
              <div className="color-row single-top-gap">{sfxStyle.fill.type === "gradient" ? <><ColorField label="시작색" value={sfxStyle.fill.from} onChange={(from) => updateSfxStyle({ fill: { ...sfxStyle.fill, from } })} /><ColorField label="끝색" value={sfxStyle.fill.to} onChange={(to) => updateSfxStyle({ fill: { ...sfxStyle.fill, to } })} /></> : <ColorField label="채우기 색" value={sfxStyle.fill.color} onChange={(color) => update({ color, sfxStyle: { ...sfxStyle, fill: { ...sfxStyle.fill, color } } } as Partial<TextElement>)} />}</div>
            </section>
            <section className="property-section sfx-style-section">
              <h3>외곽선 레이어 <button className="mini-inline-button" onClick={() => updateSfxStyle({ strokes: [...sfxStyle.strokes, { id: uid(), enabled: true, color: "#FFFFFF", width: 4, opacity: 1, align: "outside", join: "round", cap: "round", miterLimit: 4, offsetX: 0, offsetY: 0 }] })}>+ 추가</button></h3>
              <div className="sfx-layer-list">{sfxStyle.strokes.length ? sfxStyle.strokes.map((stroke, index) => <div className="sfx-layer-row" key={stroke.id}><label><input type="checkbox" checked={stroke.enabled} onChange={(event) => updateSfxStyle({ strokes: sfxStyle.strokes.map((item) => item.id === stroke.id ? { ...item, enabled: event.target.checked } : item) })} /> 외곽선 {index + 1}</label><ColorField label="색" value={stroke.color} onChange={(color) => updateSfxStyle({ strokes: sfxStyle.strokes.map((item) => item.id === stroke.id ? { ...item, color } : item) })} /><Field label="두께" value={stroke.width} min={0} max={60} step={.5} onChange={(width) => updateSfxStyle({ strokes: sfxStyle.strokes.map((item) => item.id === stroke.id ? { ...item, width } : item) })} suffix="px" /><button className="icon-button danger" onClick={() => updateSfxStyle({ strokes: sfxStyle.strokes.filter((item) => item.id !== stroke.id) })} title="외곽선 삭제"><X size={14} /></button></div>) : <p className="hierarchy-note">외곽선이 없습니다.</p>}</div>
            </section>
            <section className="property-section sfx-style-section">
              <h3>그림자 레이어 <button className="mini-inline-button" onClick={() => updateSfxStyle({ shadows: [...sfxStyle.shadows, { id: uid(), enabled: true, type: "hard", color: "#171923", opacity: .8, offsetX: 9, offsetY: 10, blur: 10, angle: 30, distance: 100, steps: 18, fade: true }] })}>+ 추가</button></h3>
              <div className="sfx-layer-list">{sfxStyle.shadows.length ? sfxStyle.shadows.map((shadow, index) => <div className="sfx-layer-row sfx-shadow-row" key={shadow.id}><label><input type="checkbox" checked={shadow.enabled} onChange={(event) => updateSfxStyle({ shadows: sfxStyle.shadows.map((item) => item.id === shadow.id ? { ...item, enabled: event.target.checked } : item) })} /> 그림자 {index + 1}</label><select value={shadow.type} onChange={(event) => updateSfxStyle({ shadows: sfxStyle.shadows.map((item) => item.id === shadow.id ? { ...item, type: event.target.value as SfxStyle["shadows"][number]["type"] } : item) })}><option value="hard">하드</option><option value="soft">소프트</option><option value="long">긴 그림자</option></select><ColorField label="색" value={shadow.color} onChange={(color) => updateSfxStyle({ shadows: sfxStyle.shadows.map((item) => item.id === shadow.id ? { ...item, color } : item) })} /><Field label={shadow.type === "long" ? "길이" : "X"} value={shadow.type === "long" ? shadow.distance : shadow.offsetX} min={shadow.type === "long" ? 0 : -120} max={shadow.type === "long" ? 400 : 120} onChange={(value) => updateSfxStyle({ shadows: sfxStyle.shadows.map((item) => item.id === shadow.id ? shadow.type === "long" ? { ...item, distance: value } : { ...item, offsetX: value } : item) })} suffix="px" /><Field label={shadow.type === "long" ? "각도" : "Y"} value={shadow.type === "long" ? shadow.angle : shadow.offsetY} min={shadow.type === "long" ? 0 : -120} max={shadow.type === "long" ? 360 : 120} onChange={(value) => updateSfxStyle({ shadows: sfxStyle.shadows.map((item) => item.id === shadow.id ? shadow.type === "long" ? { ...item, angle: value } : { ...item, offsetY: value } : item) })} suffix={shadow.type === "long" ? "°" : "px"} /><button className="icon-button danger" onClick={() => updateSfxStyle({ shadows: sfxStyle.shadows.filter((item) => item.id !== shadow.id) })} title="그림자 삭제"><X size={14} /></button></div>) : <p className="hierarchy-note">그림자가 없습니다.</p>}</div>
            </section>
            <section className="property-section sfx-style-section">
              <h3>입체 · 발광</h3>
              <div className="effect-heading"><label><input type="checkbox" checked={sfxStyle.extrude.enabled} onChange={(event) => updateSfxStyle({ extrude: { ...sfxStyle.extrude, enabled: event.target.checked } })} /> 3D 입체</label><ColorField label="측면색" value={sfxStyle.extrude.color} onChange={(color) => updateSfxStyle({ extrude: { ...sfxStyle.extrude, color } })} /></div>
              <div className="field-grid single-top-gap"><Field label="깊이" value={sfxStyle.extrude.depth} min={0} max={80} onChange={(depth) => updateSfxStyle({ extrude: { ...sfxStyle.extrude, depth } })} suffix="px" /><Field label="방향" value={sfxStyle.extrude.angle} min={0} max={360} onChange={(angle) => updateSfxStyle({ extrude: { ...sfxStyle.extrude, angle } })} suffix="°" /></div>
              <div className="effect-heading single-top-gap"><label><input type="checkbox" checked={sfxStyle.glow.enabled} onChange={(event) => updateSfxStyle({ glow: { ...sfxStyle.glow, enabled: event.target.checked } })} /> 외부 발광</label><ColorField label="발광색" value={sfxStyle.glow.color} onChange={(color) => updateSfxStyle({ glow: { ...sfxStyle.glow, color } })} /></div>
              <div className="field-grid single-top-gap"><Field label="발광" value={sfxStyle.glow.blur} min={0} max={80} onChange={(blur) => updateSfxStyle({ glow: { ...sfxStyle.glow, blur } })} suffix="px" /><Field label="강도" value={sfxStyle.glow.intensity * 100} min={0} max={200} onChange={(intensity) => updateSfxStyle({ glow: { ...sfxStyle.glow, intensity: intensity / 100 } })} suffix="%" /></div>
              <div className="effect-heading single-top-gap"><label><input type="checkbox" checked={sfxStyle.neon.enabled} onChange={(event) => updateSfxStyle({ neon: { ...sfxStyle.neon, enabled: event.target.checked } })} /> 네온</label><ColorField label="네온색" value={sfxStyle.neon.color} onChange={(color) => updateSfxStyle({ neon: { ...sfxStyle.neon, color } })} /></div>
              <div className="effect-heading single-top-gap"><label><input type="checkbox" checked={sfxStyle.innerShadow.enabled} onChange={(event) => updateSfxStyle({ innerShadow: { ...sfxStyle.innerShadow, enabled: event.target.checked } })} /> 내부 그림자</label><ColorField label="그림자색" value={sfxStyle.innerShadow.color} onChange={(color) => updateSfxStyle({ innerShadow: { ...sfxStyle.innerShadow, color } })} /></div>
              <div className="field-grid single-top-gap"><Field label="X 오프셋" value={sfxStyle.innerShadow.offsetX} min={-40} max={40} onChange={(offsetX) => updateSfxStyle({ innerShadow: { ...sfxStyle.innerShadow, offsetX } })} suffix="px" /><Field label="Y 오프셋" value={sfxStyle.innerShadow.offsetY} min={-40} max={40} onChange={(offsetY) => updateSfxStyle({ innerShadow: { ...sfxStyle.innerShadow, offsetY } })} suffix="px" /></div>
            </section>
            <section className="property-section sfx-style-section">
              <h3>곡선 · 변형</h3>
              <div className="field-grid"><label className="field"><span>곡선</span><select value={sfxStyle.curve.mode} onChange={(event) => updateSfxStyle({ curve: { ...sfxStyle.curve, mode: event.target.value as SfxStyle["curve"]["mode"] } })}><option value="none">없음</option><option value="arc-up">위 아치</option><option value="arc-down">아래 아치</option><option value="wave">물결</option><option value="zigzag">지그재그</option></select></label><Field label="곡률" value={sfxStyle.curve.amount * 100} min={0} max={200} onChange={(amount) => updateSfxStyle({ curve: { ...sfxStyle.curve, amount: amount / 100 } })} suffix="%" /></div>
              <div className="field-grid single-top-gap"><Field label="가로 배율" value={sfxStyle.transform.scaleX * 100} min={30} max={300} onChange={(scaleX) => updateSfxStyle({ transform: { ...sfxStyle.transform, scaleX: scaleX / 100 } })} suffix="%" /><Field label="세로 배율" value={sfxStyle.transform.scaleY * 100} min={30} max={300} onChange={(scaleY) => updateSfxStyle({ transform: { ...sfxStyle.transform, scaleY: scaleY / 100 } })} suffix="%" /></div>
              <div className="field-grid single-top-gap"><Field label="기울기 X" value={sfxStyle.transform.skewX} min={-60} max={60} onChange={(skewX) => updateSfxStyle({ transform: { ...sfxStyle.transform, skewX } })} suffix="°" /><Field label="기울기 Y" value={sfxStyle.transform.skewY} min={-60} max={60} onChange={(skewY) => updateSfxStyle({ transform: { ...sfxStyle.transform, skewY } })} suffix="°" /></div>
              <button className="subtle-button single-top-gap" onClick={() => update({ sfxStyle: createSfxStyle("battle", element.color) } as Partial<TextElement>)}>효과음 스타일 초기화</button>
            </section>
          </>}
          {element.type === "sfx" && <SfxFullControls
            element={element}
            onUpdate={(patch) => update(patch as Partial<TextElement>)}
            onApplyPreset={(preset) => {
              const next = applySfxPreset(preset, element.color);
              const presetInfo = SFX_PRESETS.find((item) => item.id === preset);
              const font = presetInfo ? getSfxPreset(preset) : undefined;
              update({ color: next.fill.color, sfxStyle: { ...next, vector: { enabled: false } }, fontId: font?.fontId ?? element.fontId, fontFamily: font?.fontFamily ?? element.fontFamily, fontVectorData: undefined } as Partial<TextElement>);
            }}
          />}
        </>
      )}
    </aside>
  );
}

function ProjectDialog({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (name: string, settings: ProjectCanvasSettings, pageCount: number) => void;
}) {
  const [name, setName] = useState("새 만화 프로젝트");
  const [projectType, setProjectType] = useState("웹툰");
  const [ratioText, setRatioText] = useState("9:16");
  const [width, setWidth] = useState(900);
  const [height, setHeight] = useState(1600);
  const [unit, setUnit] = useState<"px" | "mm">("px");
  const [dpi, setDpi] = useState(300);
  const [locked, setLocked] = useState(true);
  const [pageCount, setPageCount] = useState(1);
  const [backgroundColor, setBackgroundColor] = useState("#FFFFFF");
  const [transparentBackground, setTransparentBackground] = useState(false);
  const presets: Record<string, [number, number, number, number]> = { "1:1": [1, 1, 1200, 1200], "4:3": [4, 3, 1600, 1200], "3:4": [3, 4, 1200, 1600], "16:9": [16, 9, 1920, 1080], "9:16": [9, 16, 900, 1600], "A4 세로": [210, 297, 2480, 3508], "A4 가로": [297, 210, 3508, 2480], "웹툰 기본형": [9, 16, 900, 1600] };
  const ratio = useMemo(() => {
    const match = ratioText.replace(/\s/g, "").match(/^(\d+(?:\.\d+)?)[:x×](\d+(?:\.\d+)?)(?:px)?$/i);
    return match ? { width: Number(match[1]), height: Number(match[2]) } : { width: width, height: height };
  }, [height, ratioText, width]);
  const setPreset = (preset: string) => {
    const [rw, rh, nextWidth, nextHeight] = presets[preset];
    setRatioText(`${rw}:${rh}`); setWidth(nextWidth); setHeight(nextHeight); setProjectType(preset === "웹툰 기본형" ? "웹툰" : "사용자 지정");
  };
  const changeWidth = (value: number) => { const next = sanitizeDimension(value, width); setWidth(next); if (locked && ratio.width > 0) setHeight(sanitizeDimension(next * ratio.height / ratio.width, height)); else setRatioText(`${next}:${height}`); };
  const changeHeight = (value: number) => { const next = sanitizeDimension(value, height); setHeight(next); if (locked && ratio.height > 0) setWidth(sanitizeDimension(next * ratio.width / ratio.height, width)); else setRatioText(`${width}:${next}`); };
  const applyRatioText = (value: string) => {
    setRatioText(value);
    const match = value.replace(/\s/g, "").match(/^(\d+(?:\.\d+)?)[:x×](\d+(?:\.\d+)?)(?:px)?$/i);
    if (!match) return;
    const rw = Number(match[1]); const rh = Number(match[2]);
    if (rw > 0 && rh > 0 && rw <= 32767 && rh <= 32767) setHeight(sanitizeDimension(width * rh / rw, height));
  };
  const create = () => {
    const pixelsPerUnit = unit === "mm" ? dpi / 25.4 : 1;
    const canvasWidth = sanitizeDimension(width * pixelsPerUnit, 900);
    const canvasHeight = sanitizeDimension(height * pixelsPerUnit, 1600);
    onCreate(name.trim() || "새 만화 프로젝트", { aspectRatioWidth: ratio.width, aspectRatioHeight: ratio.height, canvasWidth, canvasHeight, unit, dpi: sanitizeDimension(dpi, 300), transparentBackground, backgroundColor }, Math.max(1, Math.min(100, Math.round(pageCount) || 1)));
  };
  return (
    <div className="modal-backdrop">
      <div className="dialog project-dialog">
        <div className="dialog-heading"><div><span className="eyebrow">NEW PROJECT</span><h2>새 프로젝트</h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>
        <label className="dialog-label">프로젝트 이름<input value={name} onChange={(event) => setName(event.target.value)} autoFocus /></label>
        <label className="dialog-label">작업 유형<select value={projectType} onChange={(event) => setProjectType(event.target.value)}><option>만화 페이지</option><option>웹툰</option><option>사용자 지정</option></select></label>
        <p className="dialog-label">비율 프리셋</p>
        <div className="ratio-preset-grid">{Object.keys(presets).map((preset) => <button key={preset} onClick={() => setPreset(preset)} className="preset-card"><strong>{preset}</strong><span>{presets[preset][2]} × {presets[preset][3]}px</span></button>)}</div>
        <div className="field-grid dialog-fields"><label className="dialog-label">가로 비율<input value={ratioText.split(/[:x×]/)[0] ?? ""} onChange={(event) => applyRatioText(`${event.target.value}:${ratio.height}`)} /></label><label className="dialog-label">세로 비율<input value={ratioText.split(/[:x×]/)[1] ?? ""} onChange={(event) => applyRatioText(`${ratio.width}:${event.target.value}`)} /></label></div>
        <label className="dialog-label">직접 비율 또는 크기 (예: 1:2, 900 × 1800px)<input value={ratioText} onChange={(event) => applyRatioText(event.target.value)} /></label>
        <div className="field-grid dialog-fields"><label className="dialog-label">실제 출력 너비<input type="number" min="1" max="32767" value={width} onChange={(event) => changeWidth(Number(event.target.value))} /></label><label className="dialog-label">실제 출력 높이<input type="number" min="1" max="32767" value={height} onChange={(event) => changeHeight(Number(event.target.value))} /></label></div>
        <div className="dialog-inline"><label><input type="checkbox" checked={locked} onChange={(event) => setLocked(event.target.checked)} /> <LockKeyhole size={13} /> 비율 잠금</label><label>단위 <select value={unit} onChange={(event) => setUnit(event.target.value as "px" | "mm")}><option value="px">px</option><option value="mm">mm</option></select></label><label>DPI <input type="number" min="36" max="1200" value={dpi} onChange={(event) => setDpi(Number(event.target.value))} /></label></div>
        <div className="field-grid dialog-fields"><label className="dialog-label">기본 페이지 수<input type="number" min="1" max="100" value={pageCount} onChange={(event) => setPageCount(Number(event.target.value))} /></label><label className="dialog-label">배경색<input type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} /></label></div>
        <label className="dialog-checkbox"><input type="checkbox" checked={transparentBackground} onChange={(event) => setTransparentBackground(event.target.checked)} /> 투명 배경</label>
        <p className="export-note">생성 결과: {Math.round(width * (unit === "mm" ? dpi / 25.4 : 1))} × {Math.round(height * (unit === "mm" ? dpi / 25.4 : 1))}px · {ratioLabel(ratio.width, ratio.height)}</p>
        <div className="dialog-footer"><button className="subtle-button" onClick={onClose}>취소</button><button className="primary-button" onClick={create}>프로젝트 생성</button></div>
      </div>
    </div>
  );
}

function ExportDialog({
  onClose,
  onExport,
  page,
  warnings,
}: {
  onClose: () => void;
  onExport: (options: SinglePageExportOptions) => void;
  page: Page;
  warnings: string[];
}) {
  const [format, setFormat] = useState<"png" | "jpeg" | "webp">("png");
  const [targetWidth, setTargetWidth] = useState(page.width);
  const [targetHeight, setTargetHeight] = useState(page.height);
  const [supersamplingScale, setSupersamplingScale] = useState<1 | 2 | 3 | 4>(2);
  const [quality, setQuality] = useState(.96);
  const [backgroundMode, setBackgroundMode] = useState<ExportBackgroundMode>("page-background");
  const [backgroundColor, setBackgroundColor] = useState(pageBackground(page));
  const highWidth = Math.round(targetWidth * supersamplingScale);
  const highHeight = Math.round(targetHeight * supersamplingScale);
  const estimatedMemory = Math.ceil(highWidth * highHeight * 4 * 2 / (1024 * 1024));
  const setWidth = (value: number) => { const width = sanitizeDimension(value, page.width); setTargetWidth(width); setTargetHeight(Math.max(1, Math.round(width * page.height / page.width))); };
  const setHeight = (value: number) => { const height = sanitizeDimension(value, page.height); setTargetHeight(height); setTargetWidth(Math.max(1, Math.round(height * page.width / page.height))); };
  const changeFormat = (value: "png" | "jpeg" | "webp") => { setFormat(value); if (value === "jpeg" && backgroundMode === "transparent") setBackgroundMode("solid-color"); };
  return (
    <div className="modal-backdrop">
      <div className="dialog export-dialog">
        <div className="dialog-heading"><div><span className="eyebrow">EXPORT</span><h2>이미지로 내보내기</h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>
        <div className="export-preview-card"><FileImage size={25} /><div><strong>최종 파일</strong><span>{targetWidth} × {targetHeight}px · 임시 렌더링 {highWidth} × {highHeight}px · 약 {estimatedMemory}MB</span></div></div>
        <div className="field-grid dialog-fields"><label className="dialog-label">최종 너비<input type="number" min="1" max="32767" value={targetWidth} onChange={(event) => setWidth(Number(event.target.value))} /></label><label className="dialog-label">최종 높이<input type="number" min="1" max="32767" value={targetHeight} onChange={(event) => setHeight(Number(event.target.value))} /></label></div>
        <label className="dialog-label">파일 형식<select value={format} onChange={(event) => changeFormat(event.target.value as "png" | "jpeg" | "webp")}><option value="png">PNG · 무손실</option><option value="jpeg">JPG · 고품질</option><option value="webp">WebP · 고품질·알파 지원</option></select></label>
        <p className="dialog-label">고화질 렌더링 배율</p>
        <div className="scale-options">{([1, 2, 3, 4] as const).map((value) => <button onClick={() => setSupersamplingScale(value)} className={supersamplingScale === value ? "selected" : ""} key={value}>{value}배</button>)}</div>
        <p className="export-note">{supersamplingScale === 1 ? "빠른 내보내기: 추가 고해상도 렌더링을 사용하지 않습니다." : supersamplingScale === 2 ? "일반 고화질: 대부분의 작업에 권장합니다." : supersamplingScale === 3 ? "텍스트와 선이 많은 만화 페이지에 적합합니다." : "최고 품질: 큰 이미지에서는 메모리를 많이 사용합니다."}</p>
        {format !== "png" && <label className="dialog-label">품질 {(quality * 100).toFixed(0)}%<input type="range" min="0.95" max="1" step="0.01" value={quality} onChange={(event) => setQuality(Number(event.target.value))} /></label>}
        <label className="dialog-label">배경 합성<select value={backgroundMode} onChange={(event) => setBackgroundMode(event.target.value as ExportBackgroundMode)} disabled={format === "jpeg"}><option value="transparent">투명 배경</option><option value="page-background">페이지 배경</option><option value="solid-color">단색 배경</option></select></label>
        {(backgroundMode === "solid-color" || format === "jpeg") && <label className="dialog-label">배경색<input type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} /></label>}
        {format === "jpeg" && <p className="quality-warning">JPEG는 투명 배경을 지원하지 않습니다. PNG 또는 WebP를 선택하면 알파 채널을 유지할 수 있습니다.</p>}
        {warnings.slice(0, 2).map((warning) => <p className="quality-warning" key={warning}>{warning}</p>)}
        <p className="export-note">선택선과 편집 가이드는 포함되지 않습니다. 원본 이미지와 벡터 요소를 임시 고해상도 Canvas에 다시 그린 뒤 고품질로 축소합니다.</p>
        <div className="dialog-footer"><button className="subtle-button" onClick={onClose}>취소</button><button className="primary-button" onClick={() => onExport({ targetWidth, targetHeight, supersamplingScale, format, quality, backgroundMode: format === "jpeg" ? "solid-color" : backgroundMode, backgroundColor })}><Download size={16} /> 내보내기</button></div>
      </div>
    </div>
  );
}

function WebtoonExportDialog({
  pages,
  settings,
  assets,
  fonts,
  onClose,
  onExport,
}: {
  pages: Page[];
  settings: WebtoonExportSettings;
  assets: Asset[];
  fonts: FontMetadata[];
  onClose: () => void;
  onExport: (settings: WebtoonExportSettings) => void;
}) {
  const [draft, setDraft] = useState<WebtoonExportSettings>({ ...settings, selectedPageIds: settings.selectedPageIds.length ? settings.selectedPageIds : pages.map((page) => page.id) });
  const selectedPages = pages.filter((page) => draft.selectedPageIds.includes(page.id));
  const plan = buildWebtoonPlan(pages, draft);
  const warnings = [...getResolutionWarnings(pages, assets, draft), ...getFontWarnings(selectedPages, fonts)];
  const reorder = (id: string, delta: number) => {
    const ordered = pages.filter((page) => draft.selectedPageIds.includes(page.id)).map((page) => page.id);
    const index = ordered.indexOf(id); const target = Math.max(0, Math.min(ordered.length - 1, index + delta));
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    setDraft((current) => ({ ...current, selectedPageIds: ordered }));
  };
  return <div className="modal-backdrop"><div className="dialog webtoon-export-dialog">
    <div className="dialog-heading"><div><span className="eyebrow">WEBTOON EXPORT</span><h2>웹툰으로 내보내기</h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>
    <div className="webtoon-page-list"><div className="dialog-label">포함 페이지 <button className="text-button" onClick={() => setDraft((current) => ({ ...current, selectedPageIds: pages.map((page) => page.id) }))}>전체 선택</button></div>{pages.map((page, index) => <div className="webtoon-page-row" key={page.id}><input type="checkbox" checked={draft.selectedPageIds.includes(page.id)} onChange={(event) => setDraft((current) => ({ ...current, selectedPageIds: event.target.checked ? [...current.selectedPageIds, page.id] : current.selectedPageIds.filter((id) => id !== page.id) }))} /><GripVertical size={14} /><span>{page.name} · {page.width}×{page.height}</span><button onClick={() => reorder(page.id, -1)} disabled={!draft.selectedPageIds.includes(page.id) || index === 0}>↑</button><button onClick={() => reorder(page.id, 1)} disabled={!draft.selectedPageIds.includes(page.id) || index === pages.length - 1}>↓</button></div>)}</div>
    <div className="field-grid dialog-fields"><label className="dialog-label">출력 너비 방식<select value={draft.widthMode} onChange={(event) => setDraft((current) => ({ ...current, widthMode: event.target.value as WebtoonExportSettings["widthMode"] }))}><option value="first-page">첫 번째 페이지 너비</option><option value="largest-page">가장 넓은 페이지</option><option value="smallest-page">가장 좁은 페이지</option><option value="custom">사용자 지정</option><option value="original">페이지 원본 크기 유지</option></select></label><label className="dialog-label">사용자 지정 너비<input disabled={draft.widthMode !== "custom"} type="number" min="1" max="32767" value={draft.customWidth ?? pages[0]?.width ?? 900} onChange={(event) => setDraft((current) => ({ ...current, customWidth: Number(event.target.value) }))} /></label></div>
    <div className="field-grid dialog-fields"><label className="dialog-label">페이지 사이 간격<input type="number" min="0" max="2000" value={draft.pageGap} onChange={(event) => setDraft((current) => ({ ...current, pageGap: Math.max(0, Number(event.target.value)) }))} /></label><label className="dialog-label">간격 배경색<input type="color" value={draft.gapColor} onChange={(event) => setDraft((current) => ({ ...current, gapColor: event.target.value }))} /></label></div>
    <div className="field-grid dialog-fields"><label className="dialog-label">확대·축소 배율<input type="number" min="0.1" max="8" step="0.1" value={draft.scale} onChange={(event) => setDraft((current) => ({ ...current, scale: Math.max(.1, Math.min(8, Number(event.target.value))) }))} /></label><label className="dialog-label">출력 형식<select value={draft.format} onChange={(event) => setDraft((current) => ({ ...current, format: event.target.value as WebtoonExportSettings["format"] }))}><option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option></select></label></div>
    <p className="dialog-label">고화질 렌더링 배율</p><div className="scale-options">{([1, 2, 3, 4] as const).map((value) => <button key={value} className={(draft.supersamplingScale ?? 2) === value ? "selected" : ""} onClick={() => setDraft((current) => ({ ...current, supersamplingScale: value }))}>{value}배</button>)}</div>
    {draft.format !== "png" && <label className="dialog-label">품질 {(draft.quality * 100).toFixed(0)}%<input type="range" min="0.95" max="1" step=".01" value={draft.quality} onChange={(event) => setDraft((current) => ({ ...current, quality: Number(event.target.value) }))} /></label>}
    <div className="dialog-inline"><label><input type="checkbox" checked={draft.transparentBackground} onChange={(event) => setDraft((current) => ({ ...current, transparentBackground: event.target.checked }))} /> 투명 배경</label><label><input type="checkbox" checked={draft.autoSplit} onChange={(event) => setDraft((current) => ({ ...current, autoSplit: event.target.checked }))} /> 긴 이미지 자동 분할</label></div>
    {draft.format === "jpeg" && draft.transparentBackground && <p className="quality-warning">JPEG는 투명도를 지원하지 않으므로 내보낼 때 간격 배경색으로 합성됩니다. PNG 또는 WebP를 선택하면 알파 채널을 유지합니다.</p>}
    {draft.autoSplit && <div className="dialog-inline"><label>최대 높이 <input type="number" min="1024" max="32767" value={draft.maxSegmentHeight} onChange={(event) => setDraft((current) => ({ ...current, maxSegmentHeight: sanitizeDimension(Number(event.target.value), 16000) }))} /></label><label><input type="checkbox" checked={draft.preferPageBoundary} onChange={(event) => setDraft((current) => ({ ...current, preferPageBoundary: event.target.checked }))} /> 페이지 경계 우선</label></div>}
    <div className="export-preview-card"><FileImage size={24} /><div><strong>예상 출력: {Math.round(plan.width)} × {Math.round(plan.height)}px</strong><span>포함 {selectedPages.length}페이지 · 단순 페이지 비율 {ratioLabel(plan.width, plan.pages.reduce((sum, item) => sum + item.height, 0) || 1)} · 실제 출력 비율 {ratioLabel(plan.width, plan.height)} · 예상 파일 {draft.autoSplit && plan.height > draft.maxSegmentHeight ? "여러 개 (ZIP)" : "1개"}</span></div></div>
    {warnings.slice(0, 2).map((warning) => <p className="quality-warning" key={warning}>{warning}</p>)}
    <p className="export-note">각 페이지를 출력 Canvas에 직접 재렌더링합니다. 미리보기 또는 DOM 캡처 이미지는 사용하지 않습니다.</p>
    <div className="dialog-footer"><button className="subtle-button" onClick={onClose}>취소</button><button className="primary-button" onClick={() => onExport(draft)} disabled={!selectedPages.length}><Download size={16} /> 웹툰 내보내기</button></div>
  </div></div>;
}

function FontLibraryDialog({
  fonts,
  onClose,
  onAdd,
  onUpdate,
  onApply,
}: {
  fonts: FontMetadata[];
  onClose: () => void;
  onAdd: () => void;
  onUpdate: (id: string, patch: Partial<FontMetadata>) => void;
  onApply?: (font: FontMetadata) => void;
}) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(fonts[0]?.fontId ?? "");
  const selected = fonts.find((font) => font.fontId === selectedId);
  const visibleFonts = fonts.filter((font) => {
    const match = `${font.displayName} ${font.author} ${font.licenseName}`.toLowerCase().includes(query.toLowerCase());
    if (!match) return false;
    if (filter === "bundled") return font.isBundledFont;
    if (filter === "user") return font.isUserFont;
    if (filter === "korean") return font.supportedLanguages.includes("ko");
    if (filter === "commercial") return font.commercialUseAllowed && font.licenseVerified;
    if (filter === "needs-review") return !font.licenseVerified;
    if (filter === "favorite") return font.favorite;
    if (filter === "recent") return Boolean(font.lastUsedAt);
    return true;
  });
  return <div className="modal-backdrop"><div className="dialog font-dialog">
    <div className="dialog-heading"><div><span className="eyebrow">FONT LICENSES</span><h2>폰트 관리</h2></div><button className="icon-button" onClick={onClose}><X size={19} /></button></div>
    <div className="font-toolbar"><input placeholder="폰트명, 제작자, 라이선스 검색" value={query} onChange={(event) => setQuery(event.target.value)} /><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">전체</option><option value="bundled">기본 제공</option><option value="user">사용자 추가</option><option value="korean">한글 지원</option><option value="commercial">상업 이용 가능</option><option value="needs-review">라이선스 확인 필요</option><option value="favorite">즐겨찾기</option><option value="recent">최근 사용</option></select><button className="primary-button" onClick={onAdd}><FilePlus2 size={15} /> 폰트 추가</button></div>
    <p className="export-note">사용자 등록 폰트의 법적 사용 가능성을 앱이 보증하지 않습니다. 최종 라이선스 확인 책임은 사용자에게 있습니다.</p>
    <div className="font-manager-grid"><div className="font-list">{visibleFonts.map((font) => <button className={`font-row ${selectedId === font.fontId ? "selected" : ""}`} key={font.fontId} onClick={() => setSelectedId(font.fontId)} style={{ fontFamily: font.fontFamily }}><strong>{font.displayName}</strong><span>{font.licenseVerified && font.commercialUseAllowed ? "상업 이용 가능" : "라이선스 확인 필요"}</span></button>)}</div>{selected && <div className="font-details"><p className="font-sample" style={{ fontFamily: selected.fontFamily }}>웹툰과 만화를 자유롭게 만들어 보세요.</p><label className="dialog-label">폰트 이름<input value={selected.displayName} onChange={(event) => onUpdate(selected.fontId, { displayName: event.target.value, fontFamily: event.target.value })} /></label><label className="dialog-label">제작자 또는 배포처<input value={selected.author} onChange={(event) => onUpdate(selected.fontId, { author: event.target.value })} /></label><label className="dialog-label">라이선스 이름<input value={selected.licenseName} onChange={(event) => onUpdate(selected.fontId, { licenseName: event.target.value })} /></label><label className="dialog-label">라이선스 출처<input value={selected.licenseUrl} onChange={(event) => onUpdate(selected.fontId, { licenseUrl: event.target.value })} /></label><div className="dialog-inline"><label><input type="checkbox" checked={selected.commercialUseAllowed} onChange={(event) => onUpdate(selected.fontId, { commercialUseAllowed: event.target.checked })} /> 상업 이용 가능</label><label><input type="checkbox" checked={selected.redistributionAllowed} onChange={(event) => onUpdate(selected.fontId, { redistributionAllowed: event.target.checked })} /> 재배포 가능</label><label><input type="checkbox" checked={selected.licenseVerified} onChange={(event) => onUpdate(selected.fontId, { licenseVerified: event.target.checked })} /> 라이선스 확인</label></div><details><summary>라이선스 원문 / 정보</summary><pre>{selected.licenseText || selected.licenseUrl || "등록된 라이선스 원문이 없습니다."}</pre></details></div>}</div>
    <div className="dialog-footer">{selected && onApply && <button className="primary-button" onClick={() => { onApply(selected); onClose(); }}>선택 요소에 적용</button>}<button className="subtle-button" onClick={onClose}>닫기</button></div>
  </div></div>;
}

function RenderedPagePreview({ page, assets, width, transparent = false, onClick }: { page: Page; assets: Asset[]; width: number; transparent?: boolean; onClick?: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [renderError, setRenderError] = useState(false);
  const height = Math.max(1, Math.round(width * page.height / page.width));
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: "700px" });
    observer.observe(host); return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;
    let active = true;
    setRenderError(false);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // Resetting the transform is important: canvas updates and zoom never stack scale().
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    renderPageToContext(ctx, page, assets, width / page.width, 0, 0, transparent).then(
      () => { if (active) setRenderError(false); },
      (error) => {
        console.error(`페이지 미리보기 렌더링 실패 (${page.id})`, error);
        if (active) setRenderError(true);
      },
    );
    return () => { active = false; };
  }, [assets, height, page, transparent, visible, width]);
  return <div ref={hostRef} className={`rendered-preview ${transparent ? "transparent-preview" : ""} ${onClick ? "interactive-preview" : ""}`} style={{ width, height }} onClick={onClick}><canvas ref={canvasRef} aria-label={`${page.name} 미리보기`} />{renderError ? <span className="preview-render-error">이 페이지의 미리보기를<br />불러오지 못했습니다.</span> : !visible && <span>미리보기 준비 중…</span>}</div>;
}

function ContinuousPreview({
  pages,
  assets,
  transparent,
  zoom,
  setZoom,
  gapMode,
  setGapMode,
  fullscreen,
  onBack,
  onFullscreen,
}: {
  pages: Page[];
  assets: Asset[];
  transparent: boolean;
  zoom: number;
  setZoom: (zoom: number) => void;
  gapMode: "separated" | "joined";
  setGapMode: (mode: "separated" | "joined") => void;
  fullscreen: boolean;
  onBack: () => void;
  onFullscreen: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [fitToWidth, setFitToWidth] = useState(true);
  const orderedPages = useMemo(() => [...pages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), [pages]);
  const widestPage = Math.max(1, ...orderedPages.map((page) => page.width));
  const pageGap = gapMode === "joined" ? 0 : 24;
  const fit = useCallback(() => {
    const width = scrollRef.current?.clientWidth ?? viewportWidth;
    if (!width) return;
    setZoom(Math.max(.08, Math.min(2, (width - 72) / widestPage)));
  }, [setZoom, viewportWidth, widestPage]);

  useLayoutEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const update = () => setViewportWidth(node.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (fitToWidth) fit(); }, [fit, fitToWidth, viewportWidth, widestPage]);
  useEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = 0; }, []);

  if (!orderedPages.length) return <section className={`project-preview continuous-preview ${fullscreen ? "fullscreen-result" : ""}`}><div className="preview-mode-toolbar"><button onClick={onBack}>편집으로 돌아가기</button><strong>웹툰 이어보기</strong></div><div className="continuous-preview-empty">이어보기 할 페이지가 없습니다.<br />먼저 페이지를 생성해 주세요.</div></section>;
  return <section className={`project-preview continuous-preview ${fullscreen ? "fullscreen-result" : ""}`}>
    <div className="preview-mode-toolbar">
      <button onClick={onBack}>편집으로 돌아가기</button><strong>웹툰 이어보기</strong><span>{orderedPages.length}페이지 · {Math.round(zoom * 100)}%</span>
      <button onClick={() => { setFitToWidth(false); setZoom(Math.max(.08, zoom - .1)); }}><ZoomOut size={14} /> 축소</button><button onClick={() => { setFitToWidth(false); setZoom(Math.min(2, zoom + .1)); }}><ZoomIn size={14} /> 확대</button><button onClick={() => { setFitToWidth(false); setZoom(1); }}>100%</button><button onClick={() => { setFitToWidth(true); fit(); }}>너비 맞춤</button>
      <button onClick={() => setGapMode(gapMode === "separated" ? "joined" : "separated")}>{gapMode === "separated" ? "페이지 간격" : "이어 붙임"}</button><button onClick={onFullscreen}><Maximize2 size={15} /> 전체 화면</button>
    </div>
    <div className={`continuous-preview-scroll ${transparent ? "transparent-preview" : ""}`} ref={scrollRef}>
      <div className="continuous-preview-document" style={{ gap: pageGap }}>
        {orderedPages.map((page, index) => <div className="continuous-preview-page" key={page.id} style={{ width: Math.max(1, Math.round(page.width * zoom)), height: Math.max(1, Math.round(page.height * zoom)) }}><span className="preview-page-number">{index + 1}</span><RenderedPagePreview page={page} assets={assets} width={Math.max(1, Math.round(page.width * zoom))} transparent={transparent} /></div>)}
      </div>
    </div>
  </section>;
}

function ProjectPreview({
  mode,
  pages,
  assets,
  settings,
  selectedPages,
  onSelectPage,
  onTogglePage,
  onMovePage,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onBack,
  onFullscreen,
  previewZoom,
  setPreviewZoom,
  gapMode,
  setGapMode,
}: {
  mode: EditorViewMode;
  pages: Page[];
  assets: Asset[];
  settings: WebtoonExportSettings;
  selectedPages: string[];
  onSelectPage: (id: string) => void;
  onTogglePage: (id: string) => void;
  onMovePage: (id: string, offset: number) => void;
  onAddPage: () => void;
  onDuplicatePage: (id: string) => void;
  onDeletePage: (id: string) => void;
  onBack: () => void;
  onFullscreen: () => void;
  previewZoom: number;
  setPreviewZoom: (zoom: number) => void;
  gapMode: "separated" | "joined";
  setGapMode: (mode: "separated" | "joined") => void;
}) {
  const plan = buildWebtoonPlan(pages, settings);
  const isFullscreen = mode === "fullscreen-preview";
  const isOverview = mode === "page-overview";
  if (!isOverview) return <ContinuousPreview pages={pages} assets={assets} transparent={settings.transparentBackground} zoom={previewZoom} setZoom={setPreviewZoom} gapMode={gapMode} setGapMode={setGapMode} fullscreen={isFullscreen} onBack={onBack} onFullscreen={onFullscreen} />;
  return <section className="project-preview">
    <div className="preview-mode-toolbar"><button onClick={onBack}>편집으로 돌아가기</button><strong>{isOverview ? "전체 페이지 보기" : mode === "export-preview" ? "출력 결과 미리보기" : "웹툰 이어보기"}</strong><span>{Math.round(plan.width)} × {Math.round(plan.height)}px · {ratioLabel(plan.width, plan.height)}</span><button onClick={onFullscreen}><Maximize2 size={15} /> 전체 화면</button></div>
    <div className="page-overview-grid">{[...pages].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((page, index) => <div className={`overview-card ${selectedPages.includes(page.id) ? "selected" : ""}`} key={page.id}><div className="overview-card-head"><input type="checkbox" checked={selectedPages.includes(page.id)} onChange={() => onTogglePage(page.id)} /><GripVertical size={14} /><span>{index + 1}. {page.name}</span><button onClick={() => onMovePage(page.id, -1)} disabled={!index}>↑</button><button onClick={() => onMovePage(page.id, 1)} disabled={index === pages.length - 1}>↓</button></div><RenderedPagePreview page={page} assets={assets} width={190} onClick={() => onSelectPage(page.id)} /><div><button onClick={() => onDuplicatePage(page.id)}>복제</button><button onClick={() => onDeletePage(page.id)}>삭제</button></div></div>)}<button className="overview-add" onClick={onAddPage}><Plus size={22} /> 페이지 추가</button></div>
  </section>;
}

function ComicEffectPreview({ preset }: { preset: string }) {
  const bounds = { x: 4, y: 4, width: 112, height: 64, right: 116, bottom: 68 };
  const marks = createComicEffectMarks({ preset, color: "#F2F3F7", accentColor: "#FF5B67", density: 45, thickness: 42, spread: 52, roughness: 36, safeZone: 30 }, bounds);
  return <svg className="comic-effect-preview" viewBox="0 0 120 72" aria-hidden="true">{marks.map((mark, index) => mark.kind === "dot" ? <circle key={index} cx={mark.x} cy={mark.y} r={mark.radius} fill={mark.color} opacity={mark.opacity} /> : <polyline key={index} points={mark.points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke={mark.color} strokeWidth={mark.width} strokeLinecap="round" strokeLinejoin="round" opacity={mark.opacity} />)}</svg>;
}

function EffectLibraryPanel({ onApply, onClose }: { onApply: (preset: string) => void; onClose: () => void }) {
  const [categoryId, setCategoryId] = useState<string>(COMIC_EFFECT_CATEGORIES[0].id);
  const category = COMIC_EFFECT_CATEGORIES.find((item) => item.id === categoryId) ?? COMIC_EFFECT_CATEGORIES[0];
  return <aside className="effect-library-panel">
    <div className="effect-library-heading"><div><span className="eyebrow">VECTOR EFFECT SET</span><strong>효과 적용</strong></div><button className="icon-button" onClick={onClose} title="효과 선택 닫기"><X size={17} /></button></div>
    <p className="effect-library-note">선택한 컷 안에서 잘리는 벡터 효과입니다. 프리셋을 누르면 새 효과 레이어로 추가됩니다.</p>
    <div className="effect-category-tabs">{COMIC_EFFECT_CATEGORIES.map((item) => <button key={item.id} className={item.id === category.id ? "active" : ""} onClick={() => setCategoryId(item.id)}>{item.name}</button>)}</div>
    <div className="effect-preset-grid">{category.presets.map((preset) => <button key={preset.id} className="effect-preset-card" onClick={() => onApply(preset.id)}><ComicEffectPreview preset={preset.id} /><span>{preset.name}</span></button>)}</div>
    <p className="effect-library-footer">색상·밀도·선 굵기는 효과 레이어를 선택한 뒤 속성창에서 조절할 수 있습니다.</p>
  </aside>;
}

function PanelContextMenu({
  x,
  y,
  onAction,
}: {
  x: number;
  y: number;
  onAction: (action: "edit" | "rectangle" | "trapezoid" | "triangle" | "diamond" | "polygon" | "front" | "back" | "duplicate" | "delete") => void;
}) {
  return (
    <div className="panel-context-menu" style={{ left: x, top: y }} onMouseDown={(event) => event.stopPropagation()}>
      <button className="context-featured" onClick={() => onAction("edit")}><Sparkles size={15} /> 모양 편집</button>
      <div className="context-divider" />
      <button onClick={() => onAction("rectangle")}><Square size={15} /> 사각형으로 변경</button>
      <button onClick={() => onAction("trapezoid")}><PanelTop size={15} /> 사다리꼴로 변경</button>
      <button onClick={() => onAction("triangle")}><PanelTop size={15} /> 삼각형으로 변경</button>
      <button onClick={() => onAction("diamond")}><CircleDot size={15} /> 마름모로 변경</button>
      <button onClick={() => onAction("polygon")}><Circle size={15} /> 다각형으로 변경</button>
      <div className="context-divider" />
      <button onClick={() => onAction("front")}>앞쪽으로 가져오기</button>
      <button onClick={() => onAction("back")}>뒤쪽으로 보내기</button>
      <div className="context-divider" />
      <button onClick={() => onAction("duplicate")}><Copy size={15} /> 복제</button>
      <button className="context-danger" onClick={() => onAction("delete")}><Trash2 size={15} /> 삭제</button>
    </div>
  );
}

function LayerTree({
  page,
  selectedId,
  onSelect,
  onToggleVisibility,
  onMoveLayer,
}: {
  page: Page;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggleVisibility: (id: string) => void;
  onMoveLayer: (id: string, direction: "up" | "down") => void;
}) {
  const panels = getPanelElements(page).reverse();
  const looseElements = page.elements.filter((element) => element.type !== "panel").reverse();
  return <div className="layers-tree">{panels.map((panel) => <div className={`layer-row layer-tree-row ${selectedId === panel.id ? "selected" : ""} ${!panel.visible ? "muted" : ""}`} key={panel.id} onClick={() => onSelect(panel.id)}><span className="tree-spacer" /><button onClick={(event) => { event.stopPropagation(); onToggleVisibility(panel.id); }} title="표시/숨기기">{panel.visible ? <span className="eye">◉</span> : <span className="eye off">○</span>}</button><span className="layer-icon panel"><Square size={14} /></span><strong>{panel.name}</strong>{panelImageLayers(panel).some((layer) => layer.layerMask) && <span className="mask-badge" title="누끼 마스크가 적용된 이미지 레이어">◐</span>}{panel.locked && <Lock size={12} />}<div className="layer-controls"><button title="아래로" onClick={(event) => { event.stopPropagation(); onMoveLayer(panel.id, "down"); }}><Minus size={13} /></button><button title="위로" onClick={(event) => { event.stopPropagation(); onMoveLayer(panel.id, "up"); }}><Plus size={13} /></button></div></div>)}{looseElements.map((element) => <div key={element.id} className={`layer-row layer-tree-row ${selectedId === element.id ? "selected" : ""}`} onClick={() => onSelect(element.id)}><span className="tree-spacer" /><button onClick={(event) => { event.stopPropagation(); onToggleVisibility(element.id); }} title="표시/숨기기">{element.visible ? <span className="eye">◉</span> : <span className="eye off">○</span>}</button><span className={`layer-icon ${element.type}`}>{element.type === "balloon" ? <CircleDot size={14} /> : element.type === "sfx" ? <Volume2 size={14} /> : <Type size={14} />}</span><strong>{element.name}</strong>{element.locked && <Lock size={12} />}<div className="layer-controls"><button title="아래로" onClick={(event) => { event.stopPropagation(); onMoveLayer(element.id, "down"); }}><Minus size={13} /></button><button title="위로" onClick={(event) => { event.stopPropagation(); onMoveLayer(element.id, "up"); }}><Plus size={13} /></button></div></div>)}</div>;
}

function App() {
  const stored = useMemo(() => {
    try {
      const saved = localStorage.getItem("cut-studio-project");
      return saved ? (JSON.parse(saved) as Project) : null;
    } catch {
      return null;
    }
  }, []);
  const [project, setProject] = useState<Project>(() => migrateProject(stored?.pages?.length ? stored : createSampleProject()));
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const [currentPageId, setCurrentPageId] = useState(project.pages[0].id);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedPanelIds, setSelectedPanelIds] = useState<string[]>([]);
  const [smartGuides, setSmartGuides] = useState<SmartGuide[]>([]);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [shapeEditingPanelId, setShapeEditingPanelId] = useState<string | null>(null);
  const [selectedVertex, setSelectedVertex] = useState<number | null>(null);
  const [imageEditingPanelId, setImageEditingPanelId] = useState<string | null>(null);
  const [effectLibraryPanelId, setEffectLibraryPanelId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ panelId: string; x: number; y: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [processingTarget, setProcessingTarget] = useState<{ panelId: string; layerId: string } | null>(null);
  const [adaptivePanel, setAdaptivePanel] = useState<AdaptivePanel>(null);
  const [viewMode, setViewMode] = useState<EditorViewMode>("edit-page");
  const [previewZoom, setPreviewZoom] = useState(.55);
  const [continuousGapMode, setContinuousGapMode] = useState<"separated" | "joined">("separated");
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>([]);
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.76);
  const [showGrid, setShowGrid] = useState(false);
  const [canvasScale, setCanvasScale] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [toast, setToast] = useState("저장됨 · 방금 전");
  const stageRef = useRef<KonvaStage>(null!);
  const clipboardRef = useRef<ComicElement[]>([]);
  const clipboardPasteCountRef = useRef(0);
  const [clipboardCount, setClipboardCount] = useState(0);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const bubbleInputRef = useRef<HTMLInputElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const panelInteractionSnapshot = useRef<Project | null>(null);
  const page = getActivePage(project, currentPageId);
  const selected = page.elements.find((element) => element.id === selectedId);
  const processingLayer = useMemo(() => {
    if (!processingTarget) return undefined;
    const targetPage = project.pages.find((item) => item.elements.some((element) => element.id === processingTarget.panelId));
    const panel = targetPage?.elements.find((element): element is PanelElement => element.id === processingTarget.panelId && element.type === "panel");
    return panelLayersFor(panel ?? ({} as PanelElement)).find((layer): layer is PanelImageLayer => layer.id === processingTarget.layerId && layer.type === "image");
  }, [processingTarget, project.pages]);
  const effectLibraryOpen = selected?.type === "panel" && effectLibraryPanelId === selected.id;
  const toggleAdaptivePanel = (panel: Exclude<AdaptivePanel, null>) => setAdaptivePanel((current) => current === panel ? null : panel);
  const enterReadOnlyPreview = (mode: "webtoon-preview" | "page-overview") => {
    setSelectedId(null);
    setSelectedPanelIds([]);
    setShapeEditingPanelId(null);
    setSelectedVertex(null);
    setImageEditingPanelId(null);
    setContextMenu(null);
    setAdaptivePanel(null);
    setViewMode(mode);
  };
  const selectCanvasElement = useCallback((id: string | null, multi = false) => {
    if (!id) {
      setSelectedId(null);
      setSelectedPanelIds([]);
      setShapeEditingPanelId(null);
      setImageEditingPanelId(null);
      setSelectedVertex(null);
      setContextMenu(null);
      return;
    }
    const element = page.elements.find((item) => item.id === id);
    setSelectedId(id);
    if (element?.type === "panel") {
      setSelectedPanelIds((current) => multi ? (current.includes(id) ? current.filter((panelId) => panelId !== id) : [...current, id]) : [id]);
    } else {
      setSelectedPanelIds([]);
    }
    if (id !== shapeEditingPanelId) { setShapeEditingPanelId(null); setSelectedVertex(null); }
    if (id !== imageEditingPanelId) setImageEditingPanelId(null);
    setContextMenu(null);
  }, [imageEditingPanelId, page.elements, shapeEditingPanelId]);

  useEffect(() => {
    try {
      localStorage.setItem("cut-studio-project", JSON.stringify(project));
      setToast("저장됨 · 방금 전");
    } catch (error) {
      // A 2–4x PNG can exceed localStorage's small quota.  This must never take
      // down the editor; the project remains open and can be saved as a file.
      setToast("고해상도 결과가 브라우저 자동 저장 한도를 넘었습니다 · 프로젝트 저장으로 파일을 보관하세요");
      console.warn("자동 저장 공간이 부족합니다.", error);
    }
  }, [project]);

  useEffect(() => {
    if (effectLibraryPanelId && effectLibraryPanelId !== selectedId) setEffectLibraryPanelId(null);
  }, [effectLibraryPanelId, selectedId]);

  useEffect(() => {
    project.fonts?.filter((font) => font.isUserFont && font.fontData).forEach((font) => {
      if (document.fonts.check(`12px "${font.fontFamily}"`)) return;
      const face = new FontFace(font.fontFamily, `url(${font.fontData})`);
      face.load().then((loaded) => document.fonts.add(loaded)).catch(() => undefined);
    });
  }, [project.fonts]);

  const commit = useCallback((next: Project) => {
    setPast((items) => [...items.slice(-39), clone(project)]);
    setProject(next);
    setFuture([]);
  }, [project]);

  const mutate = useCallback((fn: (draft: Project) => void) => {
    const next = clone(project);
    fn(next);
    next.pages.forEach(normalizePanelHierarchy);
    commit(next);
  }, [commit, project]);

  const undo = useCallback(() => {
    if (!past.length) return;
    const previous = past[past.length - 1];
    setPast((items) => items.slice(0, -1));
    setFuture((items) => [clone(project), ...items].slice(0, 40));
    setProject(previous);
  }, [past, project]);

  const redo = useCallback(() => {
    if (!future.length) return;
    const next = future[0];
    setFuture((items) => items.slice(1));
    setPast((items) => [...items, clone(project)].slice(-40));
    setProject(next);
  }, [future, project]);

  const updateElement = useCallback((id: string, patch: Partial<ComicElement>) => {
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      const original = active.elements.find((element) => element.id === id);
      if (!original || original.type !== "panel") { active.elements = active.elements.map((element) => element.id === id ? ({ ...element, ...patch } as ComicElement) : element); return; }
      let next = { ...original, ...patch } as PanelElement;
      if ("width" in patch || "height" in patch) {
        const bounds = getPanelBounds(getPanelPoints(original));
        const scaleX = next.width / Math.max(1, bounds.width);
        const scaleY = next.height / Math.max(1, bounds.height);
        next = { ...withPanelPath(next, getPanelPoints(original).map((point) => ({ x: bounds.x + (point.x - bounds.x) * scaleX, y: bounds.y + (point.y - bounds.y) * scaleY }))), width: next.width, height: next.height };
      }
      if ("x" in patch || "y" in patch || "localX" in patch || "localY" in patch) {
        const currentPosition = getPanelLocalPosition(original);
        const x = typeof next.localX === "number" && "localX" in patch ? next.localX : typeof next.x === "number" && "x" in patch ? next.x : currentPosition.x;
        const y = typeof next.localY === "number" && "localY" in patch ? next.localY : typeof next.y === "number" && "y" in patch ? next.y : currentPosition.y;
        next = withPanelLocalPosition(next, x, y);
      }
      active.elements = active.elements.map((element) => element.id === id ? next : element);
    });
  }, [currentPageId, mutate]);

  const openLayerProcessing = (nextDialog: Extract<Dialog, "remove-background" | "upscale">, layer: PanelImageLayer) => {
    if (selected?.type !== "panel") { setToast("이미지 레이어가 들어 있는 컷을 먼저 선택하세요"); return; }
    setProcessingTarget({ panelId: selected.id, layerId: layer.id });
    setDialog(nextDialog);
  };

  const applyLayerMask = (mask: LayerMask) => {
    if (!processingTarget) return;
    mutate((draft) => {
      const active = draft.pages.flatMap((item) => item.elements).find((element): element is PanelElement => element.id === processingTarget.panelId && element.type === "panel");
      if (!active) return;
      const layers = panelLayersFor(active).map((layer) => layer.id === processingTarget.layerId && layer.type === "image" ? { ...layer, layerMask: mask } : layer);
      Object.assign(active, withPanelLayers(active, layers, processingTarget.layerId));
    });
    setDialog(null); setProcessingTarget(null); setToast("누끼 마스크를 레이어에 적용했습니다 · 원본 이미지는 그대로 보존됩니다");
  };

  const applyUpscale = async (result: { dataUrl: string; width: number; height: number }, options: UpscaleOptions, asNewLayer: boolean) => {
    if (!processingTarget) return;
    const target = processingTarget;
    const layer = processingLayer;
    if (!layer) { setToast("처리 중인 이미지 레이어를 찾지 못했습니다"); return; }
    try {
      // Unmount the preview (which holds another copy of the data URL) before
      // replacing the layer. This avoids a large transient memory spike.
      setDialog(null); setProcessingTarget(null);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const scaledMask = layer.layerMask ? await scaleMaskData(layer.layerMask, result.width, result.height) : undefined;
      mutate((draft) => {
        const panel = draft.pages.flatMap((item) => item.elements).find((element): element is PanelElement => element.id === target.panelId && element.type === "panel");
        if (!panel) return;
        const layers = [...panelLayersFor(panel)]; const index = layers.findIndex((item) => item.id === target.layerId && item.type === "image");
        if (index < 0 || layers[index].type !== "image") return;
        const sourceLayer = layers[index] as PanelImageLayer;
        const enhanced: PanelImageLayer = {
          ...sourceLayer,
          id: asNewLayer ? uid() : sourceLayer.id,
          name: asNewLayer ? `${sourceLayer.name} - 화질 향상 ${options.scale}x` : sourceLayer.name,
          imageSrc: result.dataUrl,
          imageAssetId: undefined,
          originalImageSrc: sourceLayer.originalImageSrc ?? sourceLayer.imageSrc,
          originalWidth: sourceLayer.originalWidth ?? result.width / options.scale,
          originalHeight: sourceLayer.originalHeight ?? result.height / options.scale,
          layerMask: scaledMask,
          upscaleMetadata: { scale: options.scale, imageType: options.imageType, strength: options.strength, appliedAt: Date.now(), sourceLayerId: asNewLayer ? sourceLayer.id : undefined },
        };
        if (asNewLayer) layers.splice(index, 0, enhanced); else layers[index] = enhanced;
        Object.assign(panel, withPanelLayers(panel, layers, enhanced.id));
      });
      setToast(asNewLayer ? `화질 향상 ${options.scale}x 결과를 새 이미지 레이어로 생성했습니다` : `현재 이미지 레이어에 화질 향상 ${options.scale}x를 적용했습니다`);
    } catch (error) {
      console.error("화질 향상 적용 실패", error);
      setToast(`화질 향상을 적용하지 못했습니다: ${error instanceof Error ? error.message : "알 수 없는 오류"}`);
    }
  };

  const beginPanelInteraction = useCallback(() => {
    if (!panelInteractionSnapshot.current) panelInteractionSnapshot.current = clone(project);
  }, [project]);

  const previewPanel = useCallback((nextPanel: PanelElement) => {
    setProject((current) => {
      const draft = clone(current);
      const active = getActivePage(draft, currentPageId);
      active.elements = active.elements.map((element) => element.id === nextPanel.id ? nextPanel : element);
      normalizePanelHierarchy(active);
      return draft;
    });
  }, [currentPageId]);

  const finishPanelInteraction = useCallback(() => {
    const snapshot = panelInteractionSnapshot.current;
    if (!snapshot) return;
    panelInteractionSnapshot.current = null;
    setPast((items) => [...items.slice(-39), snapshot]);
    setFuture([]);
  }, []);

  const previewVertexMove = useCallback((panelId: string, index: number, point: Point) => {
    setProject((current) => {
      const draft = clone(current);
      const active = getActivePage(draft, currentPageId);
      active.elements = active.elements.map((element) => {
        if (element.id !== panelId || element.type !== "panel") return element;
        const points = getPanelPoints(element).map((item) => ({ ...item }));
        points[index] = point;
        const bounds = getPanelBounds(points);
        const next = { ...withPanelPath(element, points), shape: "custom" as const, width: bounds.width, height: bounds.height };
        return next;
      });
      return draft;
    });
  }, [currentPageId]);

  const addVertex = useCallback((panelId: string, point: Point) => {
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      active.elements = active.elements.map((element) => {
        if (element.id !== panelId || element.type !== "panel") return element;
        const points = getPanelPoints(element).map((item) => ({ ...item }));
        const edge = getClosestEdgeIndex(points, point);
        points.splice(edge + 1, 0, point);
        return { ...withPanelPath(element, points), shape: "custom" };
      });
    });
  }, [currentPageId, mutate]);

  const removeSelectedVertex = useCallback(() => {
    if (!shapeEditingPanelId || selectedVertex === null) return false;
    const panel = page.elements.find((element) => element.id === shapeEditingPanelId);
    if (panel?.type !== "panel" || getPanelPoints(panel).length <= 3) {
      setToast("꼭짓점은 최소 3개가 필요합니다");
      return true;
    }
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      active.elements = active.elements.map((element) => {
        if (element.id !== shapeEditingPanelId || element.type !== "panel") return element;
        const points = getPanelPoints(element).map((item) => ({ ...item }));
        points.splice(selectedVertex, 1);
        return { ...withPanelPath(element, points), shape: "custom" };
      });
    });
    setSelectedVertex(null);
    return true;
  }, [currentPageId, mutate, page.elements, selectedVertex, shapeEditingPanelId]);

  const setPanelShape = useCallback((panelId: string, shape: Exclude<PanelShape, "custom">) => {
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      active.elements = active.elements.map((element) => {
        if (element.id !== panelId || element.type !== "panel") return element;
        const bounds = getPanelBounds(getPanelPoints(element));
        const points = panelPointsForShape(shape, bounds.width, bounds.height).map((point) => ({ x: point.x + bounds.x, y: point.y + bounds.y }));
        return { ...withPanelPath(element, points), shape, width: bounds.width, height: bounds.height };
      });
    });
  }, [currentPageId, mutate]);

  const alignPanels = useCallback((mode: "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom" | "page-center") => {
    const ids = selectedPanelIds;
    if (ids.length < 2) return;
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      const panels = active.elements.filter((element): element is PanelElement => element.type === "panel" && ids.includes(element.id) && element.visible && !element.locked);
      if (panels.length < 2) return;
      const bounds = panels.map(getPanelPageBounds);
      const minX = Math.min(...bounds.map((item) => item.x)); const maxX = Math.max(...bounds.map((item) => item.right));
      const minY = Math.min(...bounds.map((item) => item.y)); const maxY = Math.max(...bounds.map((item) => item.bottom));
      const targetX = mode === "left" ? minX : mode === "right" ? maxX : mode === "page-center" ? active.width / 2 : (minX + maxX) / 2;
      const targetY = mode === "top" ? minY : mode === "bottom" ? maxY : mode === "page-center" ? active.height / 2 : (minY + maxY) / 2;
      active.elements = active.elements.map((element) => {
        if (element.type !== "panel" || !ids.includes(element.id) || element.locked || !element.visible) return element;
        const box = getPanelPageBounds(element);
        if (mode === "left") return { ...element, x: element.x + targetX - box.x };
        if (mode === "right") return { ...element, x: element.x + targetX - box.right };
        if (mode === "hcenter") return { ...element, x: element.x + targetX - box.centerX };
        if (mode === "top") return { ...element, y: element.y + targetY - box.y };
        if (mode === "bottom") return { ...element, y: element.y + targetY - box.bottom };
        if (mode === "vcenter") return { ...element, y: element.y + targetY - box.centerY };
        return { ...element, x: element.x + targetX - box.centerX, y: element.y + targetY - box.centerY };
      });
    });
    setToast("선택한 패널을 정렬했습니다");
  }, [currentPageId, mutate, selectedPanelIds]);

  const distributePanels = useCallback((axis: "horizontal" | "vertical", explicitGap?: number) => {
    const ids = selectedPanelIds;
    if (ids.length < 3) { setToast("균등 분배에는 3개 이상의 패널이 필요합니다"); return; }
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      const panels = active.elements.filter((element): element is PanelElement => element.type === "panel" && ids.includes(element.id) && element.visible && !element.locked)
        .sort((a, b) => axis === "horizontal" ? getPanelPageBounds(a).x - getPanelPageBounds(b).x : getPanelPageBounds(a).y - getPanelPageBounds(b).y);
      if (panels.length < 3) return;
      const boxes = panels.map(getPanelPageBounds);
      const first = boxes[0]; const last = boxes[boxes.length - 1];
      const used = boxes.reduce((sum, box) => sum + (axis === "horizontal" ? box.width : box.height), 0);
      const span = axis === "horizontal" ? last.right - first.x : last.bottom - first.y;
      const gap = explicitGap ?? (span - used) / (boxes.length - 1);
      let cursor = axis === "horizontal" ? first.x : first.y;
      const targets = new Map<string, number>();
      panels.forEach((panel) => { const box = getPanelPageBounds(panel); targets.set(panel.id, cursor); cursor += (axis === "horizontal" ? box.width : box.height) + gap; });
      active.elements = active.elements.map((element) => {
        if (element.type !== "panel" || !targets.has(element.id)) return element;
        const box = getPanelPageBounds(element); const target = targets.get(element.id)!;
        return axis === "horizontal" ? { ...element, x: element.x + target - box.x } : { ...element, y: element.y + target - box.y };
      });
    });
    setToast(`${axis === "horizontal" ? "가로" : "세로"} 간격을 ${explicitGap === undefined ? "균등 분배" : `${explicitGap}px로 적용`}했습니다`);
  }, [currentPageId, mutate, selectedPanelIds]);

  const previewPanelMove = useCallback((moving: PanelElement) => {
    if (!snapEnabled) { setSmartGuides([]); previewPanel(moving); return; }
    const movingBounds = getPanelPageBounds(moving);
    const others = page.elements.filter((element): element is PanelElement => element.type === "panel" && element.id !== moving.id && element.visible);
    const xTargets: { value: number; label: string }[] = [{ value: page.width / 2, label: "페이지 중심" }];
    const yTargets: { value: number; label: string }[] = [{ value: page.height / 2, label: "페이지 중심" }];
    others.forEach((panel) => {
      const box = getPanelPageBounds(panel);
      xTargets.push({ value: box.x, label: "왼쪽 맞춤" }, { value: box.right, label: "오른쪽 맞춤" }, { value: box.centerX, label: "중심 맞춤" });
      yTargets.push({ value: box.y, label: "위쪽 맞춤" }, { value: box.bottom, label: "아래쪽 맞춤" }, { value: box.centerY, label: "중심 맞춤" });
    });
    const match = (values: number[], targets: { value: number; label: string }[]): { diff: number; value: number; label: string } | null => {
      const candidates = values.flatMap((value) => targets.map((target) => ({ diff: target.value - value, value: target.value, label: target.label })).filter((candidate) => Math.abs(candidate.diff) <= 12));
      if (!candidates.length) return null;
      return candidates.reduce((best, candidate) => Math.abs(candidate.diff) < Math.abs(best.diff) ? candidate : best);
    };
    const xMatch = match([movingBounds.x, movingBounds.right, movingBounds.centerX], xTargets);
    const yMatch = match([movingBounds.y, movingBounds.bottom, movingBounds.centerY], yTargets);
    const position = getPanelLocalPosition(moving);
    const next = withPanelLocalPosition(moving, position.x + (xMatch?.diff ?? 0), position.y + (yMatch?.diff ?? 0));
    setSmartGuides([...(xMatch ? [{ axis: "x" as const, value: xMatch.value, label: xMatch.label }] : []), ...(yMatch ? [{ axis: "y" as const, value: yMatch.value, label: yMatch.label }] : [])]);
    previewPanel(next);
  }, [page.elements, page.height, page.width, previewPanel, snapEnabled]);

  const addElement = (element: ComicElement) => {
    mutate((draft) => getActivePage(draft, currentPageId).elements.push(element));
    setSelectedId(element.id);
  };

  const addPanel = () => addElement(newPanel(page.elements.filter((element) => element.type === "panel").length + 1, 160, 180));
  const addBalloon = (style: BalloonStyle = "dialogue") => {
    const labels: Record<BalloonStyle, string> = { dialogue: "타원", rounded: "둥근 사각형", cloud: "구름", thought: "생각", shout: "외침", explosion: "폭발", whisper: "속삭임", narration: "내레이션", machine: "기계음", custom: "사용자 말풍선" };
    const dark = style === "narration" || style === "machine";
    const balloon: BalloonElement = { id: uid(), type: "balloon", name: `말풍선 · ${labels[style]}`, x: 220, y: 220, width: 260, height: 130, rotation: 0, opacity: 1, visible: true, locked: false, text: "여기에 대사를 입력하세요.", style, fill: dark ? "#252936" : "#FFFDF7", stroke: dark ? "#A8A1FF" : "#1D2130", strokeWidth: 4, color: dark ? "#FFFFFF" : "#1E2230", fontSize: 24, fontId: "noto-sans-kr", fontFamily: "Noto Sans KR", tailBaseX: 162, tailBaseY: 120, tailX: 198, tailY: 190, tailWidth: 36, tailTipWidth: 1, tailCurve: 5, padding: 20, textAlign: "center", cornerRadius: 18, dash: style === "whisper" ? [9, 7] : undefined, shadowEnabled: false };
    balloon.vectorStyle = vectorBubbleStyleFor(balloon);
    addElement(balloon);
  };
  const addText = (type: "text" | "sfx") => {
    const color = type === "sfx" ? "#EF557B" : "#252936";
    addElement({ id: uid(), type, name: type === "sfx" ? "효과음 · 쾅" : "텍스트", x: 280, y: 300, width: 260, height: type === "sfx" ? 90 : 55, rotation: type === "sfx" ? -8 : 0, opacity: 1, visible: true, locked: false, text: type === "sfx" ? "쾅!" : "텍스트를 입력하세요", color, stroke: type === "sfx" ? "#FFFFFF" : undefined, fontSize: type === "sfx" ? 72 : 30, fontStyle: type === "sfx" ? "bold" : "normal", fontId: type === "sfx" ? "do-hyeon" : "noto-sans-kr", fontFamily: type === "sfx" ? "Do Hyeon" : "Noto Sans KR", sfxStyle: type === "sfx" ? createSfxStyle("battle", color) : undefined });
  };

  const applyTemplate = (template: "2" | "3" | "4") => {
    const create = (index: number, x: number, y: number, width: number, height: number): PanelElement => ({ ...newPanel(index, x, y), name: `컷 ${index}`, width, height, fill: "#E6E9F0" });
    const nextPanels = template === "2" ? [create(1, 64, 74, 770, 410), create(2, 64, 520, 770, 480)] : template === "3" ? [create(1, 64, 74, 770, 340), create(2, 64, 450, 370, 550), create(3, 464, 450, 370, 550)] : [create(1, 64, 74, 370, 440), create(2, 464, 74, 370, 440), create(3, 64, 550, 370, 450), create(4, 464, 550, 370, 450)];
    mutate((draft) => {
      const active = getActivePage(draft, currentPageId);
      active.elements = [...nextPanels, ...active.elements.filter((element) => element.type !== "panel")];
    });
    setSelectedId(null);
    setToast(`${template}컷 레이아웃을 적용했습니다`);
  };

  const requestDeleteElement = (id: string) => {
    mutate((draft) => { const active = getActivePage(draft, currentPageId); active.elements = active.elements.filter((element) => element.id !== id); });
    if (selectedId === id) { setSelectedId(null); setSelectedPanelIds([]); }
    setShapeEditingPanelId(null); setImageEditingPanelId(null); setSelectedVertex(null);
  };

  const deleteSelected = () => { if (selectedId) requestDeleteElement(selectedId); };

  const copySelectedElements = useCallback(() => {
    const ids = selectedPanelIds.length ? selectedPanelIds : selectedId ? [selectedId] : [];
    const elements = page.elements.filter((element) => ids.includes(element.id));
    if (!elements.length) {
      setToast("복사할 요소를 먼저 선택하세요");
      return;
    }
    clipboardRef.current = elements.map((element) => clone(element));
    clipboardPasteCountRef.current = 0;
    setClipboardCount(elements.length);
    setToast(`${elements.length}개 요소를 복사했습니다 · Ctrl+V로 붙여넣기`);
  }, [page.elements, selectedId, selectedPanelIds]);

  const pasteClipboard = useCallback(() => {
    const clipboard = clipboardRef.current;
    if (!clipboard.length) {
      setToast("붙여넣을 요소가 없습니다 · 먼저 Ctrl+C로 복사하세요");
      return;
    }
    const offset = 24 * (clipboardPasteCountRef.current + 1);
    const pasted = clipboard.map((element) => {
      const source = clone(element);
      if (source.type === "panel") {
        const position = getPanelLocalPosition(source);
        return withPanelLocalPosition({ ...source, id: uid(), name: `${source.name} 복사본`, parentPanelId: undefined, childPanelIds: [] }, position.x + offset, position.y + offset);
      }
      return { ...source, id: uid(), name: `${source.name} 복사본`, x: source.x + offset, y: source.y + offset } as ComicElement;
    });
    mutate((draft) => getActivePage(draft, currentPageId).elements.push(...pasted));
    clipboardPasteCountRef.current += 1;
    setSelectedId(pasted[pasted.length - 1]?.id ?? null);
    setSelectedPanelIds(pasted.filter((element): element is PanelElement => element.type === "panel").map((element) => element.id));
    setShapeEditingPanelId(null);
    setImageEditingPanelId(null);
    setSelectedVertex(null);
    setToast(`${pasted.length}개 요소를 붙여넣었습니다`);
  }, [currentPageId, mutate]);

  const duplicateSelected = useCallback(() => {
    if (!selected) return;
    const copy = selected.type === "panel" ? withPanelLocalPosition({ ...clone(selected), id: uid(), name: `${selected.name} 복사본` }, getPanelLocalPosition(selected).x + 24, getPanelLocalPosition(selected).y + 24) : { ...clone(selected), id: uid(), name: `${selected.name} 복사본`, x: selected.x + 24, y: selected.y + 24 } as ComicElement;
    addElement(copy);
  }, [selected]);

  const deleteElementById = (id: string) => requestDeleteElement(id);

  const duplicateElementById = useCallback((id: string) => {
    const source = page.elements.find((element) => element.id === id);
    if (!source) return;
    const copy = source.type === "panel" ? withPanelLocalPosition({ ...clone(source), id: uid(), name: `${source.name} 복사본` }, getPanelLocalPosition(source).x + 24, getPanelLocalPosition(source).y + 24) : { ...clone(source), id: uid(), name: `${source.name} 복사본`, x: source.x + 24, y: source.y + 24 } as ComicElement;
    addElement(copy);
  }, [page.elements]);

  const importImageFile = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      const image = new Image();
      image.onload = () => {
        const asset: Asset = { id: uid(), name: file.name, originalSource: src, previewSource: src, src, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight };
        mutate((draft) => {
          draft.assets.push(asset);
          const active = getActivePage(draft, currentPageId);
          const target = active.elements.find((element) => element.id === selectedId);
          if (target?.type === "panel") {
            const layer = makePanelImageLayer(src, asset.id, file.name.replace(/\.[^/.]+$/, ""));
            Object.assign(target, withPanelLayers(target, [layer, ...panelLayersFor(target)], layer.id));
          } else {
            const panel = newPanel(active.elements.filter((element) => element.type === "panel").length + 1, 170, 200);
            panel.name = file.name.replace(/\.[^/.]+$/, "");
            const layer = makePanelImageLayer(src, asset.id, panel.name);
            Object.assign(panel, withPanelLayers(panel, [layer], layer.id));
            active.elements.push(panel);
            setSelectedId(panel.id);
          }
        });
        setToast(`${file.name} 원본(${image.naturalWidth}×${image.naturalHeight})을 프로젝트에 보존했습니다`);
      };
      image.src = src;
    };
    reader.readAsDataURL(file);
  }, [currentPageId, mutate, selectedId]);

  const importCustomBubble = useCallback((file: File) => {
    if (selected?.type !== "balloon") return;
    const balloonId = selected.id;
    const reader = new FileReader();
    reader.onload = () => {
      updateElement(balloonId, { style: "custom", customSrc: String(reader.result), name: `말풍선 · ${file.name.replace(/\.[^/.]+$/, "")}` } as Partial<BalloonElement>);
      setToast(`${file.name} 사용자 말풍선을 추가했습니다`);
    };
    reader.readAsDataURL(file);
  }, [selected, updateElement]);

  const importFontFile = useCallback((file: File) => {
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (!extension || !["ttf", "otf", "woff", "woff2"].includes(extension)) { setToast("TTF, OTF, WOFF, WOFF2 파일만 추가할 수 있습니다"); return; }
    const reader = new FileReader();
    reader.onload = async () => {
      const fontFamily = file.name.replace(/\.[^/.]+$/, "");
      const font: FontMetadata = { fontId: uid(), fontFamily, displayName: fontFamily, supportedLanguages: ["unknown"], source: "사용자 로컬 파일", author: "미확인", licenseName: "미확인", licenseUrl: "", commercialUseAllowed: false, modificationAllowed: false, redistributionAllowed: false, isBundledFont: false, isUserFont: true, licenseVerified: false, fontData: String(reader.result) };
      try { const face = new FontFace(fontFamily, `url(${font.fontData})`); document.fonts.add(await face.load()); } catch { setToast("폰트 파일을 읽었지만 브라우저에서 바로 로드하지 못했습니다"); }
      mutate((draft) => { draft.fonts = [...(draft.fonts ?? []), font]; });
      setToast(`${fontFamily}을 추가했습니다 · 라이선스 확인 필요`);
    };
    reader.readAsDataURL(file);
  }, [mutate]);

  const updateFontMetadata = useCallback((fontId: string, patch: Partial<FontMetadata>) => {
    mutate((draft) => { draft.fonts = (draft.fonts ?? []).map((font) => font.fontId === fontId ? { ...font, ...patch } : font); });
  }, [mutate]);

  const saveProjectFile = () => {
    const data = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(data);
    link.download = `${project.name.replace(/\s+/g, "-") || "comic-project"}.cutstudio.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    setToast("프로젝트 파일을 저장했습니다");
  };

  const loadProjectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = migrateProject(JSON.parse(String(reader.result)) as Project);
        if (!imported.pages?.length) throw new Error("Invalid project");
        setProject(imported);
        setCurrentPageId(imported.pages[0].id);
        setSelectedId(null);
        setPast([]);
        setFuture([]);
        setToast("프로젝트를 불러왔습니다");
      } catch {
        setToast("프로젝트 파일을 읽지 못했습니다");
      }
    };
    reader.readAsText(file);
    event.target.value = "";
  };

  const addPage = () => {
    const settings = project.canvasSettings ?? DEFAULT_CANVAS_SETTINGS;
    const next: Page = { id: uid(), name: `페이지 ${project.pages.length + 1}`, order: project.pages.length, width: settings.canvasWidth ?? page.width, height: settings.canvasHeight ?? page.height, dpi: settings.dpi ?? page.dpi, background: settings.backgroundColor, backgroundColor: settings.backgroundColor, elements: [] };
    mutate((draft) => draft.pages.push(next));
    setCurrentPageId(next.id);
    setSelectedId(null);
  };

  const movePage = (id: string, offset: number) => {
    mutate((draft) => {
      const index = draft.pages.findIndex((item) => item.id === id);
      const target = Math.max(0, Math.min(draft.pages.length - 1, index + offset));
      if (index < 0 || target === index) return;
      const [moved] = draft.pages.splice(index, 1); draft.pages.splice(target, 0, moved);
      draft.pages.forEach((item, order) => { item.order = order; });
      if (draft.exportSettings) draft.exportSettings.selectedPageIds = draft.pages.filter((item) => draft.exportSettings!.selectedPageIds.includes(item.id)).map((item) => item.id);
    });
  };

  const movePageTo = (id: string, beforeId: string) => {
    if (id === beforeId) return;
    mutate((draft) => {
      const sourceIndex = draft.pages.findIndex((item) => item.id === id);
      const targetIndex = draft.pages.findIndex((item) => item.id === beforeId);
      if (sourceIndex < 0 || targetIndex < 0) return;
      const [moved] = draft.pages.splice(sourceIndex, 1);
      draft.pages.splice(sourceIndex < targetIndex ? targetIndex - 1 : targetIndex, 0, moved);
      draft.pages.forEach((item, order) => { item.order = order; });
      if (draft.exportSettings) draft.exportSettings.selectedPageIds = draft.pages.filter((item) => draft.exportSettings!.selectedPageIds.includes(item.id)).map((item) => item.id);
    });
  };

  const duplicatePage = (id: string) => {
    const source = project.pages.find((item) => item.id === id); if (!source) return;
    mutate((draft) => {
      const index = draft.pages.findIndex((item) => item.id === id);
      const next = clone(source); next.id = uid(); next.name = `${source.name} 복사본`;
      draft.pages.splice(index + 1, 0, next); draft.pages.forEach((item, order) => { item.order = order; });
      if (draft.exportSettings) draft.exportSettings.selectedPageIds.push(next.id);
    });
  };

  const deletePage = (id: string) => {
    if (project.pages.length <= 1) { setToast("프로젝트에는 최소 한 페이지가 필요합니다"); return; }
    mutate((draft) => { draft.pages = draft.pages.filter((item) => item.id !== id); draft.pages.forEach((item, order) => { item.order = order; }); if (draft.exportSettings) draft.exportSettings.selectedPageIds = draft.exportSettings.selectedPageIds.filter((pageId) => pageId !== id); });
    if (currentPageId === id) setCurrentPageId(project.pages.find((item) => item.id !== id)?.id ?? currentPageId);
  };

  const createProject = (name: string, settings: ProjectCanvasSettings, pageCount: number) => {
    const pages = Array.from({ length: pageCount }, (_, index): Page => ({ id: uid(), name: `페이지 ${index + 1}`, order: index, width: settings.canvasWidth, height: settings.canvasHeight, dpi: settings.dpi, background: settings.backgroundColor, backgroundColor: settings.backgroundColor, elements: [] }));
    const fresh: Project = { id: uid(), name, assets: sampleAssets, fonts: DEFAULT_FONTS, canvasSettings: settings, exportSettings: { ...DEFAULT_EXPORT_SETTINGS, selectedPageIds: pages.map((item) => item.id), transparentBackground: settings.transparentBackground, gapColor: settings.backgroundColor }, pages };
    setProject(fresh);
    setCurrentPageId(fresh.pages[0].id);
    setSelectedId(null);
    setPast([]);
    setFuture([]);
    setDialog(null);
    setToast("새 프로젝트를 만들었습니다");
  };

  const exportImage = async (options: SinglePageExportOptions) => {
    setIsExporting(true);
    try {
      const canvas = await createSupersampledPageExport(page, project.assets, options);
      const blob = await canvasToBlob(canvas, options.format, options.quality);
      downloadBlob(blob, `${project.name.replace(/\s+/g, "-") || "comic"}-${page.name}.${options.format === "jpeg" ? "jpg" : options.format}`);
      setIsExporting(false);
      setDialog(null);
      setToast(`${canvas.width} × ${canvas.height}px ${options.supersamplingScale}배 슈퍼샘플링 ${options.format.toUpperCase()}로 내보냈습니다`);
    } catch (error) {
      setIsExporting(false);
      setToast(error instanceof Error ? error.message : "이미지를 내보내지 못했습니다");
    }
  };

  const exportWebtoon = async (settings: WebtoonExportSettings) => {
    const plan = buildWebtoonPlan(project.pages, settings);
    if (!plan.pages.length) return;
    setIsExporting(true);
    try {
      const makeSegment = async (startY: number, endY: number) => {
        const supersamplingScale = settings.supersamplingScale ?? 2;
        const targetWidth = Math.round(plan.width); const targetHeight = Math.round(endY - startY);
        const { canvas, ctx } = createHighQualityCanvas(targetWidth * supersamplingScale, targetHeight * supersamplingScale);
        const transparent = settings.transparentBackground && settings.format !== "jpeg";
        if (!transparent) { ctx.fillStyle = settings.gapColor; ctx.fillRect(0, 0, canvas.width, canvas.height); }
        for (const item of plan.pages) {
          if (item.y + item.height < startY || item.y > endY) continue;
          const x = (plan.width - item.width) / 2;
          ctx.save(); ctx.beginPath(); ctx.rect(0, 0, canvas.width, canvas.height); ctx.clip();
          await renderPageToContext(ctx, item.page, project.assets, item.scale * supersamplingScale, x * supersamplingScale, (item.y - startY) * supersamplingScale, transparent);
          ctx.restore();
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        }
        return downsampleCanvas(canvas, targetWidth, targetHeight);
      };
      const shouldSplit = settings.autoSplit && plan.height > settings.maxSegmentHeight;
      const ranges: { start: number; end: number }[] = [];
      if (!shouldSplit) ranges.push({ start: 0, end: plan.height });
      else {
        let start = 0;
        while (start < plan.height) {
          const ideal = Math.min(plan.height, start + settings.maxSegmentHeight);
          const boundaries = plan.pages.map((item) => item.y + item.height + settings.pageGap).filter((position) => position > start && position <= ideal);
          const end = settings.preferPageBoundary && boundaries.length ? Math.max(...boundaries) : ideal;
          ranges.push({ start, end: Math.min(plan.height, end) }); start = end;
        }
      }
      const extension = settings.format === "jpeg" ? "jpg" : settings.format;
      const blobs = [] as { name: string; blob: Blob }[];
      for (let index = 0; index < ranges.length; index++) {
        const canvas = await makeSegment(ranges[index].start, ranges[index].end);
        blobs.push({ name: `${project.name.replace(/\s+/g, "-") || "webtoon"}_${String(index + 1).padStart(3, "0")}.${extension}`, blob: await canvasToBlob(canvas, settings.format, settings.quality) });
      }
      if (blobs.length === 1) downloadBlob(blobs[0].blob, blobs[0].name);
      else downloadBlob(await zipBlobs(blobs), `${project.name.replace(/\s+/g, "-") || "webtoon"}-segments.zip`);
      mutate((draft) => { draft.exportSettings = settings; });
      setIsExporting(false); setDialog(null); setToast(`웹툰 ${Math.round(plan.width)} × ${Math.round(plan.height)}px · ${blobs.length}개 파일로 내보냈습니다`);
    } catch {
      setIsExporting(false); setToast("웹툰 내보내기 중 오류가 발생했습니다");
    }
  };

  const toggleVisibility = (id: string) => {
    const element = page.elements.find((item) => item.id === id);
    if (!element) return;
    updateElement(id, { visible: !element.visible });
  };

  const moveLayer = (id: string, direction: "up" | "down") => {
    mutate((draft) => {
      const elements = getActivePage(draft, currentPageId).elements;
      const index = elements.findIndex((element) => element.id === id);
      const nextIndex = direction === "up" ? Math.min(index + 1, elements.length - 1) : Math.max(index - 1, 0);
      [elements[index], elements[nextIndex]] = [elements[nextIndex], elements[index]];
    });
  };

  const handlePanelContextAction = (action: "edit" | "rectangle" | "trapezoid" | "triangle" | "diamond" | "polygon" | "front" | "back" | "duplicate" | "delete") => {
    if (!contextMenu) return;
    const panelId = contextMenu.panelId;
    setContextMenu(null);
    setSelectedId(panelId); setSelectedPanelIds([panelId]);
    if (action === "edit") {
      setImageEditingPanelId(null);
      setShapeEditingPanelId(panelId);
      setSelectedVertex(null);
      setToast("꼭짓점을 드래그해 모양을 편집하세요 · 더블 클릭/우클릭으로 꼭짓점 추가");
      return;
    }
    if (action === "rectangle" || action === "trapezoid" || action === "triangle" || action === "diamond" || action === "polygon") {
      setPanelShape(panelId, action);
      setShapeEditingPanelId(null);
      setSelectedVertex(null);
      return;
    }
    if (action === "front" || action === "back") {
      mutate((draft) => {
        const elements = getActivePage(draft, currentPageId).elements;
        const index = elements.findIndex((element) => element.id === panelId);
        if (index < 0) return;
        const [panel] = elements.splice(index, 1);
        if (action === "front") elements.push(panel);
        else elements.unshift(panel);
      });
      return;
    }
    if (action === "duplicate") {
      duplicateElementById(panelId);
      return;
    }
    deleteElementById(panelId);
  };

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.target as HTMLElement)?.tagName === "INPUT" || (event.target as HTMLElement)?.tagName === "TEXTAREA") return;
      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "c") { event.preventDefault(); copySelectedElements(); return; }
      if (modifier && event.key.toLowerCase() === "v") { event.preventDefault(); pasteClipboard(); return; }
      if (event.ctrlKey && event.key.toLowerCase() === "z") { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      if (event.ctrlKey && event.key.toLowerCase() === "s") { event.preventDefault(); setToast("자동 저장되었습니다"); }
      if (event.ctrlKey && event.key.toLowerCase() === "d") { event.preventDefault(); duplicateSelected(); }
      if (event.key === "Delete") { event.preventDefault(); if (!removeSelectedVertex()) deleteSelected(); }
      if (event.key === "Escape") { setShapeEditingPanelId(null); setImageEditingPanelId(null); setSelectedVertex(null); setContextMenu(null); if (viewMode === "fullscreen-preview") setViewMode("webtoon-preview"); }
      if (viewMode !== "edit-page" && event.ctrlKey && event.key === "0") { event.preventDefault(); setZoom(.76); }
      if (viewMode !== "edit-page" && event.ctrlKey && event.key === "1") { event.preventDefault(); setZoom(1); }
      if (event.key.toLowerCase() === "b") addBalloon();
      if (event.key.toLowerCase() === "t") addText("text");
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [copySelectedElements, deleteSelected, duplicateSelected, pasteClipboard, redo, removeSelectedVertex, undo, viewMode]);

  const applyComicEffect = useCallback((preset: string) => {
    const panel = page.elements.find((element): element is PanelElement => element.id === effectLibraryPanelId && element.type === "panel");
    if (!panel) return;
    const layer = makePanelEffectLayer("vector", preset);
    updateElement(panel.id, withPanelLayers(panel, [layer, ...panelLayersFor(panel)], layer.id));
    setSelectedId(panel.id);
    setImageEditingPanelId(null);
    setEffectLibraryPanelId(null);
    setToast(`${comicEffectPresetName(preset)} 효과를 최상단 레이어에 적용했습니다`);
  }, [effectLibraryPanelId, page.elements, updateElement]);

  return (
    <main className={`app-shell ${viewMode === "edit-page" ? "" : "previewing"} ${adaptivePanel ? `adaptive-panel-${adaptivePanel}` : ""}`}>
      <header className="topbar">
        <div className="brand"><span className="brand-mark"><PanelTop size={20} /></span><span>컷스튜디오</span><small>BETA</small></div>
        <nav className="menu-nav"><button onClick={() => setDialog("new")}>새 프로젝트</button><button onClick={() => setDialog("export")}>현재 페이지 내보내기</button><button onClick={() => setDialog("webtoon-export")}>웹툰으로 내보내기</button><button onClick={saveProjectFile}>프로젝트 저장</button></nav>
        <div className="project-title"><span className="project-dot" />{project.name}</div>
        <div className="top-actions"><span className="save-status"><span />{toast}</span><button className="top-icon" onClick={undo} disabled={!past.length} title="실행 취소"><Undo2 size={18} /></button><button className="top-icon" onClick={redo} disabled={!future.length} title="다시 실행"><Redo2 size={18} /></button><button className="top-icon" onClick={copySelectedElements} disabled={!selected && !selectedPanelIds.length} title="복사 (Ctrl+C)" aria-label="복사"><Copy size={18} /></button><button className="top-icon" onClick={pasteClipboard} disabled={!clipboardCount} title="붙여넣기 (Ctrl+V)" aria-label="붙여넣기"><ClipboardPaste size={18} /></button><button className="top-button" onClick={() => setDialog("fonts")}><Type size={16} /> 폰트</button><button className="top-button" onClick={() => enterReadOnlyPreview("page-overview")}><Grid2X2 size={16} /> 전체보기</button><button className="top-button" onClick={() => enterReadOnlyPreview("webtoon-preview")}><MonitorPlay size={16} /> 이어보기</button><button className="primary-button top-export" onClick={() => setDialog("export")}><Download size={16} /> 내보내기</button></div>
      </header>

      <section className={`workspace ${effectLibraryOpen ? "effect-library-open" : ""}`}>
        {adaptivePanel && <button className="adaptive-scrim" aria-label="열린 패널 닫기" onClick={() => setAdaptivePanel(null)} />}
        <aside className="left-sidebar">
          <div className="adaptive-drawer-heading"><div><span>작업 공간</span><strong>페이지와 도구</strong></div><button className="icon-button" aria-label="작업 패널 닫기" onClick={() => setAdaptivePanel(null)}><X size={18} /></button></div>
          <button className="new-page-button" onClick={addPage}><Plus size={16} /> 페이지 추가</button>
          <div className="sidebar-section pages-section"><div className="sidebar-heading"><span>페이지</span><span>{project.pages.length}</span></div>{project.pages.map((item, index) => <button draggable className={`page-card ${currentPageId === item.id ? "selected" : ""}`} key={item.id} onDragStart={() => setDraggedPageId(item.id)} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (draggedPageId) movePageTo(draggedPageId, item.id); setDraggedPageId(null); }} onClick={() => { setCurrentPageId(item.id); setSelectedId(null); setAdaptivePanel(null); }}><GripVertical size={12} /><span className="page-thumb"><span style={{ width: `${Math.min(72, (item.width / item.height) * 70)}px` }} /></span><strong>{item.name}</strong><small>{index + 1}</small></button>)}</div>
          <div className="sidebar-section"><div className="sidebar-heading"><span>요소 추가</span></div><div className="add-tools"><ToolButton icon={<Square size={17} />} label="컷" onClick={addPanel} /><ToolButton icon={<ImagePlus size={17} />} label="이미지" onClick={() => imageInputRef.current?.click()} /><ToolButton icon={<CircleDot size={17} />} label="말풍선" onClick={() => addBalloon()} /><ToolButton icon={<Type size={17} />} label="텍스트" onClick={() => addText("text")} /><ToolButton icon={<Volume2 size={17} />} label="효과음" onClick={() => addText("sfx")} /><ToolButton icon={<Sparkles size={17} />} label="효과" onClick={() => addText("sfx")} /></div></div>
          <div className="sidebar-section"><div className="sidebar-heading"><span>빠른 레이아웃</span><button onClick={() => applyTemplate("4")}>전체보기</button></div><div className="layout-buttons"><button onClick={() => applyTemplate("2")}><span className="layout-2" />2컷</button><button onClick={() => applyTemplate("3")}><span className="layout-3" />3컷</button><button onClick={() => applyTemplate("4")}><span className="layout-4" />4컷</button></div></div>
          <div className="sidebar-section asset-section"><div className="sidebar-heading"><span>프로젝트 자료</span><button onClick={() => imageInputRef.current?.click()}><Plus size={14} /></button></div><div className="asset-grid">{project.assets.slice(-6).map((asset) => <button className="asset-thumb" key={asset.id} title={`${asset.name} — 선택한 컷의 최상단 이미지 레이어로 추가`} onClick={() => { if (selected?.type === "panel") { const layer = makePanelImageLayer(imageSource(asset) ?? "", asset.id, asset.name); updateElement(selected.id, withPanelLayers(selected, [layer, ...panelLayersFor(selected)], layer.id)); setToast(`${asset.name}을 최상단 이미지 레이어로 추가했습니다`); } else setToast("먼저 이미지를 넣을 컷을 선택하세요"); }}><img src={asset.previewSource ?? imageSource(asset)} alt="" /></button>)}</div></div>
          <div className="sidebar-footer"><button onClick={() => setDialog("new")}><PanelTop size={16} /> 새 프로젝트</button><button onClick={() => projectInputRef.current?.click()}><FolderOpen size={16} /> 불러오기</button><button onClick={saveProjectFile}><Save size={16} /> 프로젝트 저장</button><button onClick={() => setDialog("fonts")}><Type size={16} /> 폰트 관리</button><button onClick={() => enterReadOnlyPreview("page-overview")}><Grid2X2 size={16} /> 전체 페이지 보기</button></div>
        </aside>

        {viewMode === "edit-page" ? <>
        <CanvasEditor
          page={page}
          selectedId={selectedId}
          selectedPanelIds={selectedPanelIds}
          setSelectedId={selectCanvasElement}
          moveElement={(id, x, y) => updateElement(id, { x, y })}
          zoom={zoom}
          setZoom={setZoom}
          showGrid={showGrid}
          preview={isExporting}
          stageRef={stageRef}
          onScale={setCanvasScale}
          onDropImage={importImageFile}
          shapeEditingPanelId={shapeEditingPanelId}
          selectedVertex={selectedVertex}
          imageEditingPanelId={imageEditingPanelId}
          onPanelInteractionStart={beginPanelInteraction}
          onPanelPreview={previewPanel}
          onPanelInteractionEnd={finishPanelInteraction}
          onVertexSelect={setSelectedVertex}
          onVertexMove={previewVertexMove}
          onVertexAdd={addVertex}
          onPanelContext={(panelId, x, y) => { if (!selectedId) selectCanvasElement(panelId); setContextMenu({ panelId, x, y }); }}
          onExitShapeEdit={() => { setShapeEditingPanelId(null); setImageEditingPanelId(null); setSelectedVertex(null); setContextMenu(null); }}
          onImageMove={(panelId, layerId, offsetX, offsetY) => { const target = page.elements.find((element): element is PanelElement => element.id === panelId && element.type === "panel"); if (target) previewPanel(withPanelLayers(target, panelLayersFor(target).map((layer) => layer.id === layerId && layer.type === "image" ? { ...layer, offsetX, offsetY } : layer), layerId)); }}
          onImageScale={(panelId, layerId, scale) => { const target = page.elements.find((element): element is PanelElement => element.id === panelId && element.type === "panel"); if (target) previewPanel(withPanelLayers(target, panelLayersFor(target).map((layer) => layer.id === layerId && layer.type === "image" ? { ...layer, scale } : layer), layerId)); }}
          onImageEnter={(panelId) => { setSelectedId(panelId); setShapeEditingPanelId(null); setSelectedVertex(null); setImageEditingPanelId(panelId); setToast("이미지 레이어 편집 중 · 드래그로 이동, 휠 또는 주황색 핸들로 확대/축소"); }}
          onPanelLayerSelect={(panelId, layerId) => { const target = page.elements.find((element): element is PanelElement => element.id === panelId && element.type === "panel"); if (!target) return; updateElement(panelId, withPanelLayers(target, panelLayersFor(target), layerId)); selectCanvasElement(panelId); setImageEditingPanelId(null); setToast("효과 레이어를 선택했습니다"); }}
          onBalloonResize={(balloon) => updateElement(balloon.id, balloon)}
          onBalloonTail={(balloon) => updateElement(balloon.id, balloon)}
          onAlignPanels={alignPanels}
          onDistributePanels={distributePanels}
          onApplyPanelGap={(axis, value) => distributePanels(axis, value)}
          smartGuides={smartGuides}
          snapEnabled={snapEnabled}
          onSnapToggle={() => setSnapEnabled((value) => !value)}
          onPanelMovePreview={previewPanelMove}
          onPanelMoveEnd={() => { finishPanelInteraction(); setSmartGuides([]); }}
        />

        {effectLibraryOpen && <EffectLibraryPanel onApply={applyComicEffect} onClose={() => setEffectLibraryPanelId(null)} />}

        <PropertiesPanel
          element={selected}
          update={(patch) => selected && updateElement(selected.id, patch)}
          remove={deleteSelected}
          uploadImage={() => imageInputRef.current?.click()}
          uploadCustomBubble={() => bubbleInputRef.current?.click()}
          imageEditing={Boolean(selected?.type === "panel" && imageEditingPanelId === selected.id)}
          onToggleImageEditing={() => {
            if (selected?.type !== "panel") return;
            const activeLayer = panelLayersFor(selected).find((layer) => layer.id === selected.activePanelLayerId);
            if (activeLayer?.type !== "image") { setToast("컷 내부 레이어에서 이동할 이미지 레이어를 먼저 선택하세요"); return; }
            setShapeEditingPanelId(null);
            setSelectedVertex(null);
            const willEdit = imageEditingPanelId !== selected.id;
            setImageEditingPanelId(willEdit ? selected.id : null);
            setToast(willEdit ? "이미지 위치 편집 중 · 컷 안에서 왼쪽 버튼으로 끌어 이동하세요" : "이미지 위치 편집을 종료했습니다");
          }}
          onStartShapeEditing={() => {
            if (selected?.type !== "panel") return;
            setImageEditingPanelId(null);
            setShapeEditingPanelId(selected.id);
            setSelectedVertex(null);
            setToast("꼭짓점을 드래그해 모양을 편집하세요 · Delete로 선택 꼭짓점 삭제");
          }}
          onOpenEffectLibrary={() => {
            if (selected?.type !== "panel") return;
            setImageEditingPanelId(null);
            setEffectLibraryPanelId(selected.id);
          }}
          onOpenRemoveBackground={(layer) => openLayerProcessing("remove-background", layer)}
          onOpenUpscale={(layer) => openLayerProcessing("upscale", layer)}
          onClose={() => setAdaptivePanel(null)}
          fonts={project.fonts ?? DEFAULT_FONTS}
        />
        </> : <ProjectPreview
          mode={viewMode}
          pages={project.pages}
          assets={project.assets}
          settings={project.exportSettings ?? DEFAULT_EXPORT_SETTINGS}
          selectedPages={selectedPageIds}
          onSelectPage={(id) => { setCurrentPageId(id); setSelectedId(null); setViewMode("edit-page"); }}
          onTogglePage={(id) => setSelectedPageIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id])}
          onMovePage={movePage}
          onAddPage={addPage}
          onDuplicatePage={duplicatePage}
          onDeletePage={deletePage}
          onBack={() => setViewMode("edit-page")}
          onFullscreen={() => setViewMode("fullscreen-preview")}
          previewZoom={previewZoom}
          setPreviewZoom={setPreviewZoom}
          gapMode={continuousGapMode}
          setGapMode={setContinuousGapMode}
        />}
      </section>

      {viewMode === "edit-page" && <section className="bottom-panel">
        <div className="bottom-heading"><div><Layers3 size={16} /><strong>레이어</strong><span>{page.elements.length}</span></div><div className="bottom-heading-actions"><button onClick={() => setShowGrid(!showGrid)} className={showGrid ? "grid-active" : ""}><Grid2X2 size={15} /> 격자</button><button className="adaptive-close-button" aria-label="레이어 패널 닫기" onClick={() => setAdaptivePanel(null)}><X size={16} /></button></div></div>
        <div className="layers-list"><LayerTree page={page} selectedId={selectedId} onSelect={(id) => selectCanvasElement(id)} onToggleVisibility={toggleVisibility} onMoveLayer={moveLayer} /></div>
        <div className="statusbar"><span>{page.name} · {project.pages.length}페이지</span><span>{page.width} × {page.height}px</span><span>{page.dpi} DPI</span><button onClick={() => setZoom(0.76)}>화면 맞춤</button><div><button onClick={() => setZoom(Math.max(.5, zoom - .1))}><ZoomOut size={14} /></button><span>{Math.round(zoom * 100)}%</span><button onClick={() => setZoom(Math.min(6, zoom + .1))}><ZoomIn size={14} /></button></div><button className={showGrid ? "active" : ""} onClick={() => setShowGrid(!showGrid)}><Grid2X2 size={14} /> 격자</button></div>
      </section>}

      {viewMode === "edit-page" && <nav className="adaptive-nav" aria-label="태블릿 및 휴대폰 작업 도구">
        <button className={adaptivePanel === "library" ? "active" : ""} onClick={() => toggleAdaptivePanel("library")}><PanelTop size={19} /><span>작업</span></button>
        <button className={adaptivePanel === "layers" ? "active" : ""} onClick={() => toggleAdaptivePanel("layers")}><Layers3 size={19} /><span>레이어</span></button>
        <button className={adaptivePanel === "properties" ? "active" : ""} onClick={() => toggleAdaptivePanel("properties")}><MousePointer2 size={19} /><span>속성</span></button>
        <button onClick={() => enterReadOnlyPreview("webtoon-preview")}><MonitorPlay size={19} /><span>미리보기</span></button>
        <button className="adaptive-export-action" onClick={() => { setAdaptivePanel(null); setDialog("export"); }}><Download size={19} /><span>내보내기</span></button>
      </nav>}

      <input ref={imageInputRef} hidden type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) importImageFile(file); event.target.value = ""; }} />
      <input ref={bubbleInputRef} hidden type="file" accept="image/svg+xml,image/png,.svg,.png" onChange={(event) => { const file = event.target.files?.[0]; if (file) importCustomBubble(file); event.target.value = ""; }} />
      <input ref={fontInputRef} hidden type="file" accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2" onChange={(event) => { const file = event.target.files?.[0]; if (file) importFontFile(file); event.target.value = ""; }} />
      <input ref={projectInputRef} hidden type="file" accept="application/json,.json" onChange={loadProjectFile} />
      {dialog === "new" && <ProjectDialog onClose={() => setDialog(null)} onCreate={createProject} />}
      {dialog === "export" && <ExportDialog onClose={() => setDialog(null)} onExport={exportImage} page={page} warnings={[...getResolutionWarnings([page], project.assets, { ...(project.exportSettings ?? DEFAULT_EXPORT_SETTINGS), selectedPageIds: [page.id], widthMode: "custom", customWidth: page.width * 2, scale: 1 }), ...getFontWarnings([page], project.fonts ?? DEFAULT_FONTS)]} />}
      {dialog === "webtoon-export" && <WebtoonExportDialog onClose={() => setDialog(null)} onExport={exportWebtoon} pages={project.pages} assets={project.assets} fonts={project.fonts ?? DEFAULT_FONTS} settings={project.exportSettings ?? DEFAULT_EXPORT_SETTINGS} />}
      {dialog === "fonts" && <FontLibraryDialog fonts={project.fonts ?? DEFAULT_FONTS} onClose={() => setDialog(null)} onAdd={() => fontInputRef.current?.click()} onUpdate={updateFontMetadata} onApply={(font) => {
        if (selected?.type !== "balloon" && selected?.type !== "text" && selected?.type !== "sfx") { setToast("먼저 폰트를 적용할 말풍선·텍스트·효과음을 선택하세요"); return; }
        updateElement(selected.id, { fontId: font.fontId, fontFamily: font.fontFamily } as Partial<TextElement | BalloonElement>);
        setToast(`${font.displayName}을 적용했습니다`);
      }} />}
      {dialog === "remove-background" && processingLayer && <RemoveBackgroundDialog layer={processingLayer} onClose={() => { setDialog(null); setProcessingTarget(null); }} onApply={applyLayerMask} />}
      {dialog === "upscale" && processingLayer && <UpscaleDialog layer={processingLayer} onClose={() => { setDialog(null); setProcessingTarget(null); }} onApply={applyUpscale} />}
      {contextMenu && <PanelContextMenu x={contextMenu.x} y={contextMenu.y} onAction={handlePanelContextAction} />}
      {dialog === "preview" && <div className="modal-backdrop"><div className="dialog preview-dialog"><div className="dialog-heading"><div><span className="eyebrow">PREVIEW</span><h2>{page.name} 미리보기</h2></div><button className="icon-button" onClick={() => setDialog(null)}><X size={19} /></button></div><div className="preview-body"><CanvasEditor page={page} selectedId={null} selectedPanelIds={[]} setSelectedId={() => undefined} moveElement={() => undefined} zoom={0.54} setZoom={() => undefined} showGrid={false} preview stageRef={stageRef} onScale={() => undefined} onDropImage={() => undefined} shapeEditingPanelId={null} selectedVertex={null} imageEditingPanelId={null} onPanelInteractionStart={() => undefined} onPanelPreview={() => undefined} onPanelInteractionEnd={() => undefined} onVertexSelect={() => undefined} onVertexMove={() => undefined} onVertexAdd={() => undefined} onPanelContext={() => undefined} onExitShapeEdit={() => undefined} onImageMove={() => undefined} onImageScale={() => undefined} onImageEnter={() => undefined} onPanelLayerSelect={() => undefined} onBalloonResize={() => undefined} onBalloonTail={() => undefined} onAlignPanels={() => undefined} onDistributePanels={() => undefined} onApplyPanelGap={() => undefined} smartGuides={[]} snapEnabled={false} onSnapToggle={() => undefined} onPanelMovePreview={() => undefined} onPanelMoveEnd={() => undefined} /></div></div></div>}
    </main>
  );
}

export default App;

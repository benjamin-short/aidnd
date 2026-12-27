import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  createAdminSprite,
  deleteAdminSprite,
  getAdminSprites,
  saveAdminSprite,
  saveAdminSpriteRoutes,
  type Adventure,
  type CustomSprite,
  type SpriteFrameKey,
  type SpriteRoutes,
  type SpriteTargets,
} from "../clientApi";
import { applySpriteCatalog } from "../spriteStore";

const FRAME_LABELS: { key: SpriteFrameKey; label: string; hint: string }[] = [
  { key: "idle", label: "Idle", hint: "Default standing pose" },
  { key: "walkA", label: "Walk A", hint: "Left step / frame 1" },
  { key: "walkB", label: "Walk B", hint: "Right step / frame 2" },
  { key: "sideIdle", label: "Side Idle", hint: "Optional 3/4 side idle" },
  { key: "sideA", label: "Side A", hint: "Optional side step 1" },
  { key: "sideB", label: "Side B", hint: "Optional side step 2" },
  { key: "flex", label: "Flex", hint: "Optional action / battle cry" },
];

type Tool = "pencil" | "eraser" | "eyedropper" | "fill";
type WalkMode = "bounce" | "step" | "stride" | "hover";

// --- Pixel / ImageData helpers ---

function blankImageData(w: number, h: number): ImageData {
  return new ImageData(w, h);
}

function cloneImageData(img: ImageData): ImageData {
  return new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
}

function imageDataToDataUrl(img: ImageData): string {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d")!;
  ctx.putImageData(img, 0, 0);
  return c.toDataURL("image/png");
}

function dataUrlToImageData(url: string, targetW: number, targetH: number): Promise<ImageData> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = targetW;
      c.height = targetH;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);
      resolve(ctx.getImageData(0, 0, targetW, targetH));
    };
    img.onerror = () => resolve(blankImageData(targetW, targetH));
    img.src = url;
  });
}

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [255, 255, 255, 255];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

function rgbaToHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

function adjustHex(hex: string, amt: number): string {
  const [r, g, b] = hexToRgba(hex);
  const target = amt >= 0 ? 255 : 0;
  const t = Math.abs(amt);
  return rgbaToHex(Math.round(r + (target - r) * t), Math.round(g + (target - g) * t), Math.round(b + (target - b) * t));
}

function shiftImageData(src: ImageData, dx: number, dy: number): ImageData {
  const out = blankImageData(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const sx = x - dx;
      const sy = y - dy;
      if (sx < 0 || sy < 0 || sx >= src.width || sy >= src.height) continue;
      const si = (sy * src.width + sx) * 4;
      const di = (y * src.width + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

function flipImageDataH(src: ImageData): ImageData {
  const out = blankImageData(src.width, src.height);
  for (let y = 0; y < src.height; y++) {
    for (let x = 0; x < src.width; x++) {
      const si = (y * src.width + (src.width - 1 - x)) * 4;
      const di = (y * src.width + x) * 4;
      out.data[di] = src.data[si]!;
      out.data[di + 1] = src.data[si + 1]!;
      out.data[di + 2] = src.data[si + 2]!;
      out.data[di + 3] = src.data[si + 3]!;
    }
  }
  return out;
}

function stripCornerBackground(src: ImageData, tolerance = 28): ImageData {
  const out = cloneImageData(src);
  const d = out.data;
  const br = d[0]!, bg = d[1]!, bb = d[2]!, ba = d[3]!;
  if (ba < 16) return out;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 16) continue;
    const dist = Math.abs(d[i]! - br) + Math.abs(d[i + 1]! - bg) + Math.abs(d[i + 2]! - bb);
    if (dist <= tolerance * 3) {
      d[i] = 0;
      d[i + 1] = 0;
      d[i + 2] = 0;
      d[i + 3] = 0;
    }
  }
  return out;
}

function addOutlineToImageData(src: ImageData, outlineHex = "#161022"): ImageData {
  const out = cloneImageData(src);
  const [or, og, ob] = hexToRgba(outlineHex);
  const w = src.width, h = src.height;
  const alphaAt = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src.data[(y * w + x) * 4 + 3]!);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (src.data[idx + 3]! > 10) continue;
      if (alphaAt(x - 1, y) > 10 || alphaAt(x + 1, y) > 10 || alphaAt(x, y - 1) > 10 || alphaAt(x, y + 1) > 10) {
        out.data[idx] = or;
        out.data[idx + 1] = og;
        out.data[idx + 2] = ob;
        out.data[idx + 3] = 255;
      }
    }
  }
  return out;
}

function anchorBottomCenter(src: ImageData): ImageData {
  const w = src.width, h = src.height;
  let minX = w, maxX = -1, minY = h, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src.data[(y * w + x) * 4 + 3]! > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return src;
  const bw = maxX - minX + 1;
  const dx = Math.floor((w - bw) / 2) - minX;
  const dy = h - 1 - maxY;
  return shiftImageData(src, dx, dy);
}

/**
 * Automatic walk-cycle generator from a single Idle frame.
 * Splits at `hipRow` so upper body bobs cleanly while left/right legs alternate steps.
 */
function generateWalkPair(
  idle: ImageData,
  hipRow: number,
  mode: WalkMode,
  armSwing: boolean,
): { a: ImageData; b: ImageData } {
  const w = idle.width, h = idle.height;
  const midX = Math.floor(w / 2);

  // Find bounding box of opaque content to detect arm columns
  let minX = w, maxX = -1, minY = h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (idle.data[(y * w + x) * 4 + 3]! > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
      }
    }
  }
  const armStartY = Math.max(minY, Math.floor(minY + (hipRow - minY) * 0.48));
  const armPad = Math.max(2, Math.floor((maxX - minX + 1) * 0.22));

  const buildFrame = (side: -1 | 1): ImageData => {
    const out = blankImageData(w, h);
    const copyPx = (sx: number, sy: number, dx: number, dy: number) => {
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) return;
      if (dx < 0 || dy < 0 || dx >= w || dy >= h) return;
      const si = (sy * w + sx) * 4;
      if (idle.data[si + 3]! <= 10) return;
      const di = (dy * w + dx) * 4;
      out.data[di] = idle.data[si]!;
      out.data[di + 1] = idle.data[si + 1]!;
      out.data[di + 2] = idle.data[si + 2]!;
      out.data[di + 3] = idle.data[si + 3]!;
    };

    if (mode === "hover") {
      const floatY = side < 0 ? -1 : 1;
      for (let y = 0; y < h; y++) {
        const swayX = y >= hipRow ? (side < 0 ? -1 : 1) : 0;
        for (let x = 0; x < w; x++) copyPx(x, y, x + swayX, y + floatY);
      }
      return out;
    }

    const torsoBob = mode === "bounce" || mode === "stride" ? -1 : 0;

    // Upper body (above hipRow)
    for (let y = 0; y < hipRow; y++) {
      for (let x = 0; x < w; x++) {
        let ay = torsoBob;
        if (armSwing && y >= armStartY) {
          const isLeftArm = x <= minX + armPad;
          const isRightArm = x >= maxX - armPad;
          if (isLeftArm) ay += side < 0 ? 1 : -1;
          else if (isRightArm) ay += side < 0 ? -1 : 1;
        }
        copyPx(x, y, x, y + ay);
      }
    }

    // Lower body / legs (at or below hipRow)
    if (mode === "stride") {
      // Side-facing stride: front/left half steps forward, other half steps back
      const lift = -1;
      for (let y = hipRow; y < h; y++) {
        const t = (y - hipRow) / Math.max(1, h - 1 - hipRow);
        const shiftL = Math.round((side < 0 ? 2 : -2) * t);
        const shiftR = Math.round((side < 0 ? -2 : 2) * t);
        for (let x = 0; x < w; x++) {
          const isLeft = x < midX;
          const dx = isLeft ? shiftL : shiftR;
          const dy = (isLeft ? side < 0 : side > 0) && y > hipRow + 1 ? lift : 0;
          copyPx(x, y, x + dx, y + dy);
        }
      }
    } else {
      // Front-facing alternating leg lift + subtle knee kick
      const liftAmount = mode === "bounce" ? 2 : 1;
      for (let y = hipRow; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const isLeft = x < midX;
          const activeHalf = side < 0 ? isLeft : !isLeft;
          const dy = activeHalf ? -liftAmount : 0;
          const dx = activeHalf && y >= h - 3 ? (isLeft ? -1 : 1) : 0;
          copyPx(x, y, x + dx, y + dy);
        }
      }
    }

    return out;
  };

  return { a: buildFrame(-1), b: buildFrame(1) };
}

function extractPalette(frames: Partial<Record<SpriteFrameKey, ImageData>>): string[] {
  const seen = new Set<string>();
  for (const img of Object.values(frames)) {
    if (!img) continue;
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i + 3]! < 128) continue;
      seen.add(rgbaToHex(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!));
      if (seen.size >= 36) return [...seen];
    }
  }
  return [...seen];
}

// --- Component ---

export function SpriteStudio({
  adventureFilter = "all",
  adventures = [],
}: {
  adventureFilter?: string;
  adventures?: Adventure[];
} = {}) {
  const [sprites, setSprites] = useState<CustomSprite[]>([]);
  const [routes, setRoutes] = useState<SpriteRoutes>({ npcs: {}, monsters: {}, races: {} });
  const [targets, setTargets] = useState<SpriteTargets>({ npcs: [], monsters: [], races: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [newSpriteName, setNewSpriteName] = useState("");
  const [draftMeta, setDraftMeta] = useState<{
    id: string;
    name: string;
    adventure: string;
    width: number;
    height: number;
    playable: boolean;
    fps: number;
  } | null>(null);
  const [framePixels, setFramePixels] = useState<Partial<Record<SpriteFrameKey, ImageData>>>({});
  const [activeFrame, setActiveFrame] = useState<SpriteFrameKey>("idle");
  const [history, setHistory] = useState<Partial<Record<SpriteFrameKey, ImageData[]>>>({});
  const [redoStack, setRedoStack] = useState<Partial<Record<SpriteFrameKey, ImageData[]>>>({});

  // Editor tools
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState("#e8c050");
  const [mirrorX, setMirrorX] = useState(false);
  const [zoom, setZoom] = useState(9);

  // Walk generator controls
  const [hipRow, setHipRow] = useState(26);
  const [walkMode, setWalkMode] = useState<WalkMode>("bounce");
  const [armSwing, setArmSwing] = useState(true);
  const [showHipGuide, setShowHipGuide] = useState(true);

  // Upload / import options
  const [importKind, setImportKind] = useState<"single" | "sheet">("single");
  const [sheetCols, setSheetCols] = useState(3);
  const [sheetRows, setSheetRows] = useState(1);
  const [stripBgOnImport, setStripBgOnImport] = useState(true);
  const [trimOnImport, setTrimOnImport] = useState(true);
  const [outlineOnImport, setOutlineOnImport] = useState(false);
  const [importTargetW, setImportTargetW] = useState<number>(32);
  const [importTargetH, setImportTargetH] = useState<number>(42);
  const [keepNativeSize, setKeepNativeSize] = useState(false);

  // Preview animation controls
  const [animPlaying, setAnimPlaying] = useState(true);
  const [previewFacing, setPreviewFacing] = useState<-1 | 0 | 1>(0);
  const [previewActive, setPreviewActive] = useState(false);
  const [animPhase, setAnimPhase] = useState(0);

  const editorCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const paintingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminSprites();
      setSprites(data.sprites);
      setRoutes(data.routes);
      setTargets(data.targets);
      applySpriteCatalog(data.sprites, data.routes);
      setSelectedId((cur) => (cur && data.sprites.some((s) => s.id === cur) ? cur : data.sprites[0]?.id ?? null));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const visibleSprites = useMemo(() => {
    const sorted = [...sprites].sort((a, b) => a.name.localeCompare(b.name));
    if (adventureFilter === "all") return sorted;
    // Adventure-specific sprites first, followed by "all"/shared sprites
    const matching = sorted.filter((s) => (s.adventure ?? "all") === adventureFilter);
    const shared = sorted.filter((s) => !s.adventure || s.adventure === "all");
    return [...matching, ...shared];
  }, [sprites, adventureFilter]);

  const visibleNpcTargets = useMemo(() => {
    const activeAdv = adventures.find((a) => a.id === adventureFilter);
    const dmLabel = activeAdv
      ? `DM / Narrator (${activeAdv.difficulties.map((d) => d.dmName).join(" / ")})`
      : "DM / Narrator";
    const list = targets.npcs.map((n) => (n.id === "dm" ? { ...n, name: dmLabel } : n));
    if (adventureFilter === "all") return list;
    return list.filter((n) => n.id === "dm" || n.adventure === adventureFilter || !n.adventure);
  }, [targets.npcs, adventureFilter, adventures]);

  const selectedSprite = useMemo(
    () => visibleSprites.find((s) => s.id === selectedId) ?? sprites.find((s) => s.id === selectedId) ?? null,
    [visibleSprites, sprites, selectedId],
  );

  // Decode selected sprite's PNG frames into ImageData for editing
  useEffect(() => {
    if (!selectedSprite) {
      setDraftMeta(null);
      setFramePixels({});
      return;
    }
    setDraftMeta({
      id: selectedSprite.id,
      name: selectedSprite.name,
      adventure: selectedSprite.adventure ?? "all",
      width: selectedSprite.width,
      height: selectedSprite.height,
      playable: selectedSprite.playable,
      fps: selectedSprite.fps || 95,
    });
    setHipRow(Math.round(selectedSprite.height * 0.62));
    setHistory({});
    setRedoStack({});
    setActiveFrame("idle");

    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        FRAME_LABELS.map(async ({ key }) => {
          const url = selectedSprite.frames[key];
          if (!url) return [key, undefined] as const;
          return [key, await dataUrlToImageData(url, selectedSprite.width, selectedSprite.height)] as const;
        }),
      );
      if (cancelled) return;
      const next: Partial<Record<SpriteFrameKey, ImageData>> = {};
      for (const [k, v] of entries) {
        if (v) next[k] = v;
      }
      if (!next.idle) next.idle = blankImageData(selectedSprite.width, selectedSprite.height);
      setFramePixels(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedSprite]);

  // Animation loop for live preview
  useEffect(() => {
    if (!animPlaying) return;
    const ms = draftMeta?.fps ?? 95;
    const timer = window.setInterval(() => setAnimPhase((p) => (p + 1) % 4), ms);
    return () => window.clearInterval(timer);
  }, [animPlaying, draftMeta?.fps]);

  const currentImg = useMemo(() => {
    if (!draftMeta) return null;
    return framePixels[activeFrame] ?? blankImageData(draftMeta.width, draftMeta.height);
  }, [framePixels, activeFrame, draftMeta]);

  const palette = useMemo(() => extractPalette(framePixels), [framePixels]);

  // Draw pixel editor canvas
  useEffect(() => {
    const c = editorCanvasRef.current;
    if (!c || !draftMeta || !currentImg) return;
    const w = draftMeta.width;
    const h = draftMeta.height;
    c.width = w * zoom;
    c.height = h * zoom;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;

    // Checkerboard
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#242230" : "#2f2c3d";
        ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
      }
    }

    // Pixels
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const a = currentImg.data[i + 3]!;
        if (a < 8) continue;
        ctx.fillStyle = `rgba(${currentImg.data[i]},${currentImg.data[i + 1]},${currentImg.data[i + 2]},${a / 255})`;
        ctx.fillRect(x * zoom, y * zoom, zoom, zoom);
      }
    }

    // Grid lines at zoom >= 7
    if (zoom >= 7) {
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x++) {
        ctx.beginPath();
        ctx.moveTo(x * zoom + 0.5, 0);
        ctx.lineTo(x * zoom + 0.5, h * zoom);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * zoom + 0.5);
        ctx.lineTo(w * zoom, y * zoom + 0.5);
        ctx.stroke();
      }
    }

    // Mirror center guide
    if (mirrorX) {
      ctx.strokeStyle = "rgba(118, 242, 255, 0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo((w / 2) * zoom, 0);
      ctx.lineTo((w / 2) * zoom, h * zoom);
      ctx.stroke();
    }

    // Hip split guide for auto walk generator
    if (showHipGuide) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 196, 86, 0.85)";
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, hipRow * zoom);
      ctx.lineTo(w * zoom, hipRow * zoom);
      ctx.stroke();
      ctx.restore();
    }
  }, [currentImg, draftMeta, zoom, mirrorX, showHipGuide, hipRow]);

  // Draw live in-game world preview (2x art pixel scale on tavern planks!)
  useEffect(() => {
    const c = previewCanvasRef.current;
    if (!c || !draftMeta) return;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    const cw = c.width;
    const ch = c.height;

    // Tavern planks backdrop
    ctx.fillStyle = "#2b2f28";
    ctx.fillRect(0, 0, cw, ch);
    for (let y = 0; y < ch; y += 16) {
      ctx.fillStyle = y % 32 === 0 ? "#31362e" : "#282c25";
      ctx.fillRect(0, y, cw, 14);
      ctx.fillStyle = "#191c17";
      ctx.fillRect(0, y + 14, cw, 2);
    }

    const walkStep = animPhase === 1 ? "a" : animPhase === 3 ? "b" : "idle";
    const order: SpriteFrameKey[] =
      previewFacing !== 0
        ? walkStep === "a"
          ? ["sideA", "walkA", "sideIdle", "idle"]
          : walkStep === "b"
            ? ["sideB", "walkB", "sideIdle", "idle"]
            : ["sideIdle", "idle"]
        : walkStep === "a"
          ? ["walkA", "idle"]
          : walkStep === "b"
            ? ["walkB", "idle"]
            : ["idle"];

    let img: ImageData | undefined;
    for (const k of order) {
      if (framePixels[k]) {
        img = framePixels[k];
        break;
      }
    }
    if (!img) return;

    const scale = 2; // matches PX = 2 in sceneRender.ts
    const bob = animPlaying && walkStep === "idle" ? 2 : 0;
    const feetY = ch - 20 - bob;
    const cx = Math.floor(cw / 2);

    // Contact shadow
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = "#05070a";
    ctx.beginPath();
    ctx.ellipse(cx, ch - 20, 14, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const temp = document.createElement("canvas");
    temp.width = img.width;
    temp.height = img.height;
    const tctx = temp.getContext("2d")!;
    tctx.putImageData(previewActive ? addOutlineToImageData(img, "#6eff8c") : img, 0, 0);

    ctx.save();
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const dx = Math.round(cx - drawW / 2);
    const dy = Math.round(feetY - drawH);
    if (previewFacing < 0) {
      ctx.translate(dx + drawW, dy);
      ctx.scale(-1, 1);
      ctx.drawImage(temp, 0, 0, drawW, drawH);
    } else {
      ctx.drawImage(temp, dx, dy, drawW, drawH);
    }
    ctx.restore();

    // Nameplate preview
    ctx.font = 'bold 9px "Press Start 2P", monospace';
    ctx.textAlign = "center";
    ctx.fillStyle = "#0b0e12";
    ctx.fillText(draftMeta.name, cx + 1, dy - 5);
    ctx.fillStyle = "#f4e4a8";
    ctx.fillText(draftMeta.name, cx, dy - 6);
  }, [framePixels, draftMeta, animPhase, animPlaying, previewFacing, previewActive]);

  const pushFrameEdit = useCallback(
    (fk: SpriteFrameKey, nextImg: ImageData, recordHistory = true) => {
      setFramePixels((prev) => {
        const cur = prev[fk];
        if (recordHistory && cur) {
          setHistory((h) => ({ ...h, [fk]: [...(h[fk] ?? []).slice(-19), cloneImageData(cur)] }));
          setRedoStack((r) => ({ ...r, [fk]: [] }));
        }
        return { ...prev, [fk]: nextImg };
      });
    },
    [],
  );

  const undo = () => {
    const stack = history[activeFrame];
    if (!stack?.length || !currentImg) return;
    const prev = stack[stack.length - 1]!;
    setHistory((h) => ({ ...h, [activeFrame]: stack.slice(0, -1) }));
    setRedoStack((r) => ({ ...r, [activeFrame]: [...(r[activeFrame] ?? []), cloneImageData(currentImg)] }));
    setFramePixels((fp) => ({ ...fp, [activeFrame]: prev }));
  };

  const redo = () => {
    const stack = redoStack[activeFrame];
    if (!stack?.length || !currentImg) return;
    const next = stack[stack.length - 1]!;
    setRedoStack((r) => ({ ...r, [activeFrame]: stack.slice(0, -1) }));
    setHistory((h) => ({ ...h, [activeFrame]: [...(h[activeFrame] ?? []), cloneImageData(currentImg)] }));
    setFramePixels((fp) => ({ ...fp, [activeFrame]: next }));
  };

  // Pointer painting on the pixel canvas
  const applyToolAt = (clientX: number, clientY: number, isStart: boolean) => {
    const c = editorCanvasRef.current;
    if (!c || !currentImg || !draftMeta) return;
    const rect = c.getBoundingClientRect();
    const x = Math.floor(((clientX - rect.left) / rect.width) * draftMeta.width);
    const y = Math.floor(((clientY - rect.top) / rect.height) * draftMeta.height);
    if (x < 0 || y < 0 || x >= draftMeta.width || y >= draftMeta.height) return;

    const w = draftMeta.width;
    const h = draftMeta.height;
    const idx = (y * w + x) * 4;

    if (tool === "eyedropper") {
      if (currentImg.data[idx + 3]! > 10) {
        setColor(rgbaToHex(currentImg.data[idx]!, currentImg.data[idx + 1]!, currentImg.data[idx + 2]!));
        setTool("pencil");
      }
      return;
    }

    if (tool === "fill") {
      if (!isStart) return;
      const tr = currentImg.data[idx]!, tg = currentImg.data[idx + 1]!, tb = currentImg.data[idx + 2]!, ta = currentImg.data[idx + 3]!;
      const [fr, fg, fb, fa] = hexToRgba(color);
      if (tr === fr && tg === fg && tb === fb && ta === fa) return;
      const next = cloneImageData(currentImg);
      const q: [number, number][] = [[x, y]];
      const visited = new Uint8Array(w * h);
      while (q.length) {
        const [cx, cy] = q.pop()!;
        const p = cy * w + cx;
        if (visited[p]) continue;
        visited[p] = 1;
        const pi = p * 4;
        if (
          Math.abs(next.data[pi]! - tr) > 4 ||
          Math.abs(next.data[pi + 1]! - tg) > 4 ||
          Math.abs(next.data[pi + 2]! - tb) > 4 ||
          Math.abs(next.data[pi + 3]! - ta) > 10
        ) continue;
        next.data[pi] = fr;
        next.data[pi + 1] = fg;
        next.data[pi + 2] = fb;
        next.data[pi + 3] = fa;
        if (cx > 0) q.push([cx - 1, cy]);
        if (cx < w - 1) q.push([cx + 1, cy]);
        if (cy > 0) q.push([cx, cy - 1]);
        if (cy < h - 1) q.push([cx, cy + 1]);
      }
      pushFrameEdit(activeFrame, next, true);
      return;
    }

    const next = cloneImageData(currentImg);
    const paint = (px: number, py: number) => {
      const pi = (py * w + px) * 4;
      if (tool === "eraser") {
        next.data[pi] = 0;
        next.data[pi + 1] = 0;
        next.data[pi + 2] = 0;
        next.data[pi + 3] = 0;
      } else {
        const [r, g, b, a] = hexToRgba(color);
        next.data[pi] = r;
        next.data[pi + 1] = g;
        next.data[pi + 2] = b;
        next.data[pi + 3] = a;
      }
    };
    paint(x, y);
    if (mirrorX) paint(w - 1 - x, y);
    pushFrameEdit(activeFrame, next, isStart);
  };

  // Create new blank sprite
  async function handleNewSprite(nameInput: string) {
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    setError(null);
    setBusy(true);
    try {
      const idle = imageDataToDataUrl(blankImageData(32, 42));
      const { sprite } = await createAdminSprite({
        name: trimmed,
        adventure: adventureFilter,
        width: 32,
        height: 42,
        playable: true,
        fps: 95,
        frames: { idle },
      });
      const nextList = [...sprites, sprite];
      setSprites(nextList);
      applySpriteCatalog(nextList, routes);
      setSelectedId(sprite.id);
      setCreatingNew(false);
      setNewSpriteName("");
      setStatus(`Created "${sprite.name}".`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Delete sprite
  async function handleDeleteSprite(id: string) {
    if (!confirm(`Delete sprite "${id}"? Any routes pointing to it will be cleared.`)) return;
    setError(null);
    setBusy(true);
    try {
      await deleteAdminSprite(id);
      await loadAll();
      setStatus(`Deleted "${id}".`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Save current sprite frames & metadata
  async function handleSaveSprite() {
    if (!draftMeta) return;
    setError(null);
    setBusy(true);
    try {
      const encodedFrames: Partial<Record<SpriteFrameKey, string>> = {};
      for (const { key } of FRAME_LABELS) {
        const img = framePixels[key];
        if (!img) continue;
        // Skip completely empty optional frames (keep idle always)
        let hasOpaque = false;
        for (let i = 3; i < img.data.length; i += 4) {
          if (img.data[i]! > 8) { hasOpaque = true; break; }
        }
        if (key === "idle" || hasOpaque) encodedFrames[key] = imageDataToDataUrl(img);
      }

      const payload: CustomSprite = {
        id: draftMeta.id,
        name: draftMeta.name.trim() || draftMeta.id,
        adventure: draftMeta.adventure || "all",
        width: draftMeta.width,
        height: draftMeta.height,
        playable: draftMeta.playable,
        fps: draftMeta.fps,
        frames: encodedFrames,
      };
      const { sprite } = await saveAdminSprite(draftMeta.id, payload);
      const nextList = sprites.map((s) => (s.id === sprite.id ? sprite : s));
      setSprites(nextList);
      applySpriteCatalog(nextList, routes);
      setStatus(`Saved "${sprite.name}" (${Object.keys(sprite.frames).length} frame(s)).`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Save routes immediately when toggled
  async function updateRoute(bucket: keyof SpriteRoutes, targetId: string, spriteId: string | null) {
    const nextRoutes: SpriteRoutes = {
      npcs: { ...routes.npcs },
      monsters: { ...routes.monsters },
      races: { ...routes.races },
    };
    if (spriteId) nextRoutes[bucket][targetId] = spriteId;
    else delete nextRoutes[bucket][targetId];
    setRoutes(nextRoutes);
    applySpriteCatalog(sprites, nextRoutes);
    try {
      const { routes: saved } = await saveAdminSpriteRoutes(nextRoutes);
      setRoutes(saved);
      applySpriteCatalog(sprites, saved);
      setStatus(`Updated route for ${targetId}.`);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // Upload & import PNG / sprite sheet
  async function handleFileUpload(file: File) {
    if (!draftMeta) return;
    setError(null);
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;

      const cols = importKind === "sheet" ? Math.max(1, sheetCols) : 1;
      const rows = importKind === "sheet" ? Math.max(1, sheetRows) : 1;
      const cellW = Math.floor(srcW / cols);
      const cellH = Math.floor(srcH / rows);

      const targetW = keepNativeSize ? Math.max(8, Math.min(96, cellW)) : Math.max(8, Math.min(96, importTargetW));
      const targetH = keepNativeSize ? Math.max(8, Math.min(96, cellH)) : Math.max(8, Math.min(96, importTargetH));

      const processCell = (sx: number, sy: number, sw: number, sh: number): ImageData => {
        const c = document.createElement("canvas");
        c.width = targetW;
        c.height = targetH;
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingEnabled = false;

        // Preserve aspect ratio centered inside targetW x targetH
        const scale = Math.min(targetW / sw, targetH / sh);
        const dw = Math.max(1, Math.round(sw * scale));
        const dh = Math.max(1, Math.round(sh * scale));
        const ox = Math.floor((targetW - dw) / 2);
        const oy = targetH - dh; // bottom-align feet!
        ctx.drawImage(img, sx, sy, sw, sh, ox, oy, dw, dh);

        let data = ctx.getImageData(0, 0, targetW, targetH);
        if (stripBgOnImport) data = stripCornerBackground(data);
        if (trimOnImport) data = anchorBottomCenter(data);
        if (outlineOnImport) data = addOutlineToImageData(data);
        return data;
      };

      // Update sprite canvas dimensions to match imported art size
      setDraftMeta((m) => (m ? { ...m, width: targetW, height: targetH } : m));
      setHipRow(Math.round(targetH * 0.62));

      if (importKind === "single") {
        const imported = processCell(0, 0, srcW, srcH);
        // Resize existing frames cleanly if dimensions changed
        setFramePixels((prev) => ({
          ...prev,
          [activeFrame]: imported,
        }));
        setStatus(`Imported ${srcW}×${srcH} into "${activeFrame}" at ${targetW}×${targetH} art pixels.`);
      } else {
        const order: SpriteFrameKey[] = ["idle", "walkA", "walkB", "sideIdle", "sideA", "sideB", "flex"];
        const nextFrames: Partial<Record<SpriteFrameKey, ImageData>> = { ...framePixels };
        let count = 0;
        for (let r = 0; r < rows; r++) {
          for (let col = 0; col < cols; col++) {
            const fk = order[count];
            if (!fk) break;
            nextFrames[fk] = processCell(col * cellW, r * cellH, cellW, cellH);
            count++;
          }
        }
        setFramePixels(nextFrames);
        setActiveFrame("idle");
        setStatus(`Sliced ${count} sprite-sheet frame(s) at ${targetW}×${targetH} art pixels.`);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setError("Could not read that image file.");
    };
    img.src = objectUrl;
  }

  function handleGenerateWalk(isSide = false) {
    if (!draftMeta) return;
    const baseKey: SpriteFrameKey = isSide ? (framePixels.sideIdle ? "sideIdle" : "idle") : "idle";
    const base = framePixels[baseKey];
    if (!base) return;
    const mode = isSide ? "stride" : walkMode;
    const { a, b } = generateWalkPair(base, hipRow, mode, armSwing);
    if (isSide) {
      pushFrameEdit("sideA", a, true);
      pushFrameEdit("sideB", b, true);
      setActiveFrame("sideA");
      setPreviewFacing(1);
      setStatus("Generated Side A & Side B walk frames.");
    } else {
      pushFrameEdit("walkA", a, true);
      pushFrameEdit("walkB", b, true);
      setActiveFrame("walkA");
      setPreviewFacing(0);
      setStatus("Generated Walk A & Walk B frames from Idle.");
    }
  }

  function handleResizeCanvas(newW: number, newH: number) {
    if (!draftMeta) return;
    const w = Math.max(8, Math.min(96, Math.round(newW)));
    const h = Math.max(8, Math.min(96, Math.round(newH)));
    setDraftMeta({ ...draftMeta, width: w, height: h });
    setHipRow(Math.min(h - 1, Math.round(h * 0.62)));
    setFramePixels((prev) => {
      const next: Partial<Record<SpriteFrameKey, ImageData>> = {};
      for (const [k, img] of Object.entries(prev) as [SpriteFrameKey, ImageData][]) {
        if (!img) continue;
        const out = blankImageData(w, h);
        const dx = Math.floor((w - img.width) / 2);
        const dy = h - img.height; // keep feet anchored!
        for (let y = 0; y < img.height; y++) {
          for (let x = 0; x < img.width; x++) {
            const tx = x + dx;
            const ty = y + dy;
            if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
            const si = (y * img.width + x) * 4;
            const di = (ty * w + tx) * 4;
            out.data[di] = img.data[si]!;
            out.data[di + 1] = img.data[si + 1]!;
            out.data[di + 2] = img.data[si + 2]!;
            out.data[di + 3] = img.data[si + 3]!;
          }
        }
        next[k] = out;
      }
      return next;
    });
  }

  return (
    <div className="sprite-studio">
      {error && <p className="error">{error}</p>}
      {status && <p className="sprite-status">{status}</p>}

      {loading ? (
        <p className="muted">Loading sprite studio…</p>
      ) : (
        <div className="sprite-studio-grid">
          {/* LEFT: Sprite Library */}
          <aside className="panel sprite-lib">
            <div className="sprite-panel-head">
              <h3>Custom Sprites</h3>
              <button
                type="button"
                className="primary small-btn"
                onClick={() => {
                  setCreatingNew((v) => !v);
                  setNewSpriteName("");
                }}
                disabled={busy}
              >
                + New
              </button>
            </div>
            {creatingNew && (
              <form
                className="mb-new-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleNewSprite(newSpriteName || "New Hero");
                }}
              >
                <label className="field">
                  <span>Sprite name</span>
                  <input
                    value={newSpriteName}
                    onChange={(e) => setNewSpriteName(e.target.value)}
                    placeholder="Knight Errant"
                    autoFocus
                  />
                </label>
                <div className="mb-hub-row">
                  <button type="submit" className="primary small-btn" disabled={busy}>Create</button>
                  <button type="button" className="ghost small-btn" onClick={() => setCreatingNew(false)}>Cancel</button>
                </div>
              </form>
            )}
            {visibleSprites.length === 0 ? (
              <p className="muted small">
                No sprites for this adventure yet. Click <strong>+ New</strong> to upload pixel art or paint one from scratch!
              </p>
            ) : (
              <ul className="mb-list">
                {visibleSprites.map((s) => {
                  const advTitle = s.adventure && s.adventure !== "all"
                    ? adventures.find((a) => a.id === s.adventure)?.title ?? s.adventure
                    : "shared";
                  return (
                  <li key={s.id}>
                    <button
                      type="button"
                      className={`mb-list-item sprite-lib-item ${s.id === selectedId ? "active" : ""}`}
                      onClick={() => {
                        setSelectedId(s.id);
                        setStatus("");
                      }}
                    >
                      {s.frames.idle && (
                        <img
                          src={s.frames.idle}
                          alt=""
                          className="sprite-lib-thumb"
                          style={{ imageRendering: "pixelated" }}
                        />
                      )}
                      <div>
                        <strong>{s.name}</strong>
                        <span className="muted small">
                          {s.width}×{s.height} · {Object.keys(s.frames).length}f · {advTitle}
                        </span>
                      </div>
                    </button>
                  </li>
                  );
                })}
              </ul>
            )}
          </aside>

          {/* CENTER: Import, Pixel Canvas & Walk Generator */}
          <main className="panel sprite-workbench">
            {!draftMeta ? (
              <div className="mb-empty">
                <h3>Select or create a sprite</h3>
                <p className="muted small">
                  Upload any pixel art PNG (or sprite sheet), auto-generate walking frames, refine individual pixels, and route it directly to NPCs, monsters, or playable characters.
                </p>
              </div>
            ) : (
              <>
                {/* Upload / Import Bar */}
                <section className="sprite-import-box">
                  <div className="sprite-import-row">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/webp,image/gif"
                      hidden
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleFileUpload(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      className="primary small-btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      ⬆ Upload Pixel Art / Sheet
                    </button>

                    <select value={importKind} onChange={(e) => setImportKind(e.target.value as "single" | "sheet")}>
                      <option value="single">Single frame → {activeFrame}</option>
                      <option value="sheet">Sprite sheet (slice grid)</option>
                    </select>

                    {importKind === "sheet" && (
                      <span className="sprite-inline-pair">
                        Cols <input type="number" min={1} max={8} value={sheetCols} onChange={(e) => setSheetCols(Number(e.target.value) || 1)} />
                        Rows <input type="number" min={1} max={4} value={sheetRows} onChange={(e) => setSheetRows(Number(e.target.value) || 1)} />
                      </span>
                    )}

                    <label className="sprite-check">
                      <input type="checkbox" checked={keepNativeSize} onChange={(e) => setKeepNativeSize(e.target.checked)} />
                      Keep native px
                    </label>
                    {!keepNativeSize && (
                      <span className="sprite-inline-pair">
                        Target
                        <input type="number" min={8} max={96} value={importTargetW} onChange={(e) => setImportTargetW(Number(e.target.value) || 32)} />
                        ×
                        <input type="number" min={8} max={96} value={importTargetH} onChange={(e) => setImportTargetH(Number(e.target.value) || 42)} />
                      </span>
                    )}
                  </div>

                  <div className="sprite-import-opts">
                    <label className="sprite-check">
                      <input type="checkbox" checked={stripBgOnImport} onChange={(e) => setStripBgOnImport(e.target.checked)} />
                      Strip solid corner background
                    </label>
                    <label className="sprite-check">
                      <input type="checkbox" checked={trimOnImport} onChange={(e) => setTrimOnImport(e.target.checked)} />
                      Bottom-center feet
                    </label>
                    <label className="sprite-check">
                      <input type="checkbox" checked={outlineOnImport} onChange={(e) => setOutlineOnImport(e.target.checked)} />
                      Add 1px dark outline
                    </label>
                  </div>
                </section>

                {/* Frame Tabs */}
                <div className="sprite-frame-tabs">
                  {FRAME_LABELS.map((f) => {
                    const has = Boolean(framePixels[f.key]);
                    return (
                      <button
                        key={f.key}
                        type="button"
                        className={`sprite-frame-tab ${activeFrame === f.key ? "active" : ""} ${has ? "has-data" : ""}`}
                        onClick={() => setActiveFrame(f.key)}
                        title={f.hint}
                      >
                        <span>{f.label}</span>
                        <span className="sprite-dot" aria-hidden="true">{has ? "●" : "○"}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Editor + Preview Split */}
                <div className="sprite-editor-split">
                  <div className="sprite-canvas-col">
                    <div className="sprite-toolbar">
                      {(["pencil", "eraser", "eyedropper", "fill"] as Tool[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`ghost small-btn ${tool === t ? "active" : ""}`}
                          onClick={() => setTool(t)}
                        >
                          {t === "pencil" ? "✏ Draw" : t === "eraser" ? "⌫ Erase" : t === "eyedropper" ? "💧 Pick" : "🪣 Fill"}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`ghost small-btn ${mirrorX ? "active" : ""}`}
                        onClick={() => setMirrorX((v) => !v)}
                        title="Mirror brush horizontally"
                      >
                        ⇆ Mirror
                      </button>
                      <button type="button" className="ghost small-btn" onClick={undo} disabled={!history[activeFrame]?.length}>
                        ↶ Undo
                      </button>
                      <button type="button" className="ghost small-btn" onClick={redo} disabled={!redoStack[activeFrame]?.length}>
                        ↷ Redo
                      </button>
                      <label className="sprite-zoom">
                        Zoom
                        <input type="range" min={5} max={14} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
                      </label>
                    </div>

                    <div className="sprite-canvas-scroll">
                      <canvas
                        ref={editorCanvasRef}
                        className="sprite-editor-canvas"
                        onPointerDown={(e) => {
                          paintingRef.current = true;
                          e.currentTarget.setPointerCapture(e.pointerId);
                          applyToolAt(e.clientX, e.clientY, true);
                        }}
                        onPointerMove={(e) => {
                          if (!paintingRef.current) return;
                          applyToolAt(e.clientX, e.clientY, false);
                        }}
                        onPointerUp={() => {
                          paintingRef.current = false;
                        }}
                      />
                    </div>

                    {/* Frame Manipulation + Palette */}
                    <div className="sprite-frame-actions">
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, shiftImageData(currentImg, -1, 0))}>←</button>
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, shiftImageData(currentImg, 0, -1))}>↑</button>
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, shiftImageData(currentImg, 0, 1))}>↓</button>
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, shiftImageData(currentImg, 1, 0))}>→</button>
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, flipImageDataH(currentImg))}>Flip H</button>
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, addOutlineToImageData(currentImg))}>+ Outline</button>
                      <button type="button" className="ghost small-btn" onClick={() => currentImg && pushFrameEdit(activeFrame, stripCornerBackground(currentImg))}>Strip BG</button>
                      {activeFrame !== "idle" && framePixels.idle && (
                        <button type="button" className="ghost small-btn" onClick={() => pushFrameEdit(activeFrame, cloneImageData(framePixels.idle!))}>
                          Copy Idle
                        </button>
                      )}
                      {activeFrame !== "idle" && (
                        <button
                          type="button"
                          className="ghost small-btn danger"
                          onClick={() => {
                            setFramePixels((prev) => {
                              const next = { ...prev };
                              delete next[activeFrame];
                              return next;
                            });
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="sprite-palette-row">
                      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Active color" />
                      <button type="button" className="ghost small-btn" onClick={() => setColor(adjustHex(color, 0.22))} title="Lighter">+Light</button>
                      <button type="button" className="ghost small-btn" onClick={() => setColor(adjustHex(color, -0.22))} title="Darker">-Dark</button>
                      <div className="sprite-swatches">
                        {palette.map((c) => (
                          <button
                            key={c}
                            type="button"
                            className={`sprite-swatch ${c.toLowerCase() === color.toLowerCase() ? "active" : ""}`}
                            style={{ backgroundColor: c }}
                            onClick={() => {
                              setColor(c);
                              if (tool === "eraser" || tool === "eyedropper") setTool("pencil");
                            }}
                            title={c}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Walk Cycle Generator & Live World Preview */}
                  <div className="sprite-preview-col">
                    <div className="sprite-preview-card">
                      <h4>In-Game Preview (PX=2)</h4>
                      <canvas ref={previewCanvasRef} width={136} height={136} className="sprite-preview-canvas" />
                      <div className="sprite-preview-controls">
                        <button type="button" className="ghost small-btn" onClick={() => setAnimPlaying((v) => !v)}>
                          {animPlaying ? "⏸ Pause" : "▶ Walk"}
                        </button>
                        <button type="button" className={`ghost small-btn ${previewFacing === 0 ? "active" : ""}`} onClick={() => setPreviewFacing(0)}>Front</button>
                        <button type="button" className={`ghost small-btn ${previewFacing === 1 ? "active" : ""}`} onClick={() => setPreviewFacing(1)}>Right</button>
                        <button type="button" className={`ghost small-btn ${previewFacing === -1 ? "active" : ""}`} onClick={() => setPreviewFacing(-1)}>Left</button>
                        <button type="button" className={`ghost small-btn ${previewActive ? "active" : ""}`} onClick={() => setPreviewActive((v) => !v)}>Active</button>
                      </div>
                    </div>

                    <div className="sprite-walkgen-card">
                      <h4>Walk-Cycle Generator</h4>
                      <label className="field">
                        <span>Hip / Waist Split Row ({hipRow}px)</span>
                        <input
                          type="range"
                          min={2}
                          max={Math.max(3, draftMeta.height - 3)}
                          value={hipRow}
                          onChange={(e) => setHipRow(Number(e.target.value))}
                        />
                      </label>
                      <label className="sprite-check">
                        <input type="checkbox" checked={showHipGuide} onChange={(e) => setShowHipGuide(e.target.checked)} />
                        Show split line on canvas
                      </label>
                      <label className="field">
                        <span>Style</span>
                        <select value={walkMode} onChange={(e) => setWalkMode(e.target.value as WalkMode)}>
                          <option value="bounce">Bouncy jRPG Walk (bob + step)</option>
                          <option value="step">Crisp Step (alternating feet)</option>
                          <option value="stride">Side Stride (scissoring legs)</option>
                          <option value="hover">Hover / Float (wraiths &amp; mages)</option>
                        </select>
                      </label>
                      <label className="sprite-check">
                        <input type="checkbox" checked={armSwing} onChange={(e) => setArmSwing(e.target.checked)} />
                        Swing arms
                      </label>
                      <div className="sprite-walkgen-btns">
                        <button type="button" className="primary small-btn" onClick={() => handleGenerateWalk(false)}>
                          ✨ Generate Walk A / B
                        </button>
                        <button type="button" className="ghost small-btn" onClick={() => handleGenerateWalk(true)}>
                          ✨ Generate Side Walk
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </main>

          {/* RIGHT: Sprite Settings & Game Routing */}
          <aside className="panel sprite-routing">
            {draftMeta ? (
              <>
                <h3>Sprite &amp; Routing</h3>
                <div className="mb-form">
                  <label className="field">
                    <span>Name</span>
                    <input
                      value={draftMeta.name}
                      onChange={(e) => setDraftMeta({ ...draftMeta, name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Adventure</span>
                    <select
                      value={draftMeta.adventure}
                      onChange={(e) => setDraftMeta({ ...draftMeta, adventure: e.target.value })}
                    >
                      <option value="all">All / Shared</option>
                      {adventures.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.theme.icon} {a.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="mb-xy-row">
                    <label className="field">
                      <span>Width (px)</span>
                      <input
                        type="number"
                        min={8}
                        max={96}
                        value={draftMeta.width}
                        onChange={(e) => handleResizeCanvas(Number(e.target.value) || draftMeta.width, draftMeta.height)}
                      />
                    </label>
                    <label className="field">
                      <span>Height (px)</span>
                      <input
                        type="number"
                        min={8}
                        max={96}
                        value={draftMeta.height}
                        onChange={(e) => handleResizeCanvas(draftMeta.width, Number(e.target.value) || draftMeta.height)}
                      />
                    </label>
                  </div>
                  <label className="field">
                    <span>Walk Speed ({draftMeta.fps}ms/step)</span>
                    <input
                      type="range"
                      min={50}
                      max={240}
                      step={5}
                      value={draftMeta.fps}
                      onChange={(e) => setDraftMeta({ ...draftMeta, fps: Number(e.target.value) })}
                    />
                  </label>
                  <label className="sprite-check">
                    <input
                      type="checkbox"
                      checked={draftMeta.playable}
                      onChange={(e) => setDraftMeta({ ...draftMeta, playable: e.target.checked })}
                    />
                    Allow in Character Creator &amp; Wardrobe
                  </label>
                  <div className="mb-hub-row">
                    <button type="button" className="primary small-btn" onClick={handleSaveSprite} disabled={busy}>
                      💾 Save Sprite
                    </button>
                    <button type="button" className="ghost small-btn danger" onClick={() => handleDeleteSprite(draftMeta.id)} disabled={busy}>
                      Delete
                    </button>
                  </div>
                </div>

                <h4>Route to NPCs &amp; DM</h4>
                <div className="sprite-route-list">
                  {visibleNpcTargets.map((n) => {
                    const current = routes.npcs[n.id];
                    const isThis = current === draftMeta.id;
                    return (
                      <label key={n.id} className={`sprite-route-row ${isThis ? "routed" : ""}`}>
                        <input
                          type="checkbox"
                          checked={isThis}
                          onChange={(e) => void updateRoute("npcs", n.id, e.target.checked ? draftMeta.id : null)}
                        />
                        <span>
                          <strong>{n.name}</strong>
                          {current && !isThis && <em className="muted small"> ({current})</em>}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <h4>Route to Monsters</h4>
                <div className="sprite-route-list">
                  {targets.monsters.map((m) => {
                    const current = routes.monsters[m.id];
                    const isThis = current === draftMeta.id;
                    return (
                      <label key={m.id} className={`sprite-route-row ${isThis ? "routed" : ""}`}>
                        <input
                          type="checkbox"
                          checked={isThis}
                          onChange={(e) => void updateRoute("monsters", m.id, e.target.checked ? draftMeta.id : null)}
                        />
                        <span>
                          <strong>{m.name}</strong>
                          {current && !isThis && <em className="muted small"> ({current})</em>}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <h4>Default Race Override</h4>
                <div className="sprite-route-list">
                  {targets.races.map((r) => {
                    const current = routes.races[r];
                    const isThis = current === draftMeta.id;
                    return (
                      <label key={r} className={`sprite-route-row ${isThis ? "routed" : ""}`}>
                        <input
                          type="checkbox"
                          checked={isThis}
                          onChange={(e) => void updateRoute("races", r, e.target.checked ? draftMeta.id : null)}
                        />
                        <span>
                          <strong>{r}</strong>
                          {current && !isThis && <em className="muted small"> ({current})</em>}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </>
            ) : (
              <p className="muted small">Create or select a sprite to configure routing.</p>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

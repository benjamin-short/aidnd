import { useEffect, useState } from "react";
import { getSpriteCatalog, type CustomSprite, type SpriteFrameKey, type SpriteRoutes } from "./clientApi";

const sprites = new Map<string, CustomSprite>();
let routes: SpriteRoutes = { npcs: {}, monsters: {}, races: {} };
let revision = 0;
let loadedOnce = false;
let loadingPromise: Promise<void> | null = null;

const listeners = new Set<() => void>();
const canvasCache = new Map<string, HTMLCanvasElement>();

function notify() {
  revision++;
  for (const fn of listeners) fn();
}

function decodeDataUrl(dataUrl: string, onReady: (canvas: HTMLCanvasElement) => void) {
  if (typeof document === "undefined") return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth || img.width;
    c.height = img.naturalHeight || img.height;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0);
    onReady(c);
    notify();
  };
  img.src = dataUrl;
}

function buildVariant(src: HTMLCanvasElement, flipX: boolean, active: boolean): HTMLCanvasElement {
  const pad = active ? 2 : 0;
  const w = src.width + pad;
  const h = src.height + pad;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;

  const drawSrc = (ox: number, oy: number) => {
    ctx.save();
    if (flipX) {
      ctx.translate(ox + src.width, oy);
      ctx.scale(-1, 1);
      ctx.drawImage(src, 0, 0);
    } else {
      ctx.drawImage(src, ox, oy);
    }
    ctx.restore();
  };

  if (!active) {
    drawSrc(0, 0);
    return c;
  }

  // Draw 1px #6eff8c active highlight around opaque pixels
  const temp = document.createElement("canvas");
  temp.width = w;
  temp.height = h;
  const tctx = temp.getContext("2d")!;
  tctx.imageSmoothingEnabled = false;
  tctx.save();
  if (flipX) {
    tctx.translate(1 + src.width, 1);
    tctx.scale(-1, 1);
    tctx.drawImage(src, 0, 0);
  } else {
    tctx.drawImage(src, 1, 1);
  }
  tctx.restore();

  const imgData = tctx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const out = ctx.createImageData(w, h);
  const od = out.data;

  const alphaAt = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    return data[(y * w + x) * 4 + 3] ?? 0;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3] ?? 0;
      if (a > 10) {
        od[idx] = data[idx]!;
        od[idx + 1] = data[idx + 1]!;
        od[idx + 2] = data[idx + 2]!;
        od[idx + 3] = a;
      } else if (
        alphaAt(x - 1, y) > 10 ||
        alphaAt(x + 1, y) > 10 ||
        alphaAt(x, y - 1) > 10 ||
        alphaAt(x, y + 1) > 10
      ) {
        od[idx] = 0x6e;
        od[idx + 1] = 0xff;
        od[idx + 2] = 0x8c;
        od[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

export function applySpriteCatalog(list: CustomSprite[], nextRoutes: SpriteRoutes): void {
  sprites.clear();
  canvasCache.clear();
  for (const s of list) {
    sprites.set(s.id, s);
    for (const [fk, url] of Object.entries(s.frames)) {
      if (!url) continue;
      const baseKey = `${s.id}|${fk}|${s.updatedAt ?? 0}`;
      decodeDataUrl(url, (canvas) => {
        canvasCache.set(baseKey, canvas);
      });
    }
  }
  routes = {
    npcs: { ...nextRoutes.npcs },
    monsters: { ...nextRoutes.monsters },
    races: { ...nextRoutes.races },
  };
  loadedOnce = true;
  notify();
}

export function ensureSpriteCatalogLoaded(): void {
  if (loadedOnce || loadingPromise || typeof window === "undefined") return;
  loadingPromise = refreshSpriteCatalog().finally(() => {
    loadingPromise = null;
  });
}

export async function refreshSpriteCatalog(): Promise<void> {
  try {
    const data = await getSpriteCatalog();
    applySpriteCatalog(data.sprites, data.routes);
  } catch {
    // ignore transient offline fetch
  }
}

export function getCustomSprites(): CustomSprite[] {
  ensureSpriteCatalogLoaded();
  return [...sprites.values()];
}

export function getCustomSprite(id?: string): CustomSprite | undefined {
  ensureSpriteCatalogLoaded();
  return id ? sprites.get(id) : undefined;
}

export function getSpriteRoutes(): SpriteRoutes {
  ensureSpriteCatalogLoaded();
  return routes;
}

export function getSpriteRevision(): number {
  return revision;
}

export function resolveCustomSpriteCanvas(
  spriteId: string,
  frame: "idle" | "a" | "b",
  active: boolean,
  flex: boolean,
  facing: -1 | 0 | 1 | 2,
): HTMLCanvasElement | null {
  ensureSpriteCatalogLoaded();
  const s = sprites.get(spriteId);
  if (!s) return null;

  const side = (facing === 1 || facing === -1) && !flex;
  const pickOrder: SpriteFrameKey[] = flex
    ? ["flex", "idle"]
    : side
      ? frame === "a"
        ? ["sideA", "walkA", "sideIdle", "idle"]
        : frame === "b"
          ? ["sideB", "walkB", "sideIdle", "idle"]
          : ["sideIdle", "idle"]
      : frame === "a"
        ? ["walkA", "idle"]
        : frame === "b"
          ? ["walkB", "idle"]
          : ["idle"];

  let chosenKey: SpriteFrameKey | undefined;
  for (const fk of pickOrder) {
    if (s.frames[fk]) {
      chosenKey = fk;
      break;
    }
  }
  if (!chosenKey) return null;

  const baseKey = `${s.id}|${chosenKey}|${s.updatedAt ?? 0}`;
  const baseCanvas = canvasCache.get(baseKey);
  if (!baseCanvas) return null;

  const flipX = facing < 0;
  const variantKey = `${baseKey}|${flipX ? "L" : "R"}|${active ? "A" : "N"}`;
  let variant = canvasCache.get(variantKey);
  if (!variant) {
    variant = buildVariant(baseCanvas, flipX, active);
    canvasCache.set(variantKey, variant);
  }
  return variant;
}

export function useCustomSprites(): { sprites: CustomSprite[]; routes: SpriteRoutes; revision: number } {
  const [, setRev] = useState(revision);
  useEffect(() => {
    ensureSpriteCatalogLoaded();
    const cb = () => setRev(revision);
    listeners.add(cb);
    return () => {
      listeners.delete(cb);
    };
  }, []);
  return {
    sprites: [...sprites.values()],
    routes,
    revision,
  };
}

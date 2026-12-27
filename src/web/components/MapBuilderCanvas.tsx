import { useEffect, useRef } from "react";
import Phaser from "phaser";
import type { SceneLayout, WorldMap } from "../clientApi";
import { renderMiniSceneCanvas } from "../mapArt";

const W = 960;
const H = 560;
const PAD_X = 125;
const PAD_Y = 86;

type Props = {
  map: WorldMap;
  layouts?: Record<string, SceneLayout>;
  activeLevel?: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
};

/**
 * Phaser canvas used by the admin map builder. Renders each location as its
 * actual room footprint with a miniature game-screen preview (floor, walls,
 * props) connected by cobblestone streets and boardwalks.
 */
export function MapBuilderCanvas({ map, layouts = {}, activeLevel = 0, selectedId, onSelect, onMove }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cbRef = useRef({ onSelect, onMove });
  cbRef.current = { onSelect, onMove };

  const locationsJson = JSON.stringify(map.locations);
  const layoutKeys = Object.keys(layouts).sort().join(",");

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const locations = map.locations
      .filter((l) => (l.level ?? 0) === activeLevel)
      .map((l) => ({ ...l }));
    const locationById = new Map(locations.map((l) => [l.id, l]));

    const toPx = (x: number, y: number) => ({
      x: PAD_X + x * (W - 2 * PAD_X),
      y: PAD_Y + y * (H - 2 * PAD_Y),
    });
    const toNorm = (px: number, py: number) => ({
      x: Math.max(0, Math.min(1, (px - PAD_X) / (W - 2 * PAD_X))),
      y: Math.max(0, Math.min(1, (py - PAD_Y) / (H - 2 * PAD_Y))),
    });

    class MapScene extends Phaser.Scene {
      create() {
        const bg = this.add.graphics().setDepth(0);

        // Subtle cobblestone ground
        bg.fillStyle(0x1b211c, 1);
        bg.fillRect(0, 0, W, H);
        bg.fillStyle(0x212822, 1);
        for (let gx = 0; gx < W; gx += 28) {
          for (let gy = 0; gy < H; gy += 28) {
            const off = (gy / 28) % 2 === 0 ? 0 : 14;
            bg.fillRect(gx + off, gy, 24, 24);
          }
        }

        // Harbor water band on ground floor if city/port
        const port = locations.find((l) => l.type === "port");
        if (activeLevel === 0 && (map.type === "city" || port)) {
          const waterY = port ? toPx(port.x, port.y).y - 24 : H * 0.72;
          bg.fillStyle(0x132c3d, 1);
          bg.fillRect(0, waterY, W, H - waterY);
          bg.fillStyle(0x5b5446, 1);
          bg.fillRect(0, waterY - 4, W, 6);
          bg.lineStyle(1.5, 0x73b9db, 0.2);
          for (let wy = waterY + 18; wy < H; wy += 24) {
            for (let wx = (wy % 48) * 0.5; wx < W; wx += 60) {
              bg.lineBetween(wx, wy, wx + 22, wy);
            }
          }
        }

        const roadGfx = this.add.graphics().setDepth(1);
        const drawRoads = () => {
          roadGfx.clear();
          for (const loc of locations) {
            for (const targetId of loc.links) {
              const target = locationById.get(targetId);
              if (!target || loc.id > targetId) continue;
              const a = toPx(loc.x, loc.y);
              const b = toPx(target.x, target.y);
              const isBoardwalk = loc.type === "port" || target.type === "port";
              roadGfx.lineStyle(22, 0x101312, 0.9);
              roadGfx.lineBetween(a.x, a.y, b.x, b.y);
              roadGfx.lineStyle(16, isBoardwalk ? 0x5d432c : 0x444038, 1);
              roadGfx.lineBetween(a.x, a.y, b.x, b.y);
              roadGfx.lineStyle(2, isBoardwalk ? 0x3b2819 : 0x7a7363, 0.4);
              roadGfx.lineBetween(a.x, a.y, b.x, b.y);
            }
          }
        };
        drawRoads();

        // Draw rooms (base rooms first, stacked rooms offset slightly with a stair badge)
        const sorted = [...locations].sort((a, b) => Number(Boolean(a.stackWith)) - Number(Boolean(b.stackWith)));

        for (const loc of sorted) {
          const allLocById = new Map(map.locations.map((l) => [l.id, l]));
          const stackParent = loc.stackWith ? allLocById.get(loc.stackWith) : null;
          const pos = stackParent ? toPx(stackParent.x, stackParent.y) : toPx(loc.x, loc.y);

          const scale = activeLevel < 0 ? 1.45 : 0.76;
          const rw = Math.round(Math.max(88, (loc.w ?? 0.2) * (W - 2 * PAD_X) * scale));
          const rh = Math.round(Math.max(58, (loc.h ?? 0.14) * (H - 2 * PAD_Y) * scale));
          const isHub = Boolean(loc.hub);
          const isSelected = loc.id === selectedId;

          const container = this.add.container(pos.x, pos.y).setDepth(loc.stackWith ? 6 : 4);

          const shadow = this.add.rectangle(4, 5, rw, rh, 0x050709, 0.65);
          container.add(shadow);

          const layout = layouts[loc.id];
          if (layout) {
            const texKey = `mini-${loc.id}-${rw}x${rh}`;
            if (this.textures.exists(texKey)) this.textures.remove(texKey);
            const canvas = renderMiniSceneCanvas(layout, Math.max(48, Math.round(rw / 2)), Math.max(36, Math.round(rh / 2)));
            this.textures.addCanvas(texKey, canvas);
            const img = this.add.image(0, 0, texKey).setDisplaySize(rw, rh);
            container.add(img);
          } else {
            const fill = this.add.rectangle(0, 0, rw, rh, isHub ? 0x4f3e22 : 0x28362d);
            container.add(fill);
          }

          const border = this.add
            .rectangle(0, 0, rw, rh)
            .setFillStyle(0, 0)
            .setStrokeStyle(isSelected ? 3 : isHub ? 2 : 1.5, isSelected ? 0xf5ecd8 : isHub ? 0xd6ad58 : 0x8fa395, isSelected ? 1 : 0.85);
          container.add(border);

          const badgePrefix = isHub ? "★ " : loc.level && loc.level < 0 ? `B${-loc.level} · ` : "";
          const label = this.add
            .text(0, rh / 2 + 12, `${badgePrefix}${loc.name}`, {
              fontFamily: "Georgia, serif",
              fontSize: "13px",
              color: "#f0e8d8",
              backgroundColor: "rgba(12,15,18,0.85)",
              padding: { x: 6, y: 2 },
            })
            .setOrigin(0.5);
          container.add(label);

          container.setSize(rw, rh);
          container.setInteractive({ draggable: true });
          container.setData("id", loc.id);

          container.on("drag", (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
            const n = toNorm(dragX, dragY);
            loc.x = n.x;
            loc.y = n.y;
            const p = toPx(n.x, n.y);
            container.setPosition(p.x, p.y);
            drawRoads();
          });

          container.on("dragend", () => {
            cbRef.current.onMove(loc.id, loc.x, loc.y);
          });

          container.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
            container.setData("dragStart", { x: pointer.x, y: pointer.y });
          });

          container.on("pointerup", (pointer: Phaser.Input.Pointer) => {
            const start = container.getData("dragStart") as { x: number; y: number } | undefined;
            if (start) {
              const dx = Math.abs(pointer.x - start.x);
              const dy = Math.abs(pointer.y - start.y);
              if (dx < 6 && dy < 6) cbRef.current.onSelect(loc.id);
            }
          });
        }

        this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
          const hits = this.input.hitTestPointer(pointer);
          if (!hits.some((o) => o.getData?.("id"))) cbRef.current.onSelect(null);
        });
      }
    }

    const game = new Phaser.Game({
      type: Phaser.AUTO,
      width: W,
      height: H,
      parent,
      backgroundColor: "#141a18",
      pixelArt: true,
      scene: MapScene,
    });

    return () => {
      game.destroy(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.id, map.type, activeLevel, locationsJson, layoutKeys, selectedId]);

  return <div className="map-builder-canvas" ref={containerRef} aria-label="Map canvas" />;
}

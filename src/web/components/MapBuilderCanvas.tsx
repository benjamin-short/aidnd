import { useEffect, useRef } from "react";
import Phaser from "phaser";
import type { WorldMap } from "../clientApi";

const W = 960;
const H = 560;
const PAD = 64;

type Props = {
  map: WorldMap;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
};

/**
 * Phaser canvas used by the admin map builder. Renders the map's locations
 * as draggable nodes with connection lines, hub ring, and a selection ring.
 */
export function MapBuilderCanvas({ map, selectedId, onSelect, onMove }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cbRef = useRef({ onSelect, onMove });
  cbRef.current = { onSelect, onMove };

  const locationsJson = JSON.stringify(map.locations);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const locations = map.locations.map((l) => ({ ...l }));
    const locationById = new Map(locations.map((l) => [l.id, l]));

    const toPx = (x: number, y: number) => ({
      x: PAD + x * (W - 2 * PAD),
      y: PAD + y * (H - 2 * PAD),
    });
    const toNorm = (px: number, py: number) => ({
      x: Math.max(0, Math.min(1, (px - PAD) / (W - 2 * PAD))),
      y: Math.max(0, Math.min(1, (py - PAD) / (H - 2 * PAD))),
    });

    class MapScene extends Phaser.Scene {
      create() {
        // subtle dot grid
        for (let gx = PAD; gx <= W - PAD; gx += 48) {
          for (let gy = PAD; gy <= H - PAD; gy += 48) {
            this.add.circle(gx, gy, 1.2, 0x2a332d).setDepth(0);
          }
        }

        const linksLayer = this.add.container(0, 0).setDepth(1);
        const lines: Phaser.GameObjects.Line[] = [];

        const drawLinks = () => {
          for (const line of lines) line.destroy();
          lines.length = 0;
          for (const loc of locations) {
            for (const targetId of loc.links) {
              const target = locationById.get(targetId);
              if (!target) continue;
              if (loc.id > targetId) continue; // draw each connection once
              const a = toPx(loc.x, loc.y);
              const b = toPx(target.x, target.y);
              const line = this.add
                .line(0, 0, a.x, a.y, b.x, b.y, 0xc4a35a, 0.32)
                .setOrigin(0, 0)
                .setLineWidth(2);
              linksLayer.add(line);
              lines.push(line);
            }
          }
        };
        drawLinks();

        // hub ring (follows the hub node while it drags)
        const hub = locations.find((l) => l.hub);
        let hubRing: Phaser.GameObjects.Arc | null = null;
        if (hub) {
          const hp = toPx(hub.x, hub.y);
          hubRing = this.add
            .circle(hp.x, hp.y, 26, 0xc4a35a, 0)
            .setStrokeStyle(1.5, 0xc4a35a, 0.6)
            .setDepth(2);
        }

        // nodes
        for (const loc of locations) {
          const px = toPx(loc.x, loc.y);
          const isHub = Boolean(loc.hub);
          const isSelected = loc.id === selectedId;
          const radius = isHub ? 15 : 12;

          const node = this.add.circle(px.x, px.y, radius, isHub ? 0xc4a35a : 0x2a3a30);
          node.setStrokeStyle(isSelected ? 3 : 1.5, isSelected ? 0xe8efe6 : 0x8fa395, isSelected ? 1 : 0.7);
          node.setDepth(4);
          node.setInteractive({ draggable: true });
          node.setData("id", loc.id);

          const label = this.add
            .text(px.x, px.y + radius + 14, loc.name, {
              fontFamily: "Georgia, serif",
              fontSize: "13px",
              color: "#e8efe6",
              stroke: "#141a18",
              strokeThickness: 3,
            })
            .setOrigin(0.5)
            .setDepth(5)
            .setData("id", loc.id);

          const ring = this.add
            .circle(px.x, px.y, radius + 8, 0xe8efe6, 0)
            .setStrokeStyle(2, 0xe8efe6, 0.85)
            .setDepth(3)
            .setData("id", loc.id);
          if (!isSelected) ring.setVisible(false);

          node.on("drag", (_pointer: Phaser.Input.Pointer, dragX: number, dragY: number) => {
            const n = toNorm(dragX, dragY);
            loc.x = n.x;
            loc.y = n.y;
            const p = toPx(n.x, n.y);
            node.setPosition(p.x, p.y);
            ring.setPosition(p.x, p.y);
            label.setPosition(p.x, p.y + radius + 14);
            if (hubRing && hub && loc.id === hub.id) hubRing.setPosition(p.x, p.y);
            drawLinks();
          });

          node.on("dragend", () => {
            cbRef.current.onMove(loc.id, loc.x, loc.y);
          });

          node.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
            node.setData("dragStart", { x: pointer.x, y: pointer.y });
          });

          node.on("pointerup", (pointer: Phaser.Input.Pointer) => {
            const start = node.getData("dragStart") as { x: number; y: number } | undefined;
            if (start) {
              const dx = Math.abs(pointer.x - start.x);
              const dy = Math.abs(pointer.y - start.y);
              if (dx < 6 && dy < 6) cbRef.current.onSelect(loc.id);
            }
          });

          node.on("pointerover", () => node.setScale(1.15));
          node.on("pointerout", () => node.setScale(1));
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
      scene: MapScene,
    });

    return () => {
      game.destroy(true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map.id, locationsJson, selectedId]);

  return (
    <div className="map-builder-canvas" ref={containerRef} aria-label="Map canvas" />
  );
}

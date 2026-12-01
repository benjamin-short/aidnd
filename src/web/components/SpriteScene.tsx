import { useCallback, useEffect, useRef, useState } from "react";

export type Sprite = {
  userId: string;
  x: number;
  y: number;
  username?: string;
};

const WALL = { x: 0, y: 0, w: 800, h: 520 };
const FLOOR = { x: 20, y: 90, w: 760, h: 410 };
const DOOR = { x: 360, y: 0, w: 80, h: 24 };
const BAR = { x: 90, y: 130, w: 240, h: 34 };
const FIREPLACE = { x: 600, y: 110, w: 110, h: 40 };
const TABLES = [
  { x: 180, y: 260, r: 34 },
  { x: 480, y: 260, r: 34 },
  { x: 180, y: 380, r: 30 },
  { x: 480, y: 380, r: 30 },
];
const RUG = { x: 300, y: 300, w: 200, h: 120 };

type Props = {
  myUserId: string;
  myUsername: string;
  otherSprites: Sprite[];
  onPositionChange: (x: number, y: number) => void;
  onInteract: (sprite: Sprite) => void;
  onLeave: () => void;
  dmName?: string;
  dmSnark?: string;
};

export function SpriteScene({
  myUserId,
  myUsername,
  otherSprites,
  onPositionChange,
  onInteract,
  onLeave,
  dmName,
  dmSnark,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [myPos, setMyPos] = useState({ x: 400, y: 220 });
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const [clickTarget, setClickTarget] = useState<{ x: number; y: number } | null>(null);
  const myPosRef = useRef(myPos);
  myPosRef.current = myPos;
  const clickTargetRef = useRef(clickTarget);
  clickTargetRef.current = clickTarget;
  const rafRef = useRef<number>(0);

  // Sync position to server (throttled)
  const lastSync = useRef(0);
  useEffect(() => {
    const now = Date.now();
    if (now - lastSync.current < 300) return;
    lastSync.current = now;
    onPositionChange(myPos.x, myPos.y);
  }, [myPos, onPositionChange]);

  // Keyboard
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "w", "a", "s", "d"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        setKeys((prev) => new Set(prev).add(e.key.toLowerCase()));
        setClickTarget(null);
      }
    };
    const up = (e: KeyboardEvent) => {
      setKeys((prev) => {
        const next = new Set(prev);
        next.delete(e.key.toLowerCase());
        return next;
      });
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  // Movement loop
  useEffect(() => {
    const step = () => {
      setMyPos((prev) => {
        const SPEED = 3.2;
        let dx = 0;
        let dy = 0;
        if (keys.has("arrowup") || keys.has("w")) dy -= SPEED;
        if (keys.has("arrowdown") || keys.has("s")) dy += SPEED;
        if (keys.has("arrowleft") || keys.has("a")) dx -= SPEED;
        if (keys.has("arrowright") || keys.has("d")) dx += SPEED;

        // Click-to-move
        if (dx === 0 && dy === 0 && clickTargetRef.current) {
          const target = clickTargetRef.current;
          const dvx = target.x - prev.x;
          const dvy = target.y - prev.y;
          const dist = Math.hypot(dvx, dvy);
          if (dist < 4) {
            setClickTarget(null);
          } else {
            dx = (dvx / dist) * SPEED;
            dy = (dvy / dist) * SPEED;
          }
        }

        const nx = Math.max(FLOOR.x + 12, Math.min(FLOOR.x + FLOOR.w - 12, prev.x + dx));
        const ny = Math.max(FLOOR.y + 12, Math.min(FLOOR.y + FLOOR.h - 12, prev.y + dy));
        return { x: nx, y: ny };
      });
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [keys]);

  // Render
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Walls
    ctx.fillStyle = "#1a1f1c";
    ctx.fillRect(0, 0, WALL.w, WALL.h);

    // Floor
    ctx.fillStyle = "#2a2f28";
    ctx.fillRect(FLOOR.x, FLOOR.y, FLOOR.w, FLOOR.h);

    // Floor planks
    ctx.strokeStyle = "rgba(0,0,0,0.25)";
    ctx.lineWidth = 1;
    for (let y = FLOOR.y + 20; y < FLOOR.y + FLOOR.h; y += 28) {
      ctx.beginPath();
      ctx.moveTo(FLOOR.x, y);
      ctx.lineTo(FLOOR.x + FLOOR.w, y);
      ctx.stroke();
    }

    // Rug
    ctx.fillStyle = "#4a2a2a";
    ctx.fillRect(RUG.x, RUG.y, RUG.w, RUG.h);
    ctx.strokeStyle = "rgba(196,163,90,0.45)";
    ctx.lineWidth = 3;
    ctx.strokeRect(RUG.x + 8, RUG.y + 8, RUG.w - 16, RUG.h - 16);
    ctx.strokeStyle = "rgba(196,163,90,0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(RUG.x + 18, RUG.y + 18, RUG.w - 36, RUG.h - 36);

    // Door
    ctx.fillStyle = "#14181a";
    ctx.fillRect(DOOR.x, DOOR.y, DOOR.w, DOOR.h);
    ctx.strokeStyle = "rgba(196,163,90,0.4)";
    ctx.strokeRect(DOOR.x, DOOR.y, DOOR.w, DOOR.h);

    // DM sprite (top-left, always on the bar)
    if (dmName) {
      const dmX = 150;
      const dmY = 138;
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(dmX, dmY + 10, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#6a4a7a";
      ctx.beginPath();
      ctx.roundRect(dmX - 12, dmY - 14, 24, 22, 8);
      ctx.fill();
      ctx.fillStyle = "#e8d8c0";
      ctx.beginPath();
      ctx.arc(dmX, dmY - 24, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#6a4a7a";
      ctx.beginPath();
      ctx.ellipse(dmX, dmY - 32, 13, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#1a1f1c";
      ctx.beginPath();
      ctx.arc(dmX - 4, dmY - 25, 1.6, 0, Math.PI * 2);
      ctx.arc(dmX + 4, dmY - 25, 1.6, 0, Math.PI * 2);
      ctx.fill();
      // name
      ctx.fillStyle = "#e8efe6";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(dmName, dmX, dmY - 44);

      // Bubble
      if (dmSnark) {
        const bubbleX = dmX + 40;
        const bubbleY = dmY - 78;
        const maxWidth = 200;
        ctx.font = "12px sans-serif";
        const words = dmSnark.split(" ");
        const lines: string[] = [];
        let line = "";
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > maxWidth) {
            lines.push(line);
            line = word;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);

        const bubbleW = Math.min(maxWidth + 20, 230);
        const bubbleH = lines.length * 16 + 16;
        ctx.fillStyle = "#f0e8d8";
        ctx.beginPath();
        ctx.roundRect(bubbleX, bubbleY, bubbleW, bubbleH, 8);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.2)";
        ctx.lineWidth = 1;
        ctx.stroke();
        // tail
        ctx.fillStyle = "#f0e8d8";
        ctx.beginPath();
        ctx.moveTo(bubbleX + 8, bubbleY + bubbleH - 2);
        ctx.lineTo(bubbleX + 2, bubbleY + bubbleH + 8);
        ctx.lineTo(bubbleX + 22, bubbleY + bubbleH - 2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#1a1f1c";
        ctx.font = "12px sans-serif";
        ctx.textAlign = "left";
        lines.forEach((l, i) => {
          ctx.fillText(l, bubbleX + 10, bubbleY + 14 + i * 16);
        });
      }
    }

    // Bar
    ctx.fillStyle = "#4a3a2a";
    ctx.fillRect(BAR.x, BAR.y, BAR.w, BAR.h);
    ctx.fillStyle = "#5a4836";
    ctx.fillRect(BAR.x, BAR.y, BAR.w, 6);
    ctx.strokeStyle = "rgba(196,163,90,0.4)";
    ctx.lineWidth = 2;
    ctx.strokeRect(BAR.x, BAR.y, BAR.w, BAR.h);
    // Bottles on the bar
    for (let i = 0; i < 4; i++) {
      const bx = BAR.x + 30 + i * 55;
      ctx.fillStyle = ["#3a6a5a", "#6a4a3a", "#3a5a7a", "#6a3a5a"][i % 4];
      ctx.fillRect(bx, BAR.y - 14, 8, 14);
    }
    // Bar stools
    for (let i = 0; i < 3; i++) {
      const sx = BAR.x + 40 + i * 70;
      ctx.fillStyle = "#3a2e24";
      ctx.beginPath();
      ctx.arc(sx, BAR.y + BAR.h + 22, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(196,163,90,0.25)";
      ctx.stroke();
    }

    // Fireplace
    ctx.fillStyle = "#2c241c";
    ctx.fillRect(FIREPLACE.x, FIREPLACE.y, FIREPLACE.w, FIREPLACE.h);
    ctx.strokeStyle = "rgba(196,163,90,0.3)";
    ctx.lineWidth = 2;
    ctx.strokeRect(FIREPLACE.x, FIREPLACE.y, FIREPLACE.w, FIREPLACE.h);
    // Fire
    const flicker = 0.7 + Math.sin(Date.now() / 120) * 0.3;
    ctx.fillStyle = `rgba(255, 140, 50, ${flicker})`;
    ctx.beginPath();
    ctx.ellipse(FIREPLACE.x + FIREPLACE.w / 2, FIREPLACE.y + FIREPLACE.h / 2, 30, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 220, 100, ${flicker * 0.9})`;
    ctx.beginPath();
    ctx.ellipse(FIREPLACE.x + FIREPLACE.w / 2, FIREPLACE.y + FIREPLACE.h / 2, 16, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Tables
    for (const t of TABLES) {
      ctx.fillStyle = "#3a2e24";
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(196,163,90,0.3)";
      ctx.lineWidth = 2;
      ctx.stroke();
      // candle
      ctx.fillStyle = "#e8d8a8";
      ctx.fillRect(t.x - 2, t.y - 3, 4, 6);
    }

    // Sprites (sorted by y for depth)
    const allSprites = [
      { ...myPosRef.current, userId: myUserId, isMine: true, username: myUsername },
      ...otherSprites.map((s) => ({ ...s, isMine: false, username: s.username })),
    ].sort((a, b) => a.y - b.y);

    for (const sprite of allSprites) {
      const isMine = sprite.userId === myUserId;
      const color = isMine ? "#c4a35a" : "#6ba87a";
      // shadow
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(sprite.x, sprite.y + 10, 14, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      // body (torso)
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(sprite.x - 12, sprite.y - 14, 24, 22, 8);
      ctx.fill();
      // head
      ctx.fillStyle = "#e8d8c0";
      ctx.beginPath();
      ctx.arc(sprite.x, sprite.y - 24, 11, 0, Math.PI * 2);
      ctx.fill();
      // hood/hat
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(sprite.x, sprite.y - 32, 12, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      // face
      ctx.fillStyle = "#1a1f1c";
      ctx.beginPath();
      ctx.arc(sprite.x - 4, sprite.y - 25, 1.6, 0, Math.PI * 2);
      ctx.arc(sprite.x + 4, sprite.y - 25, 1.6, 0, Math.PI * 2);
      ctx.fill();
      // name
      ctx.fillStyle = "#f0e8d8";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(sprite.username ?? "???", sprite.x, sprite.y - 44);
    }
  }, [myPos, otherSprites, myUserId, myUsername]);

  const handleCanvasClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const scaleX = WALL.w / rect.width;
      const scaleY = WALL.h / rect.height;
      const x = (e.clientX - rect.left) * scaleX;
      const y = (e.clientY - rect.top) * scaleY;

      // Check if clicking on another sprite
      for (const sprite of otherSprites) {
        const dist = Math.hypot(sprite.x - x, sprite.y - y);
        if (dist < 24) {
          onInteract(sprite);
          return;
        }
      }

      // Otherwise set click-to-move target
      setClickTarget({
        x: Math.max(FLOOR.x + 12, Math.min(FLOOR.x + FLOOR.w - 12, x)),
        y: Math.max(FLOOR.y + 12, Math.min(FLOOR.y + FLOOR.h - 12, y)),
      });
    },
    [otherSprites, onInteract],
  );

  return (
    <div className="sprite-scene">
      <canvas
        ref={canvasRef}
        width={WALL.w}
        height={WALL.h}
        className="sprite-canvas"
        onClick={handleCanvasClick}
        aria-label="Tavern scene"
      />
      <div className="sprite-hud">
        <span className="sprite-hint">WASD / arrows to move · click to walk · click a player to interact</span>
        <button type="button" className="primary" onClick={onLeave}>
          Leave tavern &amp; enter chat
        </button>
      </div>
    </div>
  );
}

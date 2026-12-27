import { useEffect, useRef } from "react";
import { characterSprite, type CharStyle } from "../pixelChars";
import { useCustomSprites } from "../spriteStore";

/** The character sprite as a small DOM canvas (pixel-scaled, no smoothing). */
export function SpriteAvatar({ style }: { style: CharStyle }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { revision } = useCustomSprites();

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const sprite = characterSprite(style, "idle");
    const scale = 3;
    c.width = sprite.width * scale;
    c.height = sprite.height * scale;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(sprite, 0, 0, c.width, c.height);
  }, [style, revision]);

  return <canvas ref={ref} className="combat-avatar" aria-hidden="true" />;
}

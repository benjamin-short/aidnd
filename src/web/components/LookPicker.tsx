import { useState } from "react";
import { looks, type Appearance } from "../../server/appearance";
import { heroStyle, skinFor } from "../pixelChars";
import { saveLook, type Character } from "../clientApi";
import { useCustomSprites } from "../spriteStore";
import { SpriteAvatar } from "./SpriteAvatar";

const colors = {
  skin: "Skin",
  hairColor: "Hair",
  hatColor: "Hat",
  tunic: "Cloth",
  trim: "Trim",
} as const;

export function LookPicker({
  race,
  value,
  onChange,
}: {
  race: string;
  value: Appearance;
  onChange: (v: Appearance) => void;
}) {
  const { sprites } = useCustomSprites();
  const playableSprites = sprites.filter((s) => s.playable || s.id === value.spriteId);

  return (
    <div className="look-picker">
      <div className="look-stage">
        <SpriteAvatar style={{ ...value, race }} />
        <span>{value.spriteId ? sprites.find((s) => s.id === value.spriteId)?.name ?? value.spriteId : race}</span>
      </div>
      <div className="look-options">
        {playableSprites.length > 0 && (
          <label className="look-custom-sprite">
            Sprite
            <select
              value={value.spriteId ?? ""}
              onChange={(e) => onChange({ ...value, spriteId: e.target.value || undefined })}
            >
              <option value="">Procedural ({race})</option>
              {playableSprites.map((s) => (
                <option key={s.id} value={s.id}>
                  Custom: {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!value.spriteId &&
          (Object.keys(looks) as (keyof typeof looks)[]).map((k) => (
            <label key={k}>
              {k}
              <select value={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.value })}>
                {looks[k].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </label>
          ))}
      </div>
      {!value.spriteId && (
        <div className="look-dyes">
          {(Object.keys(colors) as (keyof typeof colors)[]).map((k) => (
            <label key={k}>
              {colors[k]}
              <input
                type="color"
                value={value[k] ?? skinFor(race)}
                onChange={(e) => onChange({ ...value, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function Wardrobe({ character, sessionId }: { character: Character; sessionId: string }) {
  const [value, setValue] = useState<Appearance>(() => heroStyle(character));
  const [status, setStatus] = useState("");
  const saving = status === "Saving…";
  return (
    <div className="px-page">
      <h2 className="px-h">{character.name} · STYLE</h2>
      <LookPicker
        race={character.race}
        value={value}
        onChange={(v) => {
          setValue(v);
          setStatus("");
        }}
      />
      <button
        className="px-btn gold"
        type="button"
        disabled={saving}
        onClick={async () => {
          setStatus("Saving…");
          try {
            await saveLook(sessionId, value);
            setStatus("Style saved.");
          } catch {
            setStatus("Could not save style.");
          }
        }}
      >
        SAVE STYLE
      </button>
      <span className="px-dim" role="status">
        {status}
      </span>
    </div>
  );
}

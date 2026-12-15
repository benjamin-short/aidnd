import { useState } from "react";
import { looks, type Appearance } from "../../server/appearance";
import { heroStyle, skinFor } from "../pixelChars";
import { saveLook, type Character } from "../clientApi";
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
  return (
    <div className="look-picker">
      <div className="look-stage">
        <SpriteAvatar style={{ ...value, race }} />
        <span>{race}</span>
      </div>
      <div className="look-options">
        {(Object.keys(looks) as (keyof typeof looks)[]).map((k) => (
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

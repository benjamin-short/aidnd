import { appearance } from "../../server/appearance";
import { LookPicker } from "./LookPicker";
import { useMemo, useState, type FormEvent } from "react";
import type { Character, CharacterCreateInput } from "../clientApi";

const RACES = ["Human", "Elf", "Dwarf", "Orc", "Mystic"];
const CLASSES = ["Fighter", "Rogue", "Mage", "Cleric"];

export function CharacterCreate({
  onCreate,
  busy,
}: {
  onCreate: (input: CharacterCreateInput) => Promise<Character>;
  busy: boolean;
}) {
  const [look, setLook] = useState(appearance());
  const [name, setName] = useState("");
  const [race, setRace] = useState("Human");
  const [className, setClassName] = useState("Fighter");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Character | null>(null);

  const hint = useMemo(() => `Rolls 4d6 (drop lowest) + race bonus. Class: ${className}.`, [className]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const character = await onCreate({ name: name || "Wanderer", race, class: className, appearance: look });
      setPreview(character);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <form className="create-card" onSubmit={submit}>
      <h2>Create character</h2>
      <p className="muted small">{hint}</p>
      <label className="field">
        <span>Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Wanderer" />
      </label>
      <label className="field">
        <span>Race</span>
        <select value={race} onChange={(e) => setRace(e.target.value)}>
          {RACES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Class</span>
        <select value={className} onChange={(e) => setClassName(e.target.value)}>
          {CLASSES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <LookPicker race={race} value={look} onChange={setLook} />
      {error && <p className="error inline">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !name.trim()}>
        {busy ? "Rolling…" : "Roll stats"}
      </button>
      {preview && (
        <div className="preview">
          <h3>{preview.name}</h3>
          <p className="muted small">
            {preview.race} {preview.charClass} · HP {preview.hp}/{preview.maxHp} · AC {preview.ac} · ATK +
            {preview.attackBonus}
          </p>
          <p className="muted small">
            STR {preview.stats.str} · DEX {preview.stats.dex} · CON {preview.stats.con} · INT {preview.stats.int} · WIS{" "}
            {preview.stats.wis} · CHA {preview.stats.cha}
          </p>
        </div>
      )}
    </form>
  );
}

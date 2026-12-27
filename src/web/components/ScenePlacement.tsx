import { useEffect, useMemo, useState } from "react";
import type { ClueRow, MonsterRow, SceneHotspot } from "../clientApi";
import {
  createAdminClue,
  createAdminMonster,
  createAdminNpc,
  getAdminClues,
  getAdminMonsters,
  placeAdminHotspot,
  removeAdminHotspot,
} from "../clientApi";

type Kind = "npc" | "monster" | "clue" | "sign";
const LABEL: Record<Kind, string> = { npc: "NPC", monster: "Monster", clue: "Clue", sign: "Sign" };

export type ScenePreselect = { kind: Kind; refId: string; label?: string };

export function ScenePlacement({
  roomId,
  npcs,
  hotspots,
  onPlaced,
  preselect,
}: {
  roomId: string;
  npcs: { id: string; name: string }[];
  hotspots: SceneHotspot[];
  onPlaced: () => void;
  preselect?: ScenePreselect | null;
}) {
  const [monsters, setMonsters] = useState<MonsterRow[]>([]);
  const [clues, setClues] = useState<ClueRow[]>([]);
  const [mysteries, setMysteries] = useState<{ id: string; title: string }[]>([]);
  const [kind, setKind] = useState<Kind>("npc");
  const [refId, setRefId] = useState("");
  const [signText, setSignText] = useState("Notice board");
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      getAdminMonsters().catch(() => ({ monsters: [] })),
      getAdminClues().catch(() => ({ clues: [], mysteries: [] })),
    ]).then(([m, c]) => {
      setMonsters(m.monsters);
      setClues(c.clues);
      setMysteries(c.mysteries);
    });
  }, [roomId]);

  useEffect(() => {
    if (!preselect) return;
    setKind(preselect.kind);
    setRefId(preselect.refId);
    setStatus(`Selected ${LABEL[preselect.kind]} “${preselect.label ?? preselect.refId}”. Click Place.`);
  }, [preselect]);

  const choices = useMemo(() => {
    if (kind === "npc") return npcs.map((n) => ({ id: n.id, label: n.name }));
    if (kind === "monster") return monsters.map((m) => ({ id: m.id, label: m.name }));
    if (kind === "clue") return clues.map((c) => ({ id: c.id, label: `${c.name} · ${c.mysteryTitle}` }));
    return [];
  }, [kind, npcs, monsters, clues]);

  useEffect(() => {
    if (choices.length && !choices.some((c) => c.id === refId)) setRefId(choices[0]!.id);
  }, [choices, refId]);

  async function doPlace(k: Kind, id: string, label: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await placeAdminHotspot({ roomId, kind: k, ...(id ? { refId: id } : {}), label });
      setStatus(`Placed ${LABEL[k]} “${res.hotspot.label}”.`);
      onPlaced();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function createAndPlace(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      if (kind === "npc") {
        const { npc } = await createAdminNpc({
          name,
          type: "npc",
          location: roomId,
          description: newNotes.trim(),
          disposition: "uncertain",
          knows: [],
          doesNotKnow: [],
        });
        await doPlace("npc", npc.id, npc.name);
      } else if (kind === "monster") {
        const { monster } = await createAdminMonster({
          name,
          hp: 8,
          ac: 13,
          attackBonus: 3,
          damageDice: [1, 6],
          dexMod: 0,
          xp: 100,
          damageType: "slashing",
          notes: newNotes.trim(),
        });
        await doPlace("monster", monster.id, monster.name);
      } else if (kind === "clue") {
        const mysteryId = mysteries[0]?.id ?? "";
        if (!mysteryId) throw new Error("No mystery to hold the clue.");
        const { clue } = await createAdminClue({
          mysteryId,
          name,
          description: newNotes.trim(),
          location: roomId,
          tags: [],
        });
        await doPlace("clue", clue.id, clue.name);
      } else if (kind === "sign") {
        await doPlace("sign", "", name);
      }
      setCreating(false);
      setNewName("");
      setNewNotes("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(h: SceneHotspot) {
    if (!confirm(`Remove "${h.label}" from this room?`)) return;
    setBusy(true);
    setError(null);
    try {
      await removeAdminHotspot(roomId, h.id);
      setStatus(`Removed ${LABEL[h.kind as Kind] ?? h.kind} “${h.label}”.`);
      onPlaced();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="scene-place">
      <div className="sprite-panel-head">
        <h3>Add to this room</h3>
        <button type="button" className="ghost small-btn" onClick={() => setCreating((v) => !v)}>
          {creating ? "Cancel" : `+ New ${LABEL[kind]}`}
        </button>
      </div>

      {creating ? (
        <form className="mb-form" onSubmit={createAndPlace}>
          <label className="field"><span>New {LABEL[kind].toLowerCase()} name</span>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={kind === "clue" ? "Frost on the glass" : kind === "monster" ? "Cellar Rat" : kind === "sign" ? "Brewer's verse" : "Barkeep"} autoFocus />
          </label>
          <label className="field"><span>{kind === "clue" ? "Description (hidden until found)" : kind === "monster" ? "DM notes" : kind === "sign" ? "Sign text (shown when read)" : "Description"}</span>
            <textarea rows={2} value={newNotes} onChange={(e) => setNewNotes(e.target.value)} />
          </label>
          <button type="submit" className="primary small-btn" disabled={!newName.trim() || busy}>
            {busy ? "Creating…" : `Create & place ${LABEL[kind]}`}
          </button>
        </form>
      ) : (
        <>
          <div className="placement-row">
            <label className="field"><span>Type</span>
              <select value={kind} onChange={(e) => { setKind(e.target.value as Kind); setRefId(""); }}>
                {(Object.keys(LABEL) as Kind[]).map((k) => <option key={k} value={k}>{LABEL[k]}</option>)}
              </select>
            </label>
            {kind === "sign" ? (
              <label className="field"><span>Sign text</span>
                <input value={signText} onChange={(e) => setSignText(e.target.value)} placeholder="Notice board" />
              </label>
            ) : (
              <label className="field"><span>From library</span>
                <select value={refId} onChange={(e) => setRefId(e.target.value)}>
                  {choices.length === 0 && <option value="">— none yet —</option>}
                  {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
            )}
            <button
              type="button"
              className="primary small-btn"
              disabled={busy || (kind === "sign" ? !signText.trim() : !refId)}
              onClick={() => doPlace(kind, kind === "sign" ? "" : refId, kind === "sign" ? signText : (choices.find((c) => c.id === refId)?.label ?? refId))}
            >
              {busy ? "Placing…" : "Place"}
            </button>
          </div>
        </>
      )}

      {error && <p className="error">{error}</p>}
      {status && <p className="sprite-status">{status}</p>}

      <div className="placement-existing">
        <strong>In this room:</strong>
        {hotspots.length === 0 ? (
          <span className="muted small"> nothing yet</span>
        ) : (
          <div className="placement-chips">
            {hotspots.map((h) => (
              <span key={h.id} className={`placement-chip ${h.kind}`}>
                {LABEL[h.kind as Kind] ?? h.kind}: {h.label}
                <button type="button" onClick={() => remove(h)} disabled={busy} aria-label={`Remove ${h.label}`}>×</button>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

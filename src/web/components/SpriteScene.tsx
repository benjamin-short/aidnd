import { useEffect, useState } from "react";
import {
  getSceneLayout,
  getWorld,
  type PublicWorldNpc,
  type SceneHotspot,
  type SceneLayout,
} from "../clientApi";
import { ScenePlayfield, type RemoteSprite } from "./ScenePlayfield";
import { NpcDialog } from "./NpcDialog";
import { NoticeDialog } from "./NoticeDialog";

export type Sprite = {
  userId: string;
  x: number;
  y: number;
  username?: string;
};

type Props = {
  myUserId: string;
  myUsername: string;
  /** Location (playfield) to render — defaults to the tavern. */
  locationId?: string;
  otherSprites: Sprite[];
  /** Clue ids already discovered (rendered as collected). */
  discoveredClues?: string[];
  onPositionChange: (x: number, y: number, locationId: string) => void;
  onInteract: (sprite: Sprite) => void;
  onNpc?: (hotspot: SceneHotspot, npc: PublicWorldNpc | null) => void;
  /** May resolve to the narration to show in the scene (e.g. the clue write-up). */
  onClue?: (
    hotspot: SceneHotspot,
    alreadyFound: boolean,
  ) => Promise<{ text: string; chip?: string } | void> | void;
  onExit?: (locationId: string) => void;
  onLeave: () => void;
  dmName?: string;
  dmSnark?: string;
  /** Session id, used to scope NPC conversation history. */
  sessionId?: string | null;
  /** Player character name, passed to the NPC for in-character address. */
  characterName?: string;
};

// World NPC descriptions are global and static during a session — fetch once.
// Failures are not cached so a transient error can retry on the next mount.
let worldNpcsCache: Promise<Map<string, PublicWorldNpc>> | null = null;
function worldNpcs(): Promise<Map<string, PublicWorldNpc>> {
  if (!worldNpcsCache) {
    worldNpcsCache = getWorld()
      .then((w) => new Map(w.npcs.map((n) => [n.id, n])))
      .catch((e: unknown) => {
        worldNpcsCache = null; // allow retry later
        throw e;
      });
  }
  return worldNpcsCache;
}

/**
 * Lobby sprite scene: loads the walkable layout for a location and renders it
 * through the generic ScenePlayfield engine. Kept as a wrapper so the tavern
 * entry point (and its HUD) stays stable while the engine underneath is
 * data-driven and reusable for any map.
 */
export function SpriteScene({
  myUserId,
  myUsername,
  locationId = "twisted-tea-kettle",
  otherSprites,
  discoveredClues,
  onPositionChange,
  onInteract,
  onNpc,
  onClue,
  onExit,
  onLeave,
  dmName,
  dmSnark,
  sessionId,
  characterName,
}: Props) {
  const [layout, setLayout] = useState<SceneLayout | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [npcs, setNpcs] = useState<Map<string, PublicWorldNpc>>(new Map());
  const [talkingTo, setTalkingTo] = useState<PublicWorldNpc | null>(null);
  const [narratorOpen, setNarratorOpen] = useState(false);
  /** In-scene read-only message (clue found, sign, wave) shown in the dialog band. */
  const [notice, setNotice] = useState<{ title: string; eyebrow: string; text: string; chip?: string; busy: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLayout(null);
    setLoadError(null);
    getSceneLayout(locationId)
      .then(({ layout }) => {
        if (!cancelled) setLayout(layout);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      });
    worldNpcs().then((m) => {
      if (!cancelled) setNpcs(m);
    });
    return () => {
      cancelled = true;
    };
  }, [locationId]);

  const handleNpc = (hotspot: SceneHotspot) => {
    const npc = hotspot.refId ? npcs.get(hotspot.refId) ?? null : null;
    if (npc) {
      // Open an in-character dialogue with the NPC.
      setNarratorOpen(false);
      setNotice(null);
      setTalkingTo(npc);
    } else {
      onNpc?.(hotspot, null);
      setNotice({ title: hotspot.label, eyebrow: "npc", text: hotspot.prompt ?? "They have nothing to say.", busy: false });
    }
  };

  const handleSign = (hotspot: SceneHotspot) => {
    onNpc?.(hotspot, null);
    setNotice({ title: hotspot.label, eyebrow: "sign", text: hotspot.prompt ?? "Nothing new here.", busy: false });
  };

  const handleClue = async (hotspot: SceneHotspot, alreadyFound: boolean) => {
    // Show the narrator composing right away — discovery makes an LLM call.
    setNotice({ title: hotspot.label, eyebrow: alreadyFound ? "already noted" : "clue", text: "", busy: true });
    try {
      const res = await onClue?.(hotspot, alreadyFound);
      setNotice({
        title: hotspot.label,
        eyebrow: alreadyFound ? "already noted" : "clue",
        text: (res && res.text) || hotspot.prompt || "Nothing more to see.",
        chip: res?.chip,
        busy: false,
      });
    } catch (e: unknown) {
      setNotice({
        title: hotspot.label,
        eyebrow: "clue",
        text: e instanceof Error ? e.message : "Something went wrong.",
        busy: false,
      });
    }
  };

  const handleWave = (sprite: Sprite) => {
    onInteract(sprite);
    setNotice({ title: sprite.username ?? "Player", eyebrow: "adventurer", text: `${sprite.username ?? "Someone"} waves at you.`, busy: false });
  };

  const openNarrator = () => {
    setTalkingTo(null);
    setNotice(null);
    setNarratorOpen(true);
  };

  const dialogOpen = talkingTo !== null || narratorOpen || notice !== null;

  return (
    <div className="sprite-scene">
      {loadError ? (
        <div className="panel playfield-error">
          <p className="error">{loadError}</p>
          <button type="button" className="primary" onClick={onLeave}>
            Back
          </button>
        </div>
      ) : !layout ? (
        <p className="muted">Loading {locationId}…</p>
      ) : (
        <ScenePlayfield
          layout={layout}
          myUserId={myUserId}
          myUsername={myUsername}
          remoteSprites={otherSprites.map<RemoteSprite>((s) => ({
            userId: s.userId,
            x: s.x,
            y: s.y,
            username: s.username ?? "Player",
          }))}
          discoveredClues={discoveredClues}
          onPositionChange={onPositionChange}
          onInteractSprite={(sprite) =>
            handleWave({ userId: sprite.userId, x: sprite.x, y: sprite.y, username: sprite.username })
          }
          onInteractNpc={handleNpc}
          onInteractClue={(h, found) => void handleClue(h, found)}
          onInteractSign={handleSign}
          onInteractNothing={openNarrator}
          onExit={onExit}
          dmName={dmName}
          dmSnark={dmSnark}
          inputLocked={dialogOpen}
        />
      )}
      {talkingTo && (
        <NpcDialog
          inline
          mode="npc"
          npc={talkingTo}
          sessionId={sessionId}
          characterName={characterName}
          onClose={() => setTalkingTo(null)}
        />
      )}
      {notice && !talkingTo && !narratorOpen && (
        <NoticeDialog
          title={notice.title}
          eyebrow={notice.eyebrow}
          text={notice.text}
          chip={notice.chip}
          busy={notice.busy}
          onClose={() => setNotice(null)}
        />
      )}
      {narratorOpen && !talkingTo && (
        <NpcDialog
          inline
          mode="narrator"
          dmName={dmName}
          sessionId={sessionId}
          characterName={characterName}
          onClose={() => setNarratorOpen(false)}
        />
      )}
      <div className="sprite-hud">
        <span className="sprite-hint">
          WASD / arrows or click to move · E / click to interact · walk into a glowing door to travel
        </span>
        <div className="sprite-hud-actions">
          <button type="button" className="ghost small-btn" onClick={openNarrator} disabled={dialogOpen}>
            💬 Talk to narrator
          </button>
          <button type="button" className="primary" onClick={onLeave} disabled={dialogOpen}>
            Leave &amp; enter chat
          </button>
        </div>
      </div>
    </div>
  );
}
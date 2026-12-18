import { useEffect, useMemo, useRef, useState } from "react";
import {
  getSceneLayout,
  isMonsterCombatant,
  getWorld,
  type Character,
  type CombatState,
  type DiceResult,
  COMBAT_REACH_PX,
  type PlayerCombatAction,
  type PublicWorldNpc,
  type NpcTalk,
  type PartyDot,
  type SceneHotspot,
  type SceneLayout,
  type SessionPayload,
  type UiMessage,
} from "../clientApi";
import { ScenePlayfield, type RemoteSprite } from "./ScenePlayfield";
import { CombatBar } from "./CombatBar";
import { NpcDialog } from "./NpcDialog";
import { NoticeDialog } from "./NoticeDialog";
import { ReadyDialog } from "./ReadyDialog";
import { PixelHud } from "./PixelHud";
import { PixelMenu, type GameActions } from "./PixelMenu";

/** What an in-world action produced, to show back in the dialog box. */
export type Narration = { text: string; chip?: string };

/** Game-state actions the scene can trigger; each resolves to the narrator's write-up. */
export type SceneActionHandlers = {
  explore: (id:string,pos?:{x:number;y:number}|null)=>Promise<Narration|void>;
  /** Close the shared NPC conversation (speaker only). */
  endNpcTalk: (npcId: string) => Promise<unknown>;
  attack: () => Promise<Narration | void>;
  check: (skill: "str" | "dex") => Promise<Narration | void>;
  heal: () => Promise<Narration | void>;
  damage: () => Promise<Narration | void>;
  rest: () => Promise<Narration | void>;
  combatStart: () => Promise<Narration | void>;
  /** Start a fight with a world monster hotspot (starts the encounter). */
  combatStartMonster: (hotspotId: string, playerPos?: {x:number;y:number} | null) => Promise<Narration | void>;
  /** One action per turn; "end-turn" lets the monster act. Reports walked px + position (reach). */
  combatTurn: (
    action: PlayerCombatAction,
    movementUsed?: number,
    playerPos?: { x: number; y: number } | null,
    targetId?: string | null,
    path?: {x:number;y:number}[],
    spell?: string,
    slot?: number,
    item?: string,
  ) => Promise<Narration | void>;
  combatEnd: () => Promise<Narration | void>;
  /** Equip a weapon/armor/shield by item name (null unequips). */
  equip: (slot: "weapon" | "armor" | "shield", item: string | null) => Promise<Narration | void>;
  /** Rest kind — short heals a chunk, long restores everything. */
  restKind: (kind: "short" | "long") => Promise<Narration | void>;
};

export type Sprite = {
  look?: Pick<Character,"race"|"appearance"|"name">;
  userId: string;
  x: number;
  y: number;
  username?: string;
};

type Props = {
  myUserId: string;
  myUsername: string;
  isAdmin?: boolean;
  /** The player's own character sheet and live combat state (HUD + menu). */
  character: Character;
  combat: CombatState | null;
  /** Full story so far, for the menu's journal. */
  messages: UiMessage[];
  liveText:string;
  diceHistory: DiceResult[];
  /** Location (playfield) to render — defaults to the tavern. */
  locationId?: string;
  otherSprites: Sprite[];
  /** Clue ids already discovered (rendered as collected). */
  discoveredClues?: string[];
  /** Monster spots defeated this session ("sceneId:hotspotId") — not drawn. */
  cellar: string[];
  slainSpots?: string[];
  /** Live NPC conversations, keyed by npcId — others can listen in. */
  npcTalks?: Record<string, NpcTalk>;
  /** Live party positions + explored rooms for the in-game map */
  party?: PartyDot[];
  visited?: string[];
  /** Quest journal from the session flags */
  quests?: import("../clientApi").Quest[];
  /** Stealth state + actions for the HIDE button and view-cone perception */
  hidden?: boolean;
  onToggleHide?: () => void;
  onPerception?: (npcId: string) => void;
  onPositionChange: (x: number, y: number, locationId: string) => void;
  onInteract: (sprite: Sprite) => void;
  onNpc?: (hotspot: SceneHotspot, npc: PublicWorldNpc | null) => void;
  /** May resolve to the narration to show in the scene (e.g. the clue write-up). */
  onClue?: (
    hotspot: SceneHotspot,
    alreadyFound: boolean,
  ) => Promise<{ text: string; chip?: string } | void> | void;
  onExit?: (locationId: string) => void;
  onExitToLobby: () => void;
  dmName?: string;
  dmSnark?: string;
  /** Session id, used to scope NPC conversation history. */
  sessionId: string;
  /** Where the player last came from — the playfield spawns inside the matching door. */
  spawnFrom?: string | null;
  /** Session status: "lobby" (players waiting) or "playing". */
  sessionStatus?: string;
  /** Players in the session and who has readied up (lobby only). */
  players?: string[];
  ready?: string[];
  /** Whether this lobby is private to its owner. */
  solo?: boolean;
  /** Toggle the caller's ready state; resolves to the updated session. */
  onReadyToggle?: (sessionId: string) => Promise<SessionPayload>;
  busy: boolean;
  error: string | null;
  ambientOn: boolean;
  onToggleAmbient: () => void;
  actions: SceneActionHandlers;
  onRoll: (sides: number, numDice: number, modifier: number) => void;
  onDiscover: (payload: unknown) => void;
  onExport: () => void;
  /** The narrator conversation changed the saved session — sync the app. */
  onSession?: (payload: SessionPayload) => void;
  /** Lobby host only: start the adventure for everyone waiting in the scene. */
  onBeginAdventure?: () => void;
  /** Opening narration to show once on arrival (new game / adventure begins). */
  intro?: Narration | null;
  onIntroShown?: () => void;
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
  isAdmin = false,
  character,
  combat,
  messages,
  liveText,
  diceHistory,
  locationId = "twisted-tea-kettle",
  otherSprites,
  discoveredClues,
  cellar,
  npcTalks,
  party,
  visited,
  quests,
  hidden,
  onToggleHide,
  onPerception,
  slainSpots,
  onPositionChange,
  onInteract,
  onNpc,
  onClue,
  onExit,
  onExitToLobby,
  dmName,
  dmSnark,
  sessionId,
  busy,
  error,
  ambientOn,
  onToggleAmbient,
  actions,
  onRoll,
  onDiscover,
  onExport,
  onSession,
  onBeginAdventure,
  intro,
  onIntroShown,
  spawnFrom,
  sessionStatus,
  players,
  ready,
  solo,
  onReadyToggle,
}: Props) {
  const characterName = character.name;
  const [baseLayout, setLayout] = useState<SceneLayout | null>(null);
  const [playing,setPlaying]=useState(false);
  const opened = cellar.includes("cellar:open");
  const cleared = slainSpots?.includes("kettle-cellar:vault-guard");
  const layout = useMemo(()=>baseLayout?.id === "kettle-cellar" ? {...baseLayout,
    props:baseLayout.props.filter(p=>!(p.id==="brew-gate" && opened || p.id==="guard-gate" && cleared))
  } : baseLayout,[baseLayout,opened,cleared]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [npcs, setNpcs] = useState<Map<string, PublicWorldNpc>>(new Map());
  const [talkingTo, setTalkingTo] = useState<PublicWorldNpc | null>(null);
  const [listeningNpcId, setListeningNpcId] = useState<string | null>(null);
  const listeningTalk = listeningNpcId ? npcTalks?.[listeningNpcId] : undefined;
  // The speaker wrapped up (or went stale) while we were listening.
  useEffect(() => {
    if (listeningNpcId && !listeningTalk) setListeningNpcId(null);
  }, [listeningNpcId, listeningTalk]);
  const [narratorOpen, setNarratorOpen] = useState(false);
  /** In-scene read-only message (clue found, sign, wave) shown in the dialog band. */
  const [notice, setNotice] = useState<{ title: string; eyebrow: string; text: string; chip?: string; busy: boolean } | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  // Ignore historical replies on load. A combat reply can replace an older
  // entry in place, so checking just the tail would miss delayed narration.
  const seenReplies = useRef(new Set(messages.map(m => m.narrationId)));
  const [pendingReplies, setPendingReplies] = useState<UiMessage[]>([]);
  useEffect(() => {
    const fresh = messages.filter(m => m.narrationId && !seenReplies.current.has(m.narrationId));
    for (const m of fresh) seenReplies.current.add(m.narrationId);
    if (fresh.length && !narratorOpen) setPendingReplies(queue => [...queue, ...fresh]);
  }, [messages, narratorOpen]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [readyOpen, setReadyOpen] = useState(false);
  const [readyBusy, setReadyBusy] = useState(false);
  /** px walked this combat turn (playfield-reported; drives the combat bar) */
  const [combatWalked, setCombatWalked] = useState(0);
  /** Where the player stands during a fight (playfield-reported; reach checks) */
  const [playerPos, setPlayerPos] = useState<{ x: number; y: number } | null>(null);

  const livePosition = useRef(playerPos);

  const reacting = useRef(false);
  const path = useRef<{ x: number; y: number }[]>([]);
  const [chosen, select] = useState<string | null>(null);
  /** Attack targeting mode — press ATTACK to arm, click an enemy to confirm. */
  const [attackMode, setAttackMode] = useState(false);
  /** Auto-approach: walk to an out-of-reach target, then swing on arrival. */
  const [approach, setApproach] = useState<{ targetId: string; x: number; y: number } | null>(null);
  /** "Leave reach?" confirmation — set when the player tries to walk out of melee */
  const [leaveReachOpen, setLeaveReachOpen] = useState(false);
  const leaveReachOk = useRef(false);
  useEffect(() => {
    if (!combat?.active) {
      select(null);
      setCombatWalked(0);
      setApproach(null);
      setAttackMode(false);
    } else setPlayerPos(livePosition.current);
  }, [combat?.active]);
  const foes = combat?.combatants.filter(isMonsterCombatant).filter((m) => m.alive) ?? [];
  const hero = combat?.combatants.find((c) => c.kind === "player" && (c.userId ?? "") === myUserId);
  const current = combat?.initiative?.order?.[combat.initiative.cursor ?? 0];
  const acting = combat?.active ? combat.combatants.find(c=>c.id===current) : null;
  const myTurn = !!hero && hero.id === current;
  useEffect(() => {
    path.current = [];
    leaveReachOk.current = false;
    setLeaveReachOpen(false);
  }, [combat?.round, current, combat?.active]);
  // Attack targeting: click ATTACK, then click a foe — in reach swings now, out of reach auto-paths and swings on arrival.
  const selectTarget = (id: string) => {
    select(id);
    if (!attackMode) return;
    setAttackMode(false);
    const t = foes.find((m) => m.id === id);
    if (!t) return;
    // Ranged weapons attack from their weapon range instead of closing in.
    const weapon = (character.equipped?.weapon ?? "").toLowerCase();
    const ranged = /bow|crossbow|sling/.test(weapon);
    const rangePx = ranged ? 80 * 10 : COMBAT_REACH_PX;
    const reach = playerPos && t.pos ? Math.hypot(playerPos.x - t.pos.x, playerPos.y - t.pos.y) : Infinity;
    if (t.pos && reach > rangePx) {
      setApproach({ targetId: t.id, x: t.pos.x, y: t.pos.y });
    } else {
      void menuActionsRef.current.combatTurn("attack");
    }
  };
  const target = foes.find((m) => m.id === chosen) ?? (foes.length === 1 ? foes[0] : null);
  // Switching targets (or losing one) cancels any auto-approach.
  useEffect(() => setApproach(null), [target?.id, target?.pos?.x, target?.pos?.y]);
  const fight =
    combat?.active && combat.source?.scene === locationId
      ? {
          hideHotspotId: combat.source.hotspotId,
          monsters: foes.flatMap((m) =>
            m.pos ? [{ id: m.id, name: m.name, refId: m.refId, ...m.pos, selected: m === target }] : [],
          ),
        }
      : null;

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
    const talk = hotspot.refId ? npcTalks?.[hotspot.refId] : undefined;
    if (npc && talk && talk.userId !== myUserId) {
      // Someone else is mid-conversation — offer the transcript instead.
      setNarratorOpen(false);
      setNotice(null);
      setTalkingTo(null);
      setListeningNpcId(hotspot.refId!);
      return;
    }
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
    if(hotspot.id === "ring-toss") {setPlaying(true);return;}
    if(locationId === "kettle-cellar") {
      if(hotspot.id.startsWith("arrow-")) return;
      runAction(hotspot.label,()=>actions.explore(hotspot.id,livePosition.current));
      return;
    }
    onNpc?.(hotspot, null);
    setNotice({ title: hotspot.label, eyebrow: "sign", text: hotspot.prompt ?? "Nothing new here.", busy: false });
  };

  /** Engage a monster hotspot — the fight starts and the narrator writes it up. */
  const handleMonster = (hotspot: SceneHotspot) => {
    if (combat?.active) {
      setNotice({ title: hotspot.label, eyebrow: "monster", text: "A fight is already in progress.", busy: false });
      return;
    }
    runCombat(() => actions.combatStartMonster(hotspot.id, livePosition.current));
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

  const isLobby = sessionStatus === "lobby";

  const openReady = () => {
    setTalkingTo(null);
    setNarratorOpen(false);
    setNotice(null);
    setReadyOpen(true);
  };

  const handleDm = () => {
    if (isLobby) openReady();
    else openNarrator();
  };

  const toggleReady = async () => {
    if (!onReadyToggle || readyBusy) return;
    setReadyBusy(true);
    try {
      const payload = await onReadyToggle(sessionId);
      // Stay in sync with the saved session. If the game started, the intro notice shows.
      if (payload.status !== "lobby") setReadyOpen(false);
    } catch {
      // Leave the dialog open so the player can retry or close it.
    } finally {
      setReadyBusy(false);
    }
  };

  const openNarrator = () => {
    setTalkingTo(null);
    setNotice(null);
    setReadyOpen(false);
    setNarratorOpen(true);
  };

  const reply = !talkingTo && !narratorOpen && !notice && !readyOpen && !menuOpen ? pendingReplies[0] : undefined;
  const dialogOpen = playing || talkingTo !== null || narratorOpen || notice !== null || readyOpen || !!reply || !!listeningTalk;

  const openMenu = () => {
    setTalkingTo(null);
    setNarratorOpen(false);
    setNotice(null);
    setMenuOpen(true);
  };

  // Esc / M open the menu from the map (the menu handles its own closing keys).
  useEffect(() => {
    if (menuOpen || dialogOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
      if (e.key === "Escape" || e.key.toLowerCase() === "m") {
        e.preventDefault();
        openMenu();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, dialogOpen]);

  // Opening narration (new game / adventure begins) shows once, right in the scene.
  useEffect(() => {
    if (!intro) return;
    setNotice({ title: dmName ?? "Narrator", eyebrow: "narrator", text: intro.text, chip: intro.chip, busy: false });
    onIntroShown?.();
  }, [intro]);

  /** Run a game action, then show the narrator's write-up in the dialog box. */
  const runAction = (label: string, fn: () => Promise<Narration | void>) => {
    setMenuOpen(false);
    setTalkingTo(null);
    setNarratorOpen(false);
    setNotice({ title: label, eyebrow: "action", text: "", busy: true });
    fn()
      .then((res) => {
        setNotice({ title: label, eyebrow: "action", text: res?.text || "Done.", chip: res?.chip, busy: false });
      })
      .catch((e: unknown) => {
        setNotice({ title: label, eyebrow: "action", text: e instanceof Error ? e.message : "That didn't work.", busy: false });
      });
  };

  const runCombat = (fn: () => Promise<Narration | void>) => {
    setMenuOpen(false);
    setNotice(null);
    void fn().catch((e) =>
      setNotice({ title: "Combat", eyebrow: "action", text: String(e.message ?? e), busy: false }),
    );
  };

  const menuActionsRef = useRef({} as GameActions);
  const menuActions: GameActions = {
    attack: () => runAction("ATTACK", actions.attack),
    check: (skill) => runAction(`${skill.toUpperCase()} CHECK`, () => actions.check(skill)),
    heal: () => runAction("HEAL", actions.heal),
    damage: () => runAction("DAMAGE", actions.damage),
    drink: () => runAction("Health potion",()=>actions.explore("drink")),
    rest: () => runAction("REST", actions.rest),
    combatStart: () => runCombat(actions.combatStart),
    combatTurn: (action, spell, slot, item) =>
      runCombat(async () => {
        const result = await actions.combatTurn(action, combatWalked, playerPos, target?.id, path.current, spell, slot, item);
        path.current = [];
        return result;
      }),
    equip: (slot, item) => runAction("EQUIP", () => actions.equip(slot, item)),
    restKind: (kind) => runAction(kind === "long" ? "LONG REST" : "SHORT REST", () => actions.restKind(kind)),
    combatEnd: () => runCombat(actions.combatEnd),
  };
  menuActionsRef.current = menuActions;

  return (
    <div className="sprite-scene px-play">
      <PixelHud character={character} combat={combat} hidden={hidden} onToggleHide={onToggleHide} onMenu={openMenu} menuOpen={menuOpen} />
      {loadError ? (
        <div className="px-panel playfield-error">
          <p className="error">{loadError}</p>
          <button type="button" className="px-btn gold" onClick={onExitToLobby}>
            BACK
          </button>
        </div>
      ) : !layout ? (
        <p className="px-dim">Loading {locationId}…</p>
      ) : (
        <div className="playfield-wrap">
        <ScenePlayfield
          layout={layout}
          myUserId={myUserId}
          actorId={acting?.kind === "player" ? acting.userId ?? "" : acting?.id}
          myLook={character}
          effects={combat?.effects}
          myUsername={myUsername}
          remoteSprites={otherSprites.map<RemoteSprite>((s) => ({
            userId: s.userId,
            look:s.look,
            x: s.x,
            y: s.y,
            username: s.username ?? "Player",
          }))}
          discoveredClues={discoveredClues}
          cellar={cellar}
          npcTalks={npcTalks}
          talkingNpcId={talkingTo?.id ?? null}
          slainSpots={slainSpots}
          surfaces={combat?.surfaces}
          movement={combat?.active && hero ? myTurn ? combat.movement : {used:0,max:0} : null}
          approachTarget={approach}
          onApproachArrive={() => {
            setApproach(null);
            void menuActions.combatTurn("attack");
          }}
          onApproachCancel={() => setApproach(null)}
          hidden={hidden}
          onPerception={onPerception}
          turnKey={combat?.active && hero ? `${combat.round}:${current}` : undefined}
          combatOrigin={combat?.active ? hero?.pos : null}
          onCombatMovement={setCombatWalked}
          combatFight={fight}
          targeting={attackMode}
          targetRadius={COMBAT_REACH_PX}
          onCombatSelect={selectTarget}
          confirmLeaveReach={leaveReachOk.current}
          onConfirmLeaveReach={() => { if (!leaveReachOk.current) setLeaveReachOpen(true); }}
          onCombatPosition={(pos, walked) => {
            const from = livePosition.current;
            livePosition.current = pos;
            if (layout.id === "kettle-cellar" && !busy && !dialogOpen && !(hero && combat?.active)) {
              const trap=layout.hotspots.find(h=>h.id.startsWith("arrow-") && !cellar.includes(`cellar:${h.id}`) && Math.hypot(pos.x-h.x,pos.y-h.y)<=(h.radius??40));
              if(trap) runAction("Arrow trap",()=>actions.explore(trap.id,pos));
            }
            if (combat?.active) setPlayerPos(pos);
            if (myTurn && combat?.active && !busy) {
              const prev = path.current.at(-1);
              if (!prev || prev.x !== pos.x || prev.y !== pos.y) path.current.push(pos);
              if (from && walked != null && !combat.disengaged && !reacting.current && foes.some(m =>
                m.pos && !m.reacted && Math.hypot(from.x-m.pos.x,from.y-m.pos.y) <= COMBAT_REACH_PX &&
                Math.hypot(pos.x-m.pos.x,pos.y-m.pos.y) > COMBAT_REACH_PX)) {
                reacting.current = true;
                void actions.combatTurn("move", walked, pos, null, path.current)
                  .then(() => { path.current = []; })
                  .catch(() => { /* retain the path for the next submitted action */ })
                  .finally(() => { reacting.current = false; });
              }
            }
          }}
          onPositionChange={onPositionChange}
          onInteractSprite={(sprite) =>
            handleWave({ userId: sprite.userId, x: sprite.x, y: sprite.y, username: sprite.username })
          }
          onInteractNpc={handleNpc}
          onInteractClue={(h, found) => void handleClue(h, found)}
          onInteractSign={handleSign}
          onInteractMonster={handleMonster}
          onInteractNothing={openNarrator}
          onExit={combat?.active && hero ? undefined : onExit}
          dmName={dmName}
          dmSnark={dmSnark}
          onInteractDm={handleDm}
          inputLocked={playing || (dialogOpen && !reply && !combat?.active) || readyOpen || menuOpen || busy || !!(hero && combat?.active && combat.resolving)}
          spawnFrom={spawnFrom}
        />
        {combat?.active && (
          <CombatBar
            combat={combat}
            busy={busy || !!combat.resolving || !myTurn}
            character={character}
            heroId={hero?.id}
            distances={Object.fromEntries(foes.flatMap(m => m.pos && playerPos ? [[m.id, Math.hypot(m.pos.x-playerPos.x,m.pos.y-playerPos.y)]] : []))}
            targetId={target?.id ?? null}
            onSelect={selectTarget}
            walked={combatWalked}
            budgetLeft={Math.max(0, (combat.movement?.max ?? 300) - Math.max(combatWalked, combat.movement?.used ?? 0))}
            attackMode={attackMode}
            onAction={(action, spell, slot, item) => {
              if (action === "attack") {
                if (attackMode) { setAttackMode(false); return; }
                setAttackMode(true);
                return;
              }
              if (action === "use-item") {
                // Items don't need a target unless they're scrolls with a target spell
                menuActions.combatTurn("use-item", undefined, undefined, item);
                return;
              }
              menuActions.combatTurn(action, spell, slot, item);
            }}
          />
        )}
        </div>
      )}
      {playing && <RingToss close={()=>setPlaying(false)}/>}
      {listeningNpcId && listeningTalk && npcs.get(listeningNpcId) && (
        <ListenDialog npc={npcs.get(listeningNpcId)!} talk={listeningTalk} close={() => setListeningNpcId(null)} />
      )}
      {talkingTo && (
        <NpcDialog
          inline
          mode="npc"
          npc={talkingTo}
          character={character}
          sessionId={sessionId}
          characterName={characterName}
          onSession={onSession}
          onClose={() => {
            setTalkingTo(null);
            void actions.endNpcTalk(talkingTo.id).catch(() => undefined);
          }}
        />
      )}
      {notice && !talkingTo && !narratorOpen && (
        <NoticeDialog
          title={notice.title}
          eyebrow={notice.eyebrow}
          autoSeconds={combat?.active && notice.eyebrow === "narrator" ? 6 : undefined}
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
          sharedMessages={messages}
          partyStream={liveText}
          dmName={dmName}
          sessionId={sessionId}
          characterName={characterName}
          onSession={onSession}
          onClose={() => setNarratorOpen(false)}
        />
      )}
      {reply && (
        <NoticeDialog key={reply.narrationId} title={dmName ?? "Narrator"} eyebrow="narrator"
          autoSeconds={combat?.active ? 6 : undefined}
          text={reply.content} busy={false} onClose={() => setPendingReplies(queue => queue.slice(1))} />
      )}
      {!menuOpen && (
        <PartyLog open={logOpen} toggle={() => setLogOpen(open => !open)} messages={messages}
          liveText={liveText} exchange={combat?.resolving ? combat.lastExchange : undefined} dm={dmName ?? "Narrator"} />
      )}
      {leaveReachOpen && (
        <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Leave melee range?">
          <div className="confirm-box">
            <h3>Leave melee range?</h3>
            <p>Walking out of an enemy's reach provokes an opportunity attack. Move anyway?</p>
            <div className="confirm-actions">
              <button type="button" className="px-btn" onClick={() => setLeaveReachOpen(false)}>Stay</button>
              <button type="button" className="px-btn red" onClick={() => { leaveReachOk.current = true; setLeaveReachOpen(false); }}>
                Move anyway
              </button>
            </div>
          </div>
        </div>
      )}
      {error && <p className="px-toast" role="alert">{error}</p>}
      <div className="sprite-hud">
        <span className="sprite-hint">WASD move · E interact · Esc menu</span>
        <div className="sprite-hud-actions">
          <button type="button" className="px-btn" onClick={openNarrator} disabled={dialogOpen || menuOpen}>
            💬 TALK TO {(dmName ?? "NARRATOR").toUpperCase()}
          </button>
        </div>
      </div>
      {readyOpen && isLobby && (
        <ReadyDialog
          dmName={dmName}
          solo={solo === true}
          readyCount={ready?.length ?? 0}
          players={players?.length ?? 1}
          myReady={(ready ?? []).includes(myUserId)}
          busy={readyBusy}
          onConfirm={toggleReady}
          onCancel={() => setReadyOpen(false)}
        />
      )}
      {menuOpen && (
        <PixelMenu
          character={character}
          combat={combat}
          messages={messages}
          dmName={dmName ?? "Narrator"}
          currentUserId={myUserId || null}
          sessionId={sessionId}
          scene={locationId}
          party={party}
          visited={visited}
          diceHistory={diceHistory}
          busy={busy}
          isAdmin={isAdmin}
          ambientOn={ambientOn}
          actions={menuActions}
          onClose={() => setMenuOpen(false)}
          onToggleAmbient={onToggleAmbient}
          onRoll={onRoll}
          onDiscover={onDiscover}
          onExport={onExport}
          onExitToLobby={onExitToLobby}
          quests={quests}
          onBeginAdventure={onBeginAdventure}
          onReadyToggle={isLobby ? toggleReady : undefined}
          ready={ready?.includes(myUserId) === true}
          players={players?.length ?? 0}
          readyCount={ready?.length ?? 0}
          isLobby={isLobby}
        />
      )}
    </div>
  );
}

function PartyLog({ open, toggle, messages, liveText, exchange, dm }: {
  open: boolean;
  toggle: () => void;
  messages: UiMessage[];
  liveText: string;
  exchange?: string;
  dm: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    if (!open) follow.current = true;
    const el = ref.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [open, messages, liveText, exchange]);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      toggle();
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [open, toggle]);
  return (
    <aside className="party-log" aria-label="Party history">
      <button type="button" className="px-btn log-bubble" aria-controls="party-history" aria-expanded={open}
        aria-label={open ? "Close party log" : "Open party log"} title="Party log" onClick={toggle}>
        <svg width="28" height="26" viewBox="0 0 28 26" aria-hidden="true" fill="currentColor">
          <path d="M4 1h20v2h3v15h-3v2H12l-6 5v-5H4v-2H1V3h3z"/>
          <path fill="#241b17" d="M6 9h3v3H6zm6 0h3v3h-3zm6 0h3v3h-3z"/>
        </svg>
      </button>
      <section hidden={!open} id="party-history" className="px-panel log-panel">
        <header>PARTY LOG<button type="button" className="px-btn" onClick={toggle}>Close</button></header>
        {open && <div ref={ref} className="party-feed" role="log" tabIndex={0} aria-label="Narration and combat"
          onScroll={e => {
            const el = e.currentTarget;
            follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 16;
          }}>
          {messages.length === 0 && !liveText && !exchange && <p>No messages yet.</p>}
          {messages.map((m,i) => <article key={i}>
            <b>{m.role === "assistant" ? dm : m.username ?? "Player"}</b>
            {m.chip && <div className="log-roll">{m.chip}</div>}
            {m.content !== m.chip && <p>{m.content}</p>}
          </article>)}
          {exchange && <div className="log-roll">{exchange}</div>}
          {liveText && <p><b>{dm}</b> {liveText}</p>}
        </div>}
      </section>
    </aside>
  );
}

function RingToss({ close }: { close: () => void }) {
  const [throws, setThrows] = useState<boolean[]>([]);
  const peg = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  const toss = () => {
    const bar = peg.current!.getBoundingClientRect();
    const ring = marker.current!.getBoundingClientRect();
    setThrows([...throws, Math.abs(ring.x + ring.width / 2 - bar.x - bar.width / 2) <= bar.width * 0.12]);
  };
  return (
    <div className="npc-dialog panel inline-band" role="dialog" aria-label="Ring toss">
      <header className="npc-dialog-head">
        <h3>Lanternwake · Ring toss</h3>
        <button className="px-btn" onClick={close}>
          Leave
        </button>
      </header>
      <p>Throw when the ring crosses gold. {throws.map((hit) => (hit ? "★" : "×")).join(" ")}</p>
      <div className="toss-track" ref={peg}>
        <span ref={marker} />
      </div>
      {throws.length < 3 ? (
        <button className="px-btn gold" onClick={toss}>
          THROW {throws.length + 1}/3
        </button>
      ) : (
        <button className="px-btn" onClick={() => setThrows([])}>
          {throws.filter(Boolean).length}/3 · Play again
        </button>
      )}
    </div>
  );
}

/** Read-only transcript of a party member's live NPC conversation. */
function ListenDialog({ npc, talk, close }: { npc: PublicWorldNpc; talk: NpcTalk; close: () => void }) {
  const logRef = useRef<HTMLDivElement>(null);
  // New exchanges arrive through polling — follow the newest line.
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [talk.lines.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [close]);
  return (
    <div className="npc-dialog panel inline-band" role="dialog" aria-label={`Listening to ${talk.username}`}>
      <header className="npc-dialog-head">
        <div>
          <p className="eyebrow">listening in</p>
          <h3>
            {talk.username} · {npc.name}
          </h3>
        </div>
        <button type="button" className="ghost small-btn" onClick={close}>
          Leave
        </button>
      </header>
      <div ref={logRef} className="listen-log" role="log" tabIndex={0} aria-label="Conversation">
        {talk.lines.map((line, i) => (
          <p key={i} className={line.speaker === "npc" ? "listen-npc" : "listen-player"}>
            <b>{line.speaker === "npc" ? talk.npcName : talk.username}:</b> {line.text}
          </p>
        ))}
      </div>
      <p className="notice-hint">Esc to stop listening</p>
    </div>
  );
}

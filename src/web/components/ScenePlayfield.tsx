import { festivalPosition, NPC_VISION } from "../sceneEvents";
import { COMBAT_REACH_PX } from "../clientApi";
import { useCallback, useEffect, useRef } from "react";
import type { SceneLayout, SceneHotspot, Character, CombatEffect, NpcTalk } from "../clientApi";
import {
  DM_RADIUS,
  arrivalPoint,
  MOVE_SPEED,
  buildSolids,
  cameraFor,
  climbables,
  exitAt,
  findWalkablePoint,
  hotspotRadius,
  moveWithCollision,
  nearestHotspot,
  tryClimb,
  onClimbable,
  spawnPoint,
  approachPoint,
  viewportSize,
  type Solid,
  type Vec,
} from "../sceneEngine";
import { drawScene, hitSprite, inRect, type RenderSprite } from "../sceneRender";
import type { Facing } from "../pixelChars";

// Horizontal movement wins on diagonals. Only a complete stop holds the pose.
function heading(dx: number, dy: number, previous: Facing = 0): Facing {
  return dx < 0 ? -1 : dx > 0 ? 1 : dy !== 0 ? 0 : previous;
}

type Look = Pick<Character,"name"|"race"|"appearance">;
export type RemoteSprite = {
  look?:Look;
  userId: string;
  x: number;
  y: number;
  username: string;
};

type Props = {
  layout: SceneLayout;
  myUserId: string;
  myUsername: string;
  actorId?:string;
  effects?:CombatEffect[];
  myLook:Look;
  remoteSprites: RemoteSprite[];
  discoveredClues?: string[];
  /** Defeated monster spots ("sceneId:hotspotId") — drawn and interactable as cleared */
  cellar: string[];
  slainSpots?: string[];
  /** Live NPC conversations — busy NPCs advertise a listen-in prompt */
  npcTalks?: Record<string, NpcTalk>;
  /** Hotspot id of the NPC the local player is talking to — it freezes and faces them */
  talkingNpcId?: string | null;
  turnKey?: string;
  combatOrigin?: {x:number;y:number} | null;
  /** Combat movement budget in world px; null = free movement. Walking consumes it. */
  movement?: { used: number; max: number } | null;
  /** Walk here automatically (combat close-in); arrival triggers onApproachArrive. */
  approachTarget?: { x: number; y: number } | null;
  onApproachArrive?: () => void;
  onApproachCancel?: () => void;
  /** The local player is hidden — NPCs' view cones roll perception on entry */
  hidden?: boolean;
  onPerception?: (npcId: string) => void;
  /** Throttled report of distance walked this combat turn. */
  onCombatMovement?: (used: number) => void;
  /** The live fight — monsters drawn at interpolated positions; source hotspot hidden. */
  combatFight?: {
    monsters: { id: string; name: string; refId?: string; selected?: boolean; moving?: boolean; x: number; y: number }[];
    hideHotspotId?: string | null;
  } | null;
  /** Throttled report of where the player stands (drives reach checks in the UI). */
  onCombatPosition?: (pos: { x: number; y: number }, walked?: number) => void;
  /** Clicked a fight monster — select it as the attack target. */
  onCombatSelect?: (id: string) => void;
  /** True once the player confirmed they may leave melee reach this turn */
  confirmLeaveReach?: boolean;
  /** Fired when the player tries to walk out of melee range of every enemy */
  onConfirmLeaveReach?: () => void;
  /** Throttled position sync (world coords + the location we're standing in) */
  onPositionChange?: (x: number, y: number, locationId: string) => void;
  /** Oil/fire surfaces from the live fight (drawn on the floor) */
  surfaces?: { id: string; kind: "oil" | "fire"; x: number; y: number; r: number }[];
  /** Attack targeting mode — draws the range ring around the player */
  targeting?: boolean;
  /** Radius of the targeting ring in world px */
  targetRadius?: number;
  onInteractSprite?: (sprite: RemoteSprite) => void;
  onInteractNpc?: (hotspot: SceneHotspot) => void;
  /** alreadyFound = the clue was discovered before this interaction */
  onInteractClue?: (hotspot: SceneHotspot, alreadyFound: boolean) => void;
  onInteractSign?: (hotspot: SceneHotspot) => void;
  /** Engage a monster hotspot — starts a fight with the placed monster. */
  onInteractMonster?: (hotspot: SceneHotspot) => void;
  /** Interact key pressed while Winx is in reach — e.g. the ready-up or the narrator. */
  onInteractDm?: () => void;
  /** Interact key pressed with nothing in reach — e.g. open the narrator dialog. */
  onInteractNothing?: () => void;
  onExit?: (locationId: string) => void;
  dmName?: string;
  dmSnark?: string;
  /** Where the player last came from — spawns just inside the matching exit. */
  spawnFrom?: string | null;
  /** Freeze movement + keyboard/click input (e.g. while a text dialog is open). */
  inputLocked?: boolean;
};

/**
 * Data-driven walkable playfield. Movement, collision, camera and hotspot
 * interaction are all driven by the SceneLayout — no location-specific code
 * lives here. Logic lives in sceneEngine.ts, drawing in sceneRender.ts.
 */
export function ScenePlayfield({
  layout,
  myUserId,
  myUsername,
  actorId,effects,myLook,
  remoteSprites,
  discoveredClues,
  cellar,
  slainSpots,
  npcTalks,
  talkingNpcId,
  turnKey,
  combatOrigin,
  movement,
  approachTarget,
  onApproachArrive,
  onApproachCancel,
  hidden,
  onPerception,
  onCombatMovement,
  combatFight,
  onCombatPosition,
  onCombatSelect,
  confirmLeaveReach,
  onConfirmLeaveReach,
  surfaces,
  targeting,
  targetRadius,
  onPositionChange,
  onInteractSprite,
  onInteractNpc,
  onInteractClue,
  onInteractSign,
  onInteractMonster,
  onInteractNothing,
  onInteractDm,
  onExit,
  dmName,
  dmSnark,
  inputLocked = false,
  spawnFrom = null,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Live mutable state — the rAF loop reads these; React never re-renders per frame.
  const spawnRef = useRef<Vec>(findWalkablePoint(spawnPoint(layout), buildSolids(layout), layout));
  const posRef = useRef<Vec>(spawnRef.current);
  const keysRef = useRef<Set<string>>(new Set());
  const clickTargetRef = useRef<Vec | null>(null);
  const pendingHotspotRef = useRef<SceneHotspot | null>(null);
  const solidsRef = useRef<Solid[]>([]);
  const remoteRef = useRef<
    Map<string, { x: number; y: number; tx: number; ty: number; facing?: Facing; look?: Look; username: string }>
  >(new Map());
  const playing = useRef(new Map<string, { cue: CombatEffect; start: number }>());
  useEffect(() => {
    for (const cue of effects ?? []) {
      if (!playing.current.has(cue.id)) playing.current.set(cue.id, { cue, start: performance.now() - cue.age });
    }
  }, [effects]);
  const drawErrorLoggedRef = useRef(false);
  /** Distance walked this combat turn (server `used` + local walking). */
  const walkedRef = useRef(0);


  /** Displayed fight-monster positions, interpolated toward the server's */
  const combatDispRef = useRef(new Map<string, { x: number; y: number; facing?: Facing }>());
  const facingRef = useRef<Facing>(0);
  const lastSyncRef = useRef(0);
  const lastSentRef = useRef({ x: 0, y: 0, at: 0 });
  const lastExitRef = useRef<{ id: string; at: number } | null>(null);
  const graceUntilRef = useRef(0);
  const myMovingRef = useRef(false);

  // Latest props for the loop without re-subscribing rAF.
  const propsRef = useRef({
    layout,actorId,myLook,
    remoteSprites,
    discoveredClues: new Set(discoveredClues ?? []),
    cellar: new Set(cellar),
    slainSpots: new Set(slainSpots ?? []),
    npcTalks,
    movement: movement ?? null,
    approachTarget: approachTarget ?? null,
    onApproachArrive,
    onApproachCancel,
    hidden: hidden ?? false,
    onPerception,
    onCombatMovement,
    combatFight: combatFight ?? null,
    onCombatPosition,
    onCombatSelect,
    confirmLeaveReach,
    onConfirmLeaveReach,
    surfaces,
    targeting,
    targetRadius,
    onPositionChange,
    onInteractSprite,
    onInteractNpc,
    onInteractClue,
    onInteractSign,
    onInteractMonster,
    onInteractNothing,
    onInteractDm,
    onExit,
    dmName,
    dmSnark,
    inputLocked,
    spawnFrom,
  });
  propsRef.current = {
    layout,actorId,myLook,
    remoteSprites,
    discoveredClues: new Set(discoveredClues ?? []),
    cellar: new Set(cellar),
    slainSpots: new Set(slainSpots ?? []),
    npcTalks,
    movement: movement ?? null,
    approachTarget: approachTarget ?? null,
    onApproachArrive,
    onApproachCancel,
    hidden: hidden ?? false,
    onPerception,
    onCombatMovement,
    combatFight: combatFight ?? null,
    onCombatPosition,
    onCombatSelect,
    confirmLeaveReach,
    onConfirmLeaveReach,
    surfaces,
    targeting,
    targetRadius,
    onPositionChange,
    onInteractSprite,
    onInteractNpc,
    onInteractClue,
    onInteractSign,
    onInteractMonster,
    onInteractNothing,
    onInteractDm,
    onExit,
    dmName,
    dmSnark,
    inputLocked,
    spawnFrom,
  };

  // Make sure the pixel font is ready for canvas text.
  useEffect(() => {
    document.fonts?.load('8px "Press Start 2P"').catch(() => undefined);
  }, []);

  // Rebuild collision + reset position when the location changes.
  // After travelling, the player steps in through the door they came from.
  useEffect(() => {
    climbingRef.current = false;
    solidsRef.current = buildSolids(layout);
  }, [layout]);
  const climbingRef = useRef(false);
  const fired = useRef(new Map<string, number>());
  // While talking, the NPC holds still at the spot the conversation began.
  const frozenRef = useRef<{ id: string; x: number; y: number; t: number } | null>(null);
  useEffect(() => {
    if (!talkingNpcId) {
      frozenRef.current = null;
      return;
    }
    const h = layout.hotspots.find((hot) => hot.id === talkingNpcId);
    if (!h) {
      frozenRef.current = null;
      return;
    }
    const now = Date.now();
    const pos = layout.id === "market-square" ? festivalPosition(h, now) : h;
    frozenRef.current = { id: talkingNpcId, x: pos.x, y: pos.y, t: now };
  }, [talkingNpcId, layout]);

  // Auto-approach walk orders: head for the point until in swing range.
  const approachDoneRef = useRef(false);
  useEffect(() => {
    if (approachTarget) {
      // Stop just outside the target's body rather than walking through it.
      const pos = posRef.current;
      const d = Math.hypot(approachTarget.x - pos.x, approachTarget.y - pos.y) || 1;
      const stop = Math.max(0, d - (COMBAT_REACH_PX - 8));
      clickTargetRef.current = {
        x: pos.x + ((approachTarget.x - pos.x) / d) * stop,
        y: pos.y + ((approachTarget.y - pos.y) / d) * stop,
      };
      approachDoneRef.current = false;
    }
  }, [approachTarget]);

  // Who is currently inside a view cone (hidden perception bookkeeping).
  const coneSeenRef = useRef(new Set<string>());
  const coneCheckRef = useRef(0);
  useEffect(() => {
    fired.current.clear();
    for (const flag of propsRef.current.cellar) fired.current.set(flag, -Infinity);
    const solids = buildSolids(layout);
    spawnRef.current = findWalkablePoint(arrivalPoint(layout, spawnFrom) ?? spawnPoint(layout), solids, layout);
    solidsRef.current = solids;
    posRef.current = spawnRef.current;
    propsRef.current.onCombatPosition?.({...posRef.current});
    clickTargetRef.current = null;
    pendingHotspotRef.current = null;
    lastExitRef.current = null;
    graceUntilRef.current = Date.now() + 700;
    lastSentRef.current = { x: 0, y: 0, at: 0 };
  }, [layout.id, spawnFrom]);

  // Sync remote sprite targets.
  useEffect(() => {
    const map = remoteRef.current;
    const seen = new Set<string>();
    for (const s of remoteSprites) {
      seen.add(s.userId);
      const existing = map.get(s.userId);
      if (existing) {
        // Use actual travel, not leftover horizontal interpolation from the last step.
        existing.facing = heading(s.x - existing.tx, s.y - existing.ty, existing.facing);
        existing.tx = s.x;
        existing.ty = s.y;
        existing.username = s.username;
        existing.look=s.look;
      } else {
        map.set(s.userId, { x: s.x, y: s.y, tx: s.x, ty: s.y, look:s.look, username: s.username });
      }
    }
    for (const id of map.keys()) {
      if (!seen.has(id)) map.delete(id);
    }
  }, [remoteSprites]);

  // Re-sync the walked distance when the server reports a new budget (after
  // an action, a dash, or the next turn) so local walking and server state agree.
  useEffect(() => {
    walkedRef.current = movement?.used ?? 0;
    if (movement) propsRef.current.onCombatMovement?.(walkedRef.current);
  }, [movement?.used, movement?.max, turnKey]);

  useEffect(() => {
    if (combatOrigin && turnKey) {
      posRef.current = {...combatOrigin};
      propsRef.current.onCombatPosition?.({...combatOrigin});
    }
    clickTargetRef.current = null;
  }, [turnKey]);

  const dmHotspot = useCallback((): SceneHotspot | null => {
    const dm = propsRef.current.layout.dm;
    if (!dm) return null;
    const d = Math.hypot(dm.x - posRef.current.x, dm.y - posRef.current.y);
    if (d > DM_RADIUS) return null;
    return { id: "dm", kind: "npc", refId: "dm", x: dm.x, y: dm.y, radius: DM_RADIUS, label: propsRef.current.dmName ?? "Narrator", prompt: `${propsRef.current.dmName ?? "The narrator"} awaits your answer` } as SceneHotspot;
  }, []);

  /** Hotspots that still matter — slain monsters are gone. */
  const liveHotspots = useCallback((): SceneHotspot[] => {
    const p = propsRef.current;
    if (p.layout.id === "market-square") {
      return p.layout.hotspots.map((h) => {
        const talk = h.refId ? p.npcTalks?.[h.refId] : undefined;
        const pos = festivalPosition(h);
        return talk && talk.userId !== p.actorId
          ? { ...pos, prompt: `${talk.username} is talking to ${h.label} — listen in` }
          : pos;
      });
    }
    return p.layout.hotspots.filter((h) => !h.id.startsWith("arrow-") && !(h.kind === "monster" && (h.id === p.combatFight?.hideHotspotId || p.slainSpots.has(`${p.layout.id}:${h.id}`))));
  }, []);

  const nearestThing = useCallback(() => {
    const near = nearestHotspot(posRef.current, liveHotspots());
    const dm = dmHotspot();
    if (!dm) return near;
    if (!near) return dm;
    const dd = Math.hypot(dm.x - posRef.current.x, dm.y - posRef.current.y);
    const nd = Math.hypot(near.x - posRef.current.x, near.y - posRef.current.y);
    return dd < nd ? dm : near;
  }, [dmHotspot, liveHotspots]);

  const interact = useCallback((h: SceneHotspot) => {
    const p = propsRef.current;
    if (h.kind === "npc" && h.refId === "dm") {
      p.onInteractDm?.();
      return;
    }
    if (h.kind === "monster" && (h.id === p.combatFight?.hideHotspotId || p.slainSpots.has(`${p.layout.id}:${h.id}`))) return; // already slain
    const alreadyFound = h.kind === "clue" && h.refId != null && p.discoveredClues.has(h.refId);
    if (h.kind === "npc") p.onInteractNpc?.(h);
    else if (h.kind === "clue") p.onInteractClue?.(h, alreadyFound);
    else if (h.kind === "monster") p.onInteractMonster?.(h);
    else p.onInteractSign?.(h);
  }, []);

  // Keyboard.
  useEffect(() => {
    const MOVE_KEYS = ["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d", "e", " "];
    const down = (e: KeyboardEvent) => {
      // While a dialog is open, the player's keys belong to the text input.
      if (propsRef.current.inputLocked || e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const key = e.key.toLowerCase();
      if (!MOVE_KEYS.includes(key)) return;
      e.preventDefault();
      keysRef.current.add(key);
      if (key === "e" || key === " ") {
        // Interact with whatever is in reach, right now.
        const near = nearestThing();
        if (near) interact(near);
        else propsRef.current.onInteractNothing?.();
      } else {
        clickTargetRef.current = null;
        pendingHotspotRef.current = null;
      }
    };
    const up = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Freeze movement the moment input is locked (drop held keys / walk orders).
  useEffect(() => {
    if (inputLocked) {
      keysRef.current.clear();
      clickTargetRef.current = null;
      pendingHotspotRef.current = null;
      myMovingRef.current = false;
    }
  }, [inputLocked]);

  // Main loop: physics + draw.
  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const p = propsRef.current;
      const solids = solidsRef.current;

      for (const flag of p.cellar) if (!fired.current.has(flag)) fired.current.set(flag, now);
      const follow = pendingHotspotRef.current;
      if (p.layout.id === "market-square" && follow?.kind === "npc") {
        const target = liveHotspots().find(h => h.id === follow.id);
        if (target) {
          pendingHotspotRef.current = target;
          clickTargetRef.current = approachPoint(posRef.current, target, solids, p.layout);
        }
      }
      // --- movement (frozen while a dialog is open) ---
      const keys = keysRef.current;
      let dx = 0;
      let dy = 0;
      if (p.inputLocked) {
        keys.clear();
        clickTargetRef.current = null;
        pendingHotspotRef.current = null;
        myMovingRef.current = false;
      }
      if (keys.has("arrowup") || keys.has("w")) dy -= 1;
      if (keys.has("arrowdown") || keys.has("s")) dy += 1;
      if (keys.has("arrowleft") || keys.has("a")) dx -= 1;
      if (keys.has("arrowright") || keys.has("d")) dx += 1;
      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        dx = (dx / len) * MOVE_SPEED * dt;
        dy = (dy / len) * MOVE_SPEED * dt;
      } else if (clickTargetRef.current) {
        const target = clickTargetRef.current;
        const dvx = target.x - posRef.current.x;
        const dvy = target.y - posRef.current.y;
        const dist = Math.hypot(dvx, dvy);
        if (dist < 4) {
          clickTargetRef.current = null;
        } else {
          dx = (dvx / dist) * MOVE_SPEED * dt;
          dy = (dvy / dist) * MOVE_SPEED * dt;
        }
      }
      // Combat movement budget — walking consumes the turn's allowance;
      // once spent, the player stands until they end their turn.
      const budget = p.movement;
      if (budget && (dx !== 0 || dy !== 0) && walkedRef.current >= budget.max) {
        dx = 0;
        dy = 0;
        clickTargetRef.current = null;
      }
      // Leaving melee reach provokes — confirm first. Only when actually in reach of something.
      if (budget && (dx !== 0 || dy !== 0) && !p.confirmLeaveReach && p.combatFight?.monsters?.length) {
        const pos = posRef.current;
        const inReach = p.combatFight.monsters.some((m) => Math.hypot(m.x - pos.x, m.y - pos.y) <= COMBAT_REACH_PX);
        if (inReach) {
          // Where would this step take us?
          const nx = pos.x + dx, ny = pos.y + dy;
          const stillIn = p.combatFight.monsters.some((m) => Math.hypot(m.x - nx, m.y - ny) <= COMBAT_REACH_PX);
          if (!stillIn) {
            dx = 0;
            dy = 0;
            clickTargetRef.current = null;
            p.onConfirmLeaveReach?.();
          }
        }
      }
      // Auto-approach: arrive within swing range, or hand control back when
      // the budget (or the player's own keys) says the walk is over.
      const ap = p.approachTarget;
      if (ap && !approachDoneRef.current) {
        const d = Math.hypot(ap.x - posRef.current.x, ap.y - posRef.current.y);
        const manual = keys.size > 0;
        if (d <= COMBAT_REACH_PX - 8) {
          approachDoneRef.current = true;
          clickTargetRef.current = null;
          p.onApproachArrive?.();
        } else if (manual || (budget && walkedRef.current >= budget.max)) {
          approachDoneRef.current = true;
          clickTargetRef.current = null;
          p.onApproachCancel?.();
        }
      }
      if (budget && Math.hypot(dx, dy) > 0) {
        const scale = Math.min(1, Math.max(0, budget.max - walkedRef.current) / Math.hypot(dx, dy));
        dx *= scale;
        dy *= scale;
      }
      myMovingRef.current = dx !== 0 || dy !== 0;
      // Climbing: pressing toward a climbable mounts it. While standing on
      // one its footprint is walkable so you can cross and drop off the far side.
      const climbs = climbables(p.layout);
      const onTop = onClimbable(posRef.current.x, posRef.current.y, p.layout);
      if (climbs.length) {
        solidsRef.current = buildSolids(p.layout, { climbing: onTop });
        if (!onTop && (dx !== 0 || dy !== 0)) {
          const mount = tryClimb(posRef.current, dx, dy, p.layout);
          if (mount) {
            posRef.current = mount;
            facingRef.current = heading(dx, dy, facingRef.current);
            climbingRef.current = true;
          }
        } else if (onTop && !climbables(p.layout).some((c) =>
          posRef.current.x >= c.x && posRef.current.x <= c.x + c.w && posRef.current.y >= c.y && posRef.current.y <= c.y + c.h)) {
          climbingRef.current = false;
        }
      }
      if (dx !== 0 || dy !== 0) {
        const prev = posRef.current;
        posRef.current = moveWithCollision(prev, dx, dy, solidsRef.current, p.layout);
        facingRef.current = heading(posRef.current.x - prev.x, posRef.current.y - prev.y, facingRef.current);
        if (!budget) p.onCombatPosition?.({ ...posRef.current });
        if (budget) {
          const walked = Math.hypot(posRef.current.x - prev.x, posRef.current.y - prev.y);
          walkedRef.current = Math.min(budget.max, walkedRef.current + walked);
          // Capture the route for opportunity attacks, including out-and-back moves.
          if (walked > 0) {
            p.onCombatMovement?.(walkedRef.current);
            p.onCombatPosition?.({ ...posRef.current }, walkedRef.current);
          }
        }
      }

      // --- hotspot arrival ---
      const pending = pendingHotspotRef.current;
      if (pending) {
        const d = Math.hypot(pending.x - posRef.current.x, pending.y - posRef.current.y);
        if (d <= hotspotRadius(pending)) {
          pendingHotspotRef.current = null;
          clickTargetRef.current = null;
          interact(pending);
        }
      }

      // --- exits ---
      const exit = exitAt(posRef.current, p.layout.exits);
      if (exit && p.onExit && Date.now() > graceUntilRef.current) {
        const lastExit = lastExitRef.current;
        if (!lastExit || lastExit.id !== exit.id || Date.now() - lastExit.at > 1500) {
          lastExitRef.current = { id: exit.id, at: Date.now() };
          clickTargetRef.current = null;
          pendingHotspotRef.current = null;
          p.onExit(exit.to);
        }
      }

      // --- remote sprite interpolation ---
      for (const s of remoteRef.current.values()) {
        // Follow at walking speed instead of sprinting to each network sample and stopping.
        const gap = Math.hypot(s.tx-s.x,s.ty-s.y);
        const lerp = gap ? Math.min(1, dt * Math.max(MOVE_SPEED, gap * 5) / gap) : 1;
        s.x += (s.tx - s.x) * lerp;
        s.y += (s.ty - s.y) * lerp;
      }

      // --- throttled position sync (on change, with a slow idle heartbeat) ---
      if (p.onPositionChange && now - lastSyncRef.current > 80) {
        const moved =
          Math.abs(posRef.current.x - lastSentRef.current.x) > 0.5 ||
          Math.abs(posRef.current.y - lastSentRef.current.y) > 0.5;
        if (moved || now - lastSentRef.current.at > 2000) {
          lastSyncRef.current = now;
          lastSentRef.current = { x: posRef.current.x, y: posRef.current.y, at: now };
          p.onPositionChange(posRef.current.x, posRef.current.y, p.layout.id);
        }
      }

      // --- draw ---
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (canvas && ctx) {
        const vp = viewportSize(p.layout);
        if (canvas.width !== vp.width || canvas.height !== vp.height) {
          canvas.width = vp.width;
          canvas.height = vp.height;
        }
        const cam = cameraFor(posRef.current, p.layout);
        // Start every frame from a known-clean context so a failed frame (or a
        // hot-reload mid-frame) can never leak a transform/alpha into the next.
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(0, 0, vp.width, vp.height);
        ctx.save();
        ctx.translate(-cam.x, -cam.y);

        const sprites: RenderSprite[] = [
          {
            userId: myUserId,
            look:p.myLook,
            x: posRef.current.x,
            y: posRef.current.y,
            username: myUsername,
            isMine: true,
            moving: myMovingRef.current,
            facing: facingRef.current,
          },
          ...[...remoteRef.current.entries()].map(([userId,s]) => ({
            userId,look:s.look,
            x: s.x,
            y: s.y,
            username: s.username,
            isMine: false,
            moving: Math.hypot(s.tx - s.x, s.ty - s.y) > 1,
            facing: s.facing,
          })),
        ];

        // Fight monsters glide toward their server positions instead of
        // teleporting between slots (new monsters spawn in place)
        const fightMonsters = (p.combatFight?.monsters ?? []).map((m) => {
          const disp = combatDispRef.current.get(m.id);
          if (!disp) {
            combatDispRef.current.set(m.id, { x: m.x, y: m.y });
            return m;
          }
          const remaining = Math.hypot(m.x - disp.x, m.y - disp.y);
          const lerp = remaining ? Math.min(1, (dt * 240) / remaining) : 1;
          disp.facing = heading(m.x - disp.x, m.y - disp.y, disp.facing);
          disp.x += (m.x - disp.x) * lerp;
          disp.y += (m.y - disp.y) * lerp;
          return { ...m, x: disp.x, y: disp.y, moving: remaining > 1, facing: disp.facing };
        });
        for (const id of [...combatDispRef.current.keys()]) {
          if (!fightMonsters.some((m) => m.id === id)) combatDispRef.current.delete(id);
        }


        const live: CombatEffect[] = [];
        for (const [key, { cue, start }] of playing.current) {
          const age = now - start;
          if (age >= 650) playing.current.delete(key);
          else live.push({ ...cue, age: Math.max(0, age) });
        }
        // --- hidden perception: entering an NPC's view cone rolls the server ---
        if (p.hidden && !p.combatFight) {
          if (now - coneCheckRef.current >= 250) {
            coneCheckRef.current = now;
            const inCone = new Set<string>();
            for (const h of p.layout.hotspots) {
              if (h.kind !== "npc" || h.refId === "dm") continue;
              const at = p.layout.id === "market-square" ? festivalPosition(h) : h;
              const facing = h.facing ?? (at as { facing?: Facing }).facing ?? 0;
              const angle = facing === 1 ? 0 : facing === -1 ? Math.PI : facing === 2 ? -Math.PI / 2 : Math.PI / 2;
              const ddx = posRef.current.x - at.x;
              const ddy = posRef.current.y - at.y;
              if (Math.hypot(ddx, ddy) > NPC_VISION.range) continue;
              let diff = Math.atan2(ddy, ddx) - angle;
              while (diff > Math.PI) diff -= 2 * Math.PI;
              while (diff < -Math.PI) diff += 2 * Math.PI;
              if (Math.abs(diff) <= NPC_VISION.halfAngle) inCone.add(h.refId ?? h.id);
            }
            for (const id of inCone) if (!coneSeenRef.current.has(id)) p.onPerception?.(id);
            coneSeenRef.current = inCone;
          }
        } else if (coneSeenRef.current.size) {
          coneSeenRef.current = new Set();
        }
        try {
          drawScene(ctx, p.layout, {
            time: now,
            actorId: p.actorId,
            effects: live,
            view: { x: cam.x, y: cam.y, w: vp.width, h: vp.height },
            discoveredClues: p.discoveredClues,
            cellar: p.cellar, fired: fired.current,
            talkingNpc: frozenRef.current
              ? { ...frozenRef.current, facing: (Math.sign(posRef.current.x - frozenRef.current.x) || 0) as Facing }
              : null,
            slainSpots: p.slainSpots,
            combatFight: p.combatFight ? { monsters: fightMonsters, hideHotspotId: p.combatFight.hideHotspotId } : null,
            surfaces: p.surfaces,
            targeting: p.targeting,
            targetRadius: p.targetRadius,
            hidden: p.hidden,
            nearHotspot: p.inputLocked ? null : nearestThing(),
            sprites,
            dm:
              p.layout.dm && p.dmName
                ? {
                    x: p.layout.dm.x,
                    y: p.layout.dm.y,
                    name: p.dmName,
                    snark: p.dmSnark,
                    near: !p.inputLocked && dmHotspot() != null,
                  }
                : null,
          });
        } catch (err) {
          if (!drawErrorLoggedRef.current) {
            drawErrorLoggedRef.current = true;
            console.error("Playfield draw failed", err);
          }
        } finally {
          ctx.restore();
        }
        // Ambient dimming for darker rooms (screen space, over everything).
        const dim = p.layout.light ?? 1;
        if (dim < 1) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 1;
          ctx.fillStyle = `rgba(6,6,20,${((1 - dim) * 0.85).toFixed(3)})`;
          ctx.fillRect(0, 0, vp.width, vp.height);
        }
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [interact, myUserId, myUsername]);

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const p = propsRef.current;
      if (p.inputLocked) return; // dialog open: no walk orders
      const vp = viewportSize(p.layout);
      const cam = cameraFor(posRef.current, p.layout);
      const scaleX = vp.width / rect.width;
      const scaleY = vp.height / rect.height;
      const x = (e.clientX - rect.left) * scaleX + cam.x;
      const y = (e.clientY - rect.top) * scaleY + cam.y;

      // 1. Another player?
      const sprite = hitSprite(
        [...remoteRef.current.values()].map((s) => ({
          userId: s.username,
          x: s.x,
          y: s.y,
          username: s.username,
          isMine: false,
          moving: false,
        })),
        x,
        y,
      );
      if (sprite) {
        p.onInteractSprite?.({ userId: sprite.userId, x: sprite.x, y: sprite.y, username: sprite.username });
        return;
      }

      // 2. A fight monster? Select it as the attack target (no walk order).
      if (p.combatFight) {
        for (const m of p.combatFight.monsters) {
          const disp = combatDispRef.current.get(m.id) ?? m;
          if (Math.hypot(disp.x - x, disp.y - y) <= 26) {
            p.onCombatSelect?.(m.id);
            return;
          }
        }
      }

      // 3. The narrator? Walk over and talk.
      const dm = dmHotspot();
      if (dm && Math.hypot(dm.x - x, dm.y - y) <= DM_RADIUS) {
        pendingHotspotRef.current = dm;
        clickTargetRef.current = approachPoint(posRef.current, dm, solidsRef.current, propsRef.current.layout);
        return;
      }
      // 4. Hotspot? Walk over and interact on arrival.
      for (const h of liveHotspots()) {
        if (Math.hypot(h.x - x, h.y - y) <= hotspotRadius(h)) {
          pendingHotspotRef.current = h;
          clickTargetRef.current = approachPoint(posRef.current, h, solidsRef.current, p.layout);
          return;
        }
      }

      // 5. Exit? Walk to it.
      for (const ex of p.layout.exits) {
        if (inRect(x, y, ex)) {
          pendingHotspotRef.current = null;
          clickTargetRef.current = { x: ex.x + ex.w / 2, y: ex.y + ex.h / 2 };
          return;
        }
      }

      // 6. Otherwise, walk there.
      pendingHotspotRef.current = null;
      clickTargetRef.current = { x, y };
    },
    [liveHotspots],
  );

  const vp = viewportSize(layout);

  return (
    <div className="playfield">
      <canvas
        ref={canvasRef}
        width={vp.width}
        height={vp.height}
        className="sprite-canvas playfield-canvas"
        onClick={handleClick}
        tabIndex={0}
        aria-label={layout.name}
      />
      <div className="playfield-chip">{layout.name}</div>
    </div>
  );
}

import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  type Adventure,
  type Character,
  type CharacterCreateInput,
  type Difficulty,
  type SessionPayload,
  type UiMessage,
  type NpcTalk,
  type PartyDot,
  type User,
  type SessionSummary,
  getDifficulties,
  getAdventures,
  getHealth,
  login,
  logout,
  me,
  register,
  setToken,
  toggleReady,
  createCharacter,
  listCharacters,
  startSession,
  loadSession,
  loadCurrentSession,
  listSessions,
  rollDice,
  explore,
  endNpcTalk,
  setHidden,
  npcPerception,
  setScene as setSceneApi,
  restCharacter,
  equipItem,
  exportCase,
  performAction,
  startCombat,
  combatTurn,
  endCombat,

  deleteSession,
  heartbeat,
  beginLobby,
  joinLobby,
  joinLobbyByCode,
  inviteToLobby,
  endLobby,
} from "./clientApi";
import { LoginPanel } from "./components/LoginPanel";
import { CharacterCreate } from "./components/CharacterCreate";
import { Lobby } from "./components/Lobby";
import { Header, type TabId } from "./components/Header";
import { PreferencesPanel } from "./components/PreferencesPanel";
import { CharactersPanel } from "./components/CharactersPanel";
import { AdventuresPanel } from "./components/AdventuresPanel";
import { MapScreen } from "./components/MapScreen";
import { toggleAmbient, isAmbientRunning } from "./ambient";
import { LobbyList } from "./components/LobbyList";
import { SpriteScene, type Narration, type SceneActionHandlers } from "./components/SpriteScene";
// The world builder (and Phaser, its map canvas) is code-split: players never
// download editor code unless an admin opens the builder. The same component
// powers the dedicated /editor.html page.
const MapBuilder = lazy(() =>
  import("./components/MapBuilder").then((m) => ({ default: m.MapBuilder })),
);
import { ensureSpriteCatalogLoaded } from "./spriteStore";
import {
  postSpritePosition,
  leavePlayfield,
  getSprites,
  getPresence,
  discoverClue,
  type SpriteEntry,
} from "./clientApi";

type Screen = "lobby" | "game";

/** The narrator's newest write-up in a saved session (what an action just produced). */
function narrationOf(payload: SessionPayload): Narration | undefined {
  const last = [...(payload.messages ?? [])].reverse().find((m) => m.role === "assistant" && m.content);
  return last ? { text: last.content, chip: last.chip } : undefined;
}

export function App() {
  const [health, setHealth] = useState<{ model: string; hasApiKey: boolean } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [adventures, setAdventures] = useState<Adventure[]>([]);
  const [selectedAdventure, setSelectedAdventure] = useState<Adventure | null>(null);
  const [difficulties, setDifficulties] = useState<Difficulty[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [character, setCharacter] = useState<Character | null>(null);
  const [createdCharacter, setCreatedCharacter] = useState<Character | null>(null);
  const [roster, setRoster] = useState<Character[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [liveText,setLiveText] = useState("");
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [combat, setCombat] = useState<SessionPayload["combat"]>(null);
  const [scene, setScene] = useState<string | null>(null);
  const [diceHistory, setDiceHistory] = useState<SessionPayload["diceHistory"]>([]);
  const [dmName, setDmName] = useState("Duke");
  const [selectedDifficulty, setSelectedDifficulty] = useState("neutral");
  const [screen, setScreen] = useState<Screen>("lobby");
  const [activeTab, setActiveTab] = useState<TabId | null>(null);
  const [showMapBuilder, setShowMapBuilder] = useState<false | "map" | "sprites">(false);
  /**
   * Game mode: the page behaves like a dedicated game window — no page
   * scroll/zoom, optional fullscreen, and on boot (desktop app or ?game=1)
   * resume straight into the current session instead of showing the lobby.
   */
  const [gameMode, setGameMode] = useState<boolean>(() => {
    try {
      if (new URLSearchParams(window.location.search).has("game")) return true;
      return localStorage.getItem("aidnd_game_mode") === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    ensureSpriteCatalogLoaded();
  }, []);
  const goLobby = () => setActiveTab(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState<"signin" | "signup" | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<string | undefined>(undefined);
  const [sessionOwnerId, setSessionOwnerId] = useState<string | null>(null);
  const [sessionPlayers, setSessionPlayers] = useState<string[]>([]);
  const [sessionReady, setSessionReady] = useState<string[]>([]);
  const [sessionSolo, setSessionSolo] = useState(false);
  const [previousScene, setPreviousScene] = useState<string | null>(null);
  /** Opening narration to show once in the scene (new game / adventure begins). */
  const [intro, setIntro] = useState<Narration | null>(null);
  const [otherSprites, setOtherSprites] = useState<SpriteEntry[]>([]);
  const [knownClues, setKnownClues] = useState<string[]>([]);
  /** Monster spots defeated this session ("sceneId:hotspotId") */
  const [cellar,setCellar]=useState<string[]>([]);
  const [npcTalks,setNpcTalks]=useState<Record<string, NpcTalk>>({});
  const [party,setParty]=useState<PartyDot[]>([]);
  const [visited,setVisited]=useState<string[]>([]);
  const [hidden,setHiddenState]=useState(false);
  const [slainSpots, setSlainSpots] = useState<string[]>([]);
  const [quests, setQuests] = useState<import("./clientApi").Quest[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<{ userId: string; username: string }[]>([]);
  const [ambientOn, setAmbientOn] = useState(isAmbientRunning());

  async function refreshSessions() {
    try {
      const data = await listSessions();
      setSessions(data.sessions);
      setCurrentId(data.currentId);
      if (data.user) setUser(data.user);
    } catch {
      // ignore — lobby still works without saves
    }
  }

  const syncVersion = useRef(0);
  // Live presence in the scene (other adventurers walking around). While the
  // session is still a lobby we also watch for the host starting the adventure.
  useEffect(() => {
    if (screen !== "game" || !sessionId) return;
    let cancelled = false;
    let prevStatus: string | undefined = sessionStatus;

    let revision = "";
    setLiveText("");
    setOtherSprites([]);
    let lastSnapshot = Date.now();
    let pending = false;
    const leave = () => leavePlayfield(sessionId);
    window.addEventListener("pagehide",leave);
    const poll = async () => {
      if (pending) return;
      pending = true;
      try {
        const version = ++syncVersion.current;
        const snapshot = await getSprites(sessionId,revision);
        const { sprites, combat, character, slainSpots, scene } = snapshot;
        if (cancelled || version !== syncVersion.current) return;
        lastSnapshot = Date.now();
        revision = snapshot.revision;
        if(snapshot.messages) setMessages(snapshot.messages);
        setLiveText(snapshot.liveText);
        setScene(scene);
        setCombat(combat);
        if (character) setCharacter(character);
        setCellar(snapshot.cellar ?? []);
        setNpcTalks(snapshot.npcTalks ?? {});
        setParty(snapshot.party ?? []);
        setVisited(snapshot.visited ?? []);
        setHiddenState(snapshot.hidden ?? false);
        setSlainSpots(slainSpots);
        if (snapshot.quests) setQuests(snapshot.quests);
        setOtherSprites(sprites);
      } catch {
        if (!cancelled && Date.now()-lastSnapshot>5000) setOtherSprites([]);
      } finally {
        pending = false;
      }
    };
    const pollLobby = async () => {
      try {
        const { online } = await getPresence();
        if (cancelled) return;
        setOnlineUsers(online.map((o) => ({ userId: o.userId, username: o.username })));
        if (prevStatus === "lobby") {
          const session = await loadSession(sessionId).catch(() => null);
          if (!cancelled && session?.status === "playing") {
            // The adventure just began: stay on the map, show the opening in the dialog box.
            applySession(session);
            const opening = narrationOf(session);
            if (opening) setIntro(opening);
          }
          if (session?.status) prevStatus = session.status;
        }
      } catch {
        // presence is best-effort
      }
    };
    poll();
    pollLobby();
    const lobbyTimer = setInterval(pollLobby, 1500);
    const t = setInterval(poll, 120);
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide",leave);
      leave();
      clearInterval(lobbyTimer);
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, sessionId]);

  useEffect(() => {
    if (!user) return;
    const tick = () => heartbeat(sessionId).catch(() => undefined);
    tick();
    const t = setInterval(tick, 15_000);
    return () => clearInterval(t);
  }, [user, sessionId]);

  useEffect(() => {
    getHealth()
      .then((h) => setHealth({ model: h.model, hasApiKey: h.hasApiKey }))
      .catch(() => setHealth(null));
    getAdventures()
      .then((d) => {
        setAdventures(d.adventures);
        // Default to murder
        const first = d.adventures[0];
        setSelectedAdventure(first ?? null);
        if (first) {
          getDifficulties(first.id)
            .then((dd) => setDifficulties(dd.difficulties))
            .catch(() => setDifficulties([]));
        }
      })
      .catch(() => setAdventures([]));
    me()
      .then(({ user }) => {
        setUser(user);
        // Reload the roster on a fresh page load — login/register already do this.
        if (user) refreshRoster();
      })
      .catch(() => setUser(null));
    refreshSessions();
  }, []);

  // Game mode locks the page like a game window: no scroll, no text selection.
  useEffect(() => {
    document.body.classList.toggle("game-mode", gameMode);
    return () => document.body.classList.remove("game-mode");
  }, [gameMode]);

  // Boot into the game: with game mode on (desktop app / ?game=1), resume the
  // current session once the user is known. One shot per page load.
  const screenRef = useRef(screen);
  useEffect(() => {
    screenRef.current = screen;
  }, [screen]);
  const gameAutoResumed = useRef(false);
  useEffect(() => {
    if (!gameMode || !user || gameAutoResumed.current) return;
    gameAutoResumed.current = true;
    let cancelled = false;
    (async () => {
      try {
        const payload = await loadCurrentSession();
        if (!cancelled && screenRef.current === "lobby") applySession(payload);
      } catch {
        // No current session (or not yours) — stay in the lobby.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameMode, user]);

  function setGameModeEnabled(on: boolean) {
    setGameMode(on);
    try {
      if (on) localStorage.setItem("aidnd_game_mode", "1");
      else {
        localStorage.removeItem("aidnd_game_mode");
        // Drop a ?game=1 param too, or a refresh would re-enable the mode.
        const url = new URL(window.location.href);
        if (url.searchParams.has("game")) {
          url.searchParams.delete("game");
          window.history.replaceState(null, "", url.toString());
        }
      }
    } catch {
      // storage/URL guards are best-effort
    }
    if (!on && document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    }
  }

  function toggleGameFullscreen() {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen().catch(() => undefined);
    }
  }

  async function onSelectAdventure(adventure: Adventure) {
    setSelectedAdventure(adventure);
    setError(null);
    try {
      const d = await getDifficulties(adventure.id);
      setDifficulties(d.difficulties);
    } catch {
      setDifficulties([]);
    }
  }

  async function refreshRoster() {
    try {
      const { characters } = await listCharacters();
      setRoster(characters);
      if (characters.length > 0) {
        // Keep the picker on the latest roster character if nothing selected yet
        if (!createdCharacter) setCreatedCharacter(characters[characters.length - 1]!);
      }
    } catch {
      // not signed in — ignore
    }
  }

  function applySession(payload: SessionPayload) {
    syncVersion.current++;
    setSessionId(payload.id);
    const adventure = payload.adventure ? adventures.find((a) => a.id === payload.adventure) : undefined;
    if (adventure) setSelectedAdventure(adventure);
    // Pick the current user's own sheet, not the owner's
    const me = user?.id ? payload.characters?.[user.id] : undefined;
    setCharacter(me ?? payload.character);
    setMessages(payload.messages);
    setCombat(payload.combat ?? null);
    setScene(payload.playerScenes?.[user?.id ?? ""] ?? payload.scene ?? null);
    setKnownClues(payload.knownClues ?? []);
    setCellar(payload.flags?.filter(f=>f.startsWith("cellar:")) ?? []);
    setNpcTalks(payload.npcTalks ?? {});
    setHiddenState(payload.hidden ?? false);
    setSlainSpots(payload.slainSpots ?? []);
    setQuests(payload.quests ?? []);
    setDiceHistory(payload.diceHistory ?? []);
    setDmName(payload.dmName ?? "Duke");
    setSelectedDifficulty(payload.difficulty ?? "neutral");
    setSessionStatus(payload.status);
    setSessionOwnerId(payload.ownerId ?? null);
    setSessionPlayers(payload.players ?? []);
    setSessionReady(payload.ready ?? []);
    setSessionSolo(payload.solo === true);
    setScreen("game");
  }

  async function doLogin(u: string, p: string) {
    const { token, user } = await login(u, p);
    setToken(token);
    setUser(user);
    setShowAuth(null);
    await refreshSessions();
    await refreshRoster();
  }

  async function doRegister(u: string, p: string) {
    const { token, user } = await register(u, p);
    setToken(token);
    setUser(user);
    setShowAuth(null);
    await refreshSessions();
    await refreshRoster();
  }

  async function doLogout() {
    try {
      await logout();
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    setCreatedCharacter(null);
    setRoster([]);
    setSessionId(null);
    setActiveTab(null);
    setScreen("lobby");
    await refreshSessions();
  }

  async function onCreateCharacter(input: CharacterCreateInput) {
    const { character } = await createCharacter(input);
    setCreatedCharacter(character);
    setRoster((prev) => [...prev.filter((c) => c.id !== character.id), character]);
    return character;
  }

  async function onStart(diff: string, saveName: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await startSession({
        difficulty: diff,
        adventure: selectedAdventure?.id,
        name: saveName || undefined,
        status: "lobby",
        solo: true,
        characterId: createdCharacter?.id,
        character: createdCharacter
          ? { name: createdCharacter.name, appearance:createdCharacter.appearance, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      });
      applySession(payload);
      await refreshSessions();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onResume(id: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await loadSession(id);
      applySession(payload);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onCreateLobby(diff: string, saveName: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await startSession({
        difficulty: diff,
        adventure: selectedAdventure?.id,
        name: saveName || undefined,
        status: "lobby",
        characterId: createdCharacter?.id,
        character: createdCharacter
          ? { name: createdCharacter.name, appearance:createdCharacter.appearance, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      });
      applySession(payload);
      await refreshSessions();
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onBeginLobby(id: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await beginLobby(id);
      applySession(payload);
      setIntro(narrationOf(payload) ?? null);
      await refreshSessions();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onJoinLobby(id: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await joinLobby(
        id,
        createdCharacter?.id,
        createdCharacter
          ? { name: createdCharacter.name, appearance:createdCharacter.appearance, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      );
      applySession(payload);
      await refreshSessions();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onJoinByCode(code: string) {
    setError(null);
    setBusy(true);
    try {
      const payload = await joinLobbyByCode(
        code,
        createdCharacter?.id,
        createdCharacter
          ? { name: createdCharacter.name, appearance:createdCharacter.appearance, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      );
      applySession(payload);
      await refreshSessions();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      setBusy(false);
    }
  }

  async function onInvite(id: string, username: string) {
    setError(null);
    setBusy(true);
    try {
      await inviteToLobby(id, username);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onEndLobby(id: string) {
    setError(null);
    setBusy(true);
    try {
      await endLobby(id);
      await refreshSessions();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!confirm("Delete this save?")) return;
    try {
      await deleteSession(id);
      await refreshSessions();
      if (sessionId === id) {
        setSessionId(null);
        setScreen("lobby");
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /**
   * Run a game action against the session. Resolves to the narrator's write-up
   * (shown in the scene's dialog box); rejects with a readable error.
   */
  async function runSessionCall(call: (id: string) => Promise<SessionPayload>): Promise<Narration | undefined> {
    if (!sessionId) return undefined;
    setError(null);
    setBusy(true);
    try {
      const payload = await call(sessionId);
      applySession(payload);
      return narrationOf(payload);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      setBusy(false);
    }
  }

  async function onReadyToggle(id: string): Promise<SessionPayload> {
    const payload = await toggleReady(id);
    applySession(payload);
    if (payload.status === "playing") {
      setIntro(narrationOf(payload) ?? null);
    }
    return payload;
  }

  const sceneActions: SceneActionHandlers = {
    explore: (spot,pos)=>runSessionCall(id=>explore(id,spot,pos)),
    endNpcTalk: async (npcId) => {
      if (!sessionId) return;
      const res = await endNpcTalk(sessionId, npcId);
      setNpcTalks(res.npcTalks ?? {});
    },
    attack: () => runSessionCall((id) => performAction(id, "attack", {})),
    check: (skill) => runSessionCall((id) => performAction(id, "check", { skill, dc: 15 })),
    heal: () => runSessionCall((id) => performAction(id, "heal", { amount: 5 })),
    damage: () => runSessionCall((id) => performAction(id, "damage", { amount: 5 })),
    rest: () => runSessionCall((id) => restCharacter(id)),
    combatStart: () => runSessionCall((id) => startCombat(id, { monster: "goblin" })),
    combatStartMonster: (hotspotId, playerPos) => runSessionCall((id) => startCombat(id, { hotspotId, playerPos })),
    combatTurn: (action, movementUsed, playerPos, targetId, path, spell, slot, item) =>
      runSessionCall((id) => combatTurn(id, action, movementUsed, playerPos, targetId, path, spell, slot, item)),
    equip: (slot, item) => runSessionCall((id) => equipItem(id, slot, item)),
    restKind: (kind) => runSessionCall((id) => restCharacter(id, kind)),
    combatEnd: () => runSessionCall((id) => endCombat(id)),
  };

  function onDiscover(payload: unknown) {
    // CasePanel applied discoverClue; apply the returned session directly
    const p = payload as SessionPayload | null;
    if (p && p.id) applySession(p);
  }

  async function onRoll(sides: number, numDice: number, modifier: number) {
    if (!sessionId) return;
    setError(null);
    try {
      const payload = await rollDice(sessionId, sides, numDice, modifier);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onSceneChange(sceneId: string) {
    if (!sessionId) return;
    setError(null);
    try {
      const payload = await setSceneApi(sessionId, sceneId);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function onExport() {
    if (!sessionId) return;
    setError(null);
    try {
      const blob = await exportCase(sessionId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${sessionId.slice(0, 8)}-export.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function onExitToLobby() {
    setScreen("lobby");
    setSessionId(null);
    setCombat(null);
    refreshSessions();
  }

  const themeClass = selectedAdventure?.theme.className ?? "theme-murder";

  const dmSnark =
    selectedAdventure?.difficulties.find((d) => d.id === selectedDifficulty)?.snark ?? "Ready to start?";

  // In a session the whole screen is the play screen: no site header, no chat page.
  if (screen === "game" && sessionId && character) {
    return (
      <div className={`app-shell px-shell ${themeClass}`}>
        <SpriteScene
          myUserId={user?.id ?? ""}
          myUsername={user?.username ?? "You"}
          npcTalks={npcTalks}
          party={party}
          visited={visited}
          quests={quests}
          hidden={hidden}
          onToggleHide={async () => {
            if (!sessionId) return;
            try { applySession(await setHidden(sessionId, !hidden)); } catch { /* polling retries */ }
          }}
          onPerception={(npcId) => { void npcPerception(sessionId, npcId).catch(() => undefined); }}
          isAdmin={Boolean(user?.admin)}
          character={character}
          combat={combat?.source && combat.source.scene !== scene ? null : combat ?? null}
          messages={messages}
          liveText={liveText}
          diceHistory={diceHistory ?? []}
          sessionId={sessionId}
          locationId={scene ?? "twisted-tea-kettle"}
          otherSprites={otherSprites
            .filter((sp) => sp.userId !== (user?.id ?? ""))
            .filter((sp) => sp.scene === (scene ?? "twisted-tea-kettle"))
            .map((sp) => ({
              userId: sp.userId,
              look: sp.look,
              x: sp.x,
              y: sp.y,
              username: onlineUsers.find((u) => u.userId === sp.userId)?.username ?? "Player",
            }))}
          discoveredClues={knownClues}
          cellar={cellar}
          slainSpots={slainSpots}
          onPositionChange={(x, y, location) => {
            postSpritePosition(sessionId, x, y, location);
          }}
          onInteract={(sprite) => {
            setMessages((prev) => [...prev, { role: "assistant", content: `${sprite.username} waves at you.` }]);
          }}
          onNpc={(hotspot, npc) => {
            const line = npc
              ? `${npc.name}: "${npc.description}"`
              : `${hotspot.label} — ${hotspot.prompt ?? "nothing new here."}`;
            setMessages((prev) => [...prev, { role: "assistant", content: line }]);
          }}
          onClue={async (hotspot, alreadyFound) => {
            if (!hotspot.refId) return;
            if (alreadyFound) {
              const text = `You already noted "${hotspot.label}" in your case file.`;
              setMessages((prev) => [...prev, { role: "assistant", content: text }]);
              return { text };
            }
            return await runSessionCall((id) => discoverClue(id, hotspot.refId!));
          }}
          onExit={(to) => {
            setPreviousScene(scene ?? null);
            onSceneChange(to);
          }}
          onExitToLobby={onExitToLobby}
          dmName={dmName}
          dmSnark={dmSnark}
          busy={busy}
          error={error}
          ambientOn={ambientOn}
          onToggleAmbient={() => setAmbientOn(toggleAmbient())}
          actions={sceneActions}
          onRoll={onRoll}
          onDiscover={onDiscover}
          onExport={onExport}
          onSession={applySession}
          spawnFrom={previousScene}
          sessionStatus={sessionStatus}
          players={sessionPlayers}
          ready={sessionReady}
          solo={sessionSolo}
          onReadyToggle={onReadyToggle}
          onBeginAdventure={
            sessionStatus === "lobby" && sessionOwnerId && sessionOwnerId === user?.id
              ? () => void onBeginLobby(sessionId)
              : undefined
          }
          intro={intro}
          onIntroShown={() => setIntro(null)}
        />
        {gameMode && (
          <div className="game-mode-controls">
            <button
              type="button"
              className="game-mode-btn"
              onClick={toggleGameFullscreen}
              title="Toggle fullscreen (F11 also works)"
            >
              ⛶
            </button>
            <button
              type="button"
              className="game-mode-btn"
              onClick={() => setGameModeEnabled(false)}
              title="Leave game mode (next launch opens the lobby)"
            >
              ✕
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={`app-shell ${themeClass}`}>
      <Header
        user={user}
        title={selectedAdventure?.title}
        activeTab={activeTab}
        onTabChange={(tab) => setActiveTab(tab)}
        onSignIn={() => setShowAuth("signin")}
        onSignUp={() => setShowAuth("signup")}
        onSignOut={doLogout}
        signInForm={<LoginPanel mode="login" onLogin={doLogin} onRegister={doRegister} />}
        signUpForm={<LoginPanel mode="register" onLogin={doLogin} onRegister={doRegister} />}
        showAuth={showAuth}
      >
        {health && (
          <span className={`pill ${health.hasApiKey ? "ok" : "warn"}`}>
            {health.hasApiKey ? "oMLX key set" : "missing OMLX_API_KEY"} · {health.model}
          </span>
        )}
        {user?.admin && (
          <>
            <button
              type="button"
              className="ghost small-btn map-builder-btn"
              onClick={() => setShowMapBuilder((v) => (v === "map" ? false : "map"))}
              title="Admin map builder"
            >
              🗺 Map Builder
            </button>
            <button
              type="button"
              className="ghost small-btn map-builder-btn"
              onClick={() => setShowMapBuilder((v) => (v === "sprites" ? false : "sprites"))}
              title="Admin sprite & animation studio"
            >
              🎨 Sprites
            </button>
          </>
        )}
        <button type="button" className="ghost small-btn" onClick={() => setShowMap((v) => !v)}>
          {showMap ? "Back to game" : "Map"}
        </button>
        <button
          type="button"
          className="ghost small-btn"
          onClick={() => setAmbientOn(toggleAmbient())}
          title={ambientOn ? "Mute ambience" : "Play ambience"}
        >
          {ambientOn ? "🔊" : "🔇"}
        </button>
        <button
          type="button"
          className="ghost small-btn"
          onClick={() => setGameModeEnabled(!gameMode)}
          title={gameMode ? "Leave game mode" : "Game mode — resume straight into the game, no page chrome"}
        >
          {gameMode ? "🎮 On" : "🎮 Game mode"}
        </button>
      </Header>

      {showMapBuilder && user?.admin ? (
        <Suspense fallback={<div className="landing panel">Loading world builder…</div>}>
          <MapBuilder
            initialTab={showMapBuilder}
            adventures={adventures}
            defaultAdventureId={selectedAdventure?.id ?? "murder"}
            testCharacter={createdCharacter ?? character}
            onClose={() => setShowMapBuilder(false)}
          />
        </Suspense>
      ) : showMap ? (
        <MapScreen onClose={() => setShowMap(false)} />
      ) : activeTab === "preferences" ? (
        <>
        <button type="button" className="ghost small-btn back-to-lobby" onClick={goLobby}>← Lobby</button>
        <PreferencesPanel
          adventures={adventures}
          selectedAdventure={selectedAdventure}
          onSelectAdventure={onSelectAdventure}
          ambientOn={ambientOn}
          onToggleAmbient={() => setAmbientOn(toggleAmbient())}
        />
        </>
      ) : activeTab === "characters" ? (
        <>
        <button type="button" className="ghost small-btn back-to-lobby" onClick={goLobby}>← Lobby</button>
        <CharactersPanel
          roster={roster}
          selected={createdCharacter}
          onSelect={(c) => setCreatedCharacter(c)}
          onCreate={() => setActiveTab("create")}
        />
        </>
      ) : activeTab === "create" ? (
        <>
        <button type="button" className="ghost small-btn back-to-lobby" onClick={goLobby}>← Lobby</button>
        <div className="landing panel">
          <p className="eyebrow">Create a Character</p>
          <h2>Create a Character</h2>
          <CharacterCreate
            onCreate={async (input) => {
              const c = await onCreateCharacter(input);
              return c;
            }}
            busy={busy}
          />
        </div>
        </>
      ) : activeTab === "adventures" ? (
        <>
        <button type="button" className="ghost small-btn back-to-lobby" onClick={goLobby}>← Lobby</button>
        <AdventuresPanel
          sessions={sessions}
          currentId={currentId}
          onResume={onResume}
          onDelete={onDelete}
        />
        </>
      ) : screen === "lobby" ? (
        <div className="lobby-front">
          <LobbyList
            onJoin={onJoinLobby}
            onJoinByCode={onJoinByCode}
            onInvite={onInvite}
            onBegin={onBeginLobby}
            onEnd={onEndLobby}
            busy={busy}
            error={error}
          />
          <Lobby
            adventures={adventures}
            selectedAdventureId={selectedAdventure?.id ?? "murder"}
            onSelectAdventure={onSelectAdventure}
            difficulties={difficulties}
            selectedDifficulty={selectedDifficulty}
            onSelectDifficulty={setSelectedDifficulty}
            sessions={sessions}
            currentId={currentId}
            character={createdCharacter ?? character}
            onStart={onStart}
            onCreateLobby={onCreateLobby}
            onResume={onResume}
            onDelete={onDelete}
            busy={busy}
            error={error}
          />
        </div>
      ) : (
        <div className="empty-state">
          <h2>No character</h2>
          <button type="button" className="primary" onClick={onExitToLobby}>
            Back to lobby
          </button>
        </div>
      )}
    </div>
  );
}

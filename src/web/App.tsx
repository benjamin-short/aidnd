import { useEffect, useRef, useState } from "react";
import {
  type Adventure,
  type Character,
  type CharacterCreateInput,
  type Difficulty,
  type SessionPayload,
  type UiMessage,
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
  createCharacter,
  listCharacters,
  startSession,
  loadSession,
  listSessions,
  sendMessageStream,
  rollDice,
  setScene as setSceneApi,
  restCharacter,
  exportCase,
  performAction,
  startCombat,
  combatTurn,
  endCombat,
  defendCombat,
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
import { GameScreen } from "./components/GameScreen";
import { MapScreen } from "./components/MapScreen";
import { toggleAmbient, isAmbientRunning } from "./ambient";
import { LobbyList } from "./components/LobbyList";
import { SpriteScene } from "./components/SpriteScene";
import { MapBuilder } from "./components/MapBuilder";
import {
  postSpritePosition,
  getSprites,
  getPresence,
  discoverClue,
  type SpriteEntry,
} from "./clientApi";

type Screen = "lobby" | "game";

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
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [combat, setCombat] = useState<SessionPayload["combat"]>(null);
  const [scene, setScene] = useState<string | null>(null);
  const [diceHistory, setDiceHistory] = useState<SessionPayload["diceHistory"]>([]);
  const [dmName, setDmName] = useState("Duke");
  const [selectedDifficulty, setSelectedDifficulty] = useState("neutral");
  const [screen, setScreen] = useState<Screen>("lobby");
  const [activeTab, setActiveTab] = useState<TabId | null>(null);
  const [showMapBuilder, setShowMapBuilder] = useState(false);
  const goLobby = () => setActiveTab(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState<"signin" | "signup" | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [inTavern, setInTavern] = useState(false);
  const [otherSprites, setOtherSprites] = useState<SpriteEntry[]>([]);
  const [knownClues, setKnownClues] = useState<string[]>([]);
  const [onlineUsers, setOnlineUsers] = useState<{ userId: string; username: string }[]>([]);
  const [ambientOn, setAmbientOn] = useState(isAmbientRunning());
  const abortRef = useRef<AbortController | null>(null);
  const [streaming, setStreaming] = useState(false);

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

  useEffect(() => {
    if (!inTavern || !sessionId) return;
    let cancelled = false;
    let prevStatus: string | undefined;
    const poll = async () => {
      try {
        const { sprites } = await getSprites(sessionId);
        const { online } = await getPresence();
        const session = await loadSession(sessionId).catch(() => null);
        if (!cancelled) {
          setOtherSprites(sprites);
          setOnlineUsers(online.map((o) => ({ userId: o.userId, username: o.username })));
          // Leave the tavern only at the moment the adventure begins (lobby -> playing),
          // so a player who walks back in from chat is not thrown straight out again.
          if (prevStatus === "lobby" && session?.status === "playing") {
            setInTavern(false);
            applySession(session);
          }
          if (session?.status) prevStatus = session.status;
        }
      } catch {
        // ignore — tavern is best-effort
      }
    };
    poll();
    const t = setInterval(poll, 1200);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inTavern, sessionId]);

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
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null));
    refreshSessions();
  }, []);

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
    setSessionId(payload.id);
    const adventure = payload.adventure ? adventures.find((a) => a.id === payload.adventure) : undefined;
    if (adventure) setSelectedAdventure(adventure);
    // Pick the current user's own sheet, not the owner's
    const me = user?.id ? payload.characters?.[user.id] : undefined;
    setCharacter(me ?? payload.character);
    setMessages(payload.messages);
    setCombat(payload.combat ?? null);
    setScene(payload.scene ?? null);
    setKnownClues(payload.knownClues ?? []);
    setDiceHistory(payload.diceHistory ?? []);
    setDmName(payload.dmName ?? "Duke");
    setSelectedDifficulty(payload.difficulty ?? "neutral");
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
        characterId: createdCharacter?.id,
        character: createdCharacter
          ? { name: createdCharacter.name, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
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
          ? { name: createdCharacter.name, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      });
      applySession(payload);
      setInTavern(true);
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
          ? { name: createdCharacter.name, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      );
      applySession(payload);
      setInTavern(true);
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
          ? { name: createdCharacter.name, race: createdCharacter.race, class: createdCharacter.charClass, stats: createdCharacter.stats }
          : undefined,
      );
      applySession(payload);
      setInTavern(true);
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

  function cancelInFlight() {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }

  async function onSend(content: string) {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    setStreaming(true);
    setMessages((prev) => [...prev, { role: "user", content }, { role: "assistant", content: "" }]);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await sendMessageStream(sessionId, content, (text) => {
        setMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === "assistant") {
            next[next.length - 1] = { ...last, content: last.content + text };
          }
          return next;
        });
      }, controller.signal);
      // Reload final session to get full state (chips, HP, clues)
      const payload = await loadSession(sessionId);
      applySession(payload);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Cancelled.");
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
      // Reload to sync whatever state the server kept
      try {
        const payload = await loadSession(sessionId);
        applySession(payload);
      } catch {
        // ignore
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setBusy(false);
    }
  }

  async function onAction(kind: "attack" | "check" | "damage" | "heal", opts: { skill?: string; dc?: number; amount?: number } = {}) {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await performAction(sessionId, kind, opts);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onCombatStart() {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await startCombat(sessionId, "goblin");
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function onCombatTurn() {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await combatTurn(sessionId);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function onDiscover(payload: unknown) {
    // CasePanel applied discoverClue; apply the returned session directly
    const p = payload as SessionPayload | null;
    if (p && p.id) applySession(p);
  }

  async function onCombatDefend() {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await defendCombat(sessionId);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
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

  async function onRest() {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await restCharacter(sessionId);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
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

  async function onCombatEnd() {
    if (!sessionId) return;
    setError(null);
    setBusy(true);
    try {
      const payload = await endCombat(sessionId);
      applySession(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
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
          <button
            type="button"
            className="ghost small-btn map-builder-btn"
            onClick={() => setShowMapBuilder((v) => !v)}
            title="Admin map builder"
          >
            🗺 Map Builder
          </button>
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
      </Header>

      {showMapBuilder && user?.admin ? (
        <MapBuilder onClose={() => setShowMapBuilder(false)} />
      ) : showMap ? (
        <MapScreen onClose={() => setShowMap(false)} />
      ) : inTavern && sessionId ? (
        <SpriteScene
          myUserId={user?.id ?? ""}
          myUsername={user?.username ?? "You"}
          sessionId={sessionId}
          characterName={character?.name}
          locationId={scene ?? "twisted-tea-kettle"}
          otherSprites={otherSprites
            .filter((sp) => sp.userId !== (user?.id ?? ""))
            .filter((sp) => sp.scene === (scene ?? "twisted-tea-kettle"))
            .map((sp) => ({
              userId: sp.userId,
              x: sp.x,
              y: sp.y,
              username: onlineUsers.find((u) => u.userId === sp.userId)?.username ?? "Player",
            }))}
          discoveredClues={knownClues}
          onPositionChange={(x, y, location) => {
            postSpritePosition(sessionId, x, y, location);
          }}
          onInteract={(sprite) => {
            setMessages((prev) => [
              ...prev,
              { role: "assistant", content: `${sprite.username} waves at you.` },
            ]);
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
            setError(null);
            setBusy(true);
            try {
              const payload = await discoverClue(sessionId, hotspot.refId);
              applySession(payload);
              // Hand the narration back so the scene can show it right where the player is.
              const last = [...(payload.messages ?? [])].reverse().find((m) => m.role === "assistant");
              return last ? { text: last.content, chip: last.chip } : undefined;
            } catch (err: unknown) {
              setError(err instanceof Error ? err.message : String(err));
              throw err;
            } finally {
              setBusy(false);
            }
          }}
          onExit={(to) => {
            onSceneChange(to);
          }}
          onLeave={() => {
            setInTavern(false);
            loadSession(sessionId).then(applySession).catch(() => undefined);
          }}
          dmName={dmName}
          dmSnark={dmSnark}
        />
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
      ) : character ? (
        <GameScreen
          character={character}
          combat={combat ?? null}
          messages={messages}
          busy={busy}
          dmName={dmName}
          error={error}
          currentUserId={user?.id ?? null}
          sessionId={sessionId}
          streaming={streaming}
          onCancel={cancelInFlight}
          onDiscover={onDiscover}
          onSend={onSend}
          onAction={onAction}
          onCombatStart={onCombatStart}
          onCombatTurn={onCombatTurn}
          onCombatDefend={onCombatDefend}
          scene={scene}
          onSceneChange={onSceneChange}
          diceHistory={diceHistory ?? []}
          onRoll={onRoll}
          onRest={onRest}
          onExport={onExport}
          onCombatEnd={onCombatEnd}
          onExit={onExitToLobby}
          onEnterScene={() => setInTavern(true)}
        />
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

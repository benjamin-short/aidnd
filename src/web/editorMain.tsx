/**
 * Dedicated world-builder entry (Phase 3 editor tool).
 *
 * Served at /editor.html by the same sidecar/server as the game. Admins get
 * the full MapBuilder (map, NPCs, monsters, clues, sprites, scene editor)
 * as a standalone page — point a second browser window or a desktop window
 * at it and use it as the game's level editor. Non-admins get a sign-in
 * prompt; the game itself lives at /.
 */
import { lazy, Suspense, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/press-start-2p";
import "./styles.css";
import "./pixelUi.css";
import {
  getAdventures,
  listCharacters,
  login,
  me,
  register,
  setToken,
  type Adventure,
  type Character,
  type User,
} from "./clientApi";
import { LoginPanel } from "./components/LoginPanel";
import { ensureSpriteCatalogLoaded } from "./spriteStore";

const MapBuilder = lazy(() =>
  import("./components/MapBuilder").then((m) => ({ default: m.MapBuilder })),
);

function EditorApp() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [adventures, setAdventures] = useState<Adventure[]>([]);
  const [character, setCharacter] = useState<Character | null>(null);

  useEffect(() => {
    ensureSpriteCatalogLoaded();
    me()
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (!user?.admin) return;
    getAdventures()
      .then((d) => setAdventures(d.adventures))
      .catch(() => undefined);
    listCharacters()
      .then((d) => setCharacter(d.characters[0] ?? null))
      .catch(() => undefined);
  }, [user]);

  if (checking) {
    return (
      <div className="app-shell theme-murder">
        <div className="landing panel">Checking credentials…</div>
      </div>
    );
  }

  if (!user?.admin) {
    return (
      <div className="app-shell theme-murder">
        <div className="landing panel">
          <p className="eyebrow">aidnd world builder</p>
          <h2>Sign in</h2>
          <p>
            The world builder needs an admin account (listed in{" "}
            <code>ADMIN_USERS</code> on the server).
          </p>
          {user && (
            <p>
              <strong>{user.username}</strong> is signed in but is not an admin.
            </p>
          )}
          <LoginPanel
            mode="login"
            onLogin={async (u, p) => {
              const r = await login(u, p);
              setToken(r.token);
              setUser(r.user);
            }}
            onRegister={async (u, p) => {
              const r = await register(u, p);
              setToken(r.token);
              setUser(r.user);
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <Suspense fallback={<div className="landing panel">Loading world builder…</div>}>
      <MapBuilder
        adventures={adventures}
        defaultAdventureId={adventures[0]?.id ?? "murder"}
        testCharacter={character}
        onClose={() => {
          window.location.href = "/";
        }}
      />
    </Suspense>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");

createRoot(root).render(
  <EditorApp />
);

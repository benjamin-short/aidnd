import { useState, type FormEvent } from "react";

export function LoginPanel({
  onLogin,
  onRegister,
  mode: initialMode = "login",
}: {
  onLogin: (u: string, p: string) => Promise<void>;
  onRegister: (u: string, p: string) => Promise<void>;
  mode?: "login" | "register";
}) {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const locked = true;
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "login") await onLogin(username, password);
      else await onRegister(username, password);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="auth-card" onSubmit={submit}>
      <h2>{mode === "login" ? "Welcome back" : "Create account"}</h2>
      <p className="muted small">Local accounts on this machine — shared sessions need a login.</p>
      <label className="field">
        <span>Username</span>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          required
          minLength={2}
        />
      </label>
      <label className="field">
        <span>Password</span>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={4}
        />
      </label>
      {error && <p className="error inline">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !username.trim() || !password}>
        {busy ? "…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
      {!locked && (
        <button
          type="button"
          className="ghost small-btn"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError(null);
          }}
        >
          {mode === "login" ? "Need an account? Register" : "Have an account? Sign in"}
        </button>
      )}
    </form>
  );
}

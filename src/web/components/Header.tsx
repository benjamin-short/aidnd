import { useEffect, useRef, useState } from "react";
import type { User } from "../clientApi";

export type TabId = "preferences" | "characters" | "create" | "adventures";

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: "preferences", label: "My Preferences", icon: "⚙" },
  { id: "characters", label: "My Characters", icon: "⚔" },
  { id: "create", label: "Create a Character", icon: "✚" },
  { id: "adventures", label: "My Adventures", icon: "📜" },
];

type Props = {
  user: User | null;
  activeTab: TabId | null;
  onTabChange: (tab: TabId | null) => void;
  title?: string;
  onSignIn: () => void;
  onSignUp: () => void;
  onSignOut: () => void;
  signInForm: React.ReactNode;
  signUpForm: React.ReactNode;
  showAuth: "signin" | "signup" | null;
  children: React.ReactNode;
};

export function Header({
  user,
  activeTab,
  onTabChange,
  title = "The Murder of Marsa Vanily",
  onSignIn,
  onSignUp,
  onSignOut,
  signInForm,
  signUpForm,
  showAuth,
  children,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const authRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
      if (authRef.current && !authRef.current.contains(e.target as Node)) setAuthOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  // Close dropdowns when the tab changes
  useEffect(() => {
    setMenuOpen(false);
    setAuthOpen(false);
  }, [activeTab, showAuth]);

  const initial = user?.username?.trim()?.[0]?.toUpperCase() ?? "?";

  return (
    <>
      <header className="topbar">
        <div className="topbar-brand">
          <p className="eyebrow">aidnd · Odea</p>
          <h1>{title}</h1>
        </div>
        <div className="topbar-meta">
          {children}
          {user ? (
            <div className="avatar-wrap" ref={menuRef}>
              <button
                type="button"
                className="avatar-btn"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                aria-haspopup="true"
                title={user.username}
              >
                <span className="avatar-initial">{initial}</span>
                <span className="avatar-name">{user.username}</span>
              </button>
              {menuOpen && (
                <div className="avatar-menu" role="menu">
                  {TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      className={`avatar-menu-item ${activeTab === tab.id ? "active" : ""}`}
                      onClick={() => onTabChange(activeTab === tab.id ? null : tab.id)}
                      role="menuitem"
                    >
                      <span className="avatar-menu-icon" aria-hidden="true">{tab.icon}</span>
                      <span>{tab.label}</span>
                    </button>
                  ))}
                  <hr className="avatar-menu-divider" />
                  <button
                    type="button"
                    className="avatar-menu-item danger"
                    onClick={() => {
                      setMenuOpen(false);
                      onSignOut();
                    }}
                    role="menuitem"
                  >
                    <span className="avatar-menu-icon" aria-hidden="true">⏻</span>
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="auth-wrap" ref={authRef}>
              <button
                type="button"
                className="ghost"
                onClick={() => setAuthOpen((v) => !v)}
                aria-expanded={authOpen}
                aria-haspopup="true"
              >
                Sign in
              </button>
              {authOpen && (
                <div className="auth-dropdown" role="menu">
                  <div className="auth-tabs">
                    <button
                      type="button"
                      className={`auth-tab ${showAuth !== "signup" ? "active" : ""}`}
                      onClick={() => onSignIn()}
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      className={`auth-tab ${showAuth === "signup" ? "active" : ""}`}
                      onClick={() => onSignUp()}
                    >
                      Sign up
                    </button>
                  </div>
                  <div className="auth-dropdown-body">
                    {showAuth === "signup" ? signUpForm : signInForm}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </header>
    </>
  );
}

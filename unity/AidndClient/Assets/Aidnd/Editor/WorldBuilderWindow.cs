using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Aidnd.Client;
using Aidnd.Client.Net;
using UnityEditor;
using UnityEngine;

namespace Aidnd.Editor
{
    /// <summary>The world builder — Unity port of the TS editor at
    /// /editor.html (MapBuilder.tsx): same tab model (map | npcs | monsters |
    /// clues | sprites), same admin HTTP API, server owns every write. Open
    /// via Aidnd → World Builder. Sign in with an admin account (ADMIN_USERS
    /// on the server); the token persists in its own PlayerPrefs key so it
    /// never collides with the game client's guest login.</summary>
    public sealed partial class WorldBuilderWindow : EditorWindow
    {
        private const string TokenKey = "aidnd_editor_token";
        private const string UrlKey = "aidnd_editor_url";

        // BuilderTab — MapBuilder.tsx line 41.
        private static readonly string[] Tabs =
            { "Map builder", "NPC library", "Monster library", "Clue library", "Sprite studio" };

        private ApiClient _api;
        private string _url = ApiClient.DefaultBaseUrl;

        private AdminWorld _world;
        private Dictionary<string, SceneLayout> _layouts = new Dictionary<string, SceneLayout>();
        private List<AdminMonster> _monsters = new List<AdminMonster>();
        private List<AdminClue> _clues = new List<AdminClue>();
        private List<AdminMystery> _mysteries = new List<AdminMystery>();
        private List<AdventureView> _adventures = new List<AdventureView>();

        private int _tab;
        private string _error;
        private string _status;
        private bool _loading;
        private bool _busy;
        private bool _checking;

        // login form
        private string _loginUser = "";
        private string _loginPass = "";

        // adventure filter ("all" or an adventure id)
        private string _adventureFilter = "all";

        // scene editor overlay (SceneEditor.tsx) — null when closed
        private SceneEditorState _editingScene;

        private static readonly Vector2 MinSize = new Vector2(1240, 760);

        [MenuItem("Aidnd/World Builder")]
        public static void Open()
        {
            var win = GetWindow<WorldBuilderWindow>("World Builder");
            win.minSize = MinSize;
        }

        private void OnEnable()
        {
            // OnEnable runs on Unity's main thread — safe to read PlayerPrefs
            // (ApiClient's ctor does) and construct the client.
            _url = PlayerPrefs.GetString(UrlKey, ApiClient.DefaultBaseUrl);
            _api = new ApiClient(_url, TokenKey);
            if (!string.IsNullOrEmpty(_api.Token)) _ = CheckExistingLogin();
        }

        /// <summary>Resume a persisted admin token (the web editor re-checks
        /// credentials on load via me()).</summary>
        private async Task CheckExistingLogin()
        {
            _checking = true;
            EditorApplication.delayCall += Repaint;
            try
            {
                var user = await _api.Me().ConfigureAwait(false);
                if (user != null && user.Admin)
                {
                    _api.User = user;
                    await LoadWorldCore().ConfigureAwait(false);
                }
                else
                {
                    _api.Token = ""; // signed in but not an admin — or stale
                    _api.User = null;
                }
            }
            catch (ApiException e) when (e.Status == 401)
            {
                _api.Token = "";
            }
            catch (Exception) { /* offline — stay signed out */ }
            finally
            {
                _checking = false;
                EditorApplication.delayCall += Repaint;
            }
        }

        private bool SignedIn => _api != null && _api.User != null && _api.User.Admin;

        // ------------------------------------------------------------------
        // async helper — actions mutate plain C# state off-thread; Unity API
        // (Repaint) is marshalled back via delayCall.
        // ------------------------------------------------------------------
        private void Run(Func<Task> action, string busyMessage = "Saving…")
        {
            _busy = true;
            _error = null;
            _status = busyMessage;
            _ = Task.Run(async () =>
            {
                try { await action().ConfigureAwait(false); }
                catch (Exception e)
                {
                    _error = string.IsNullOrEmpty(e.Message) ? e.GetType().Name : e.Message;
                    _status = null;
                }
                finally
                {
                    EditorApplication.delayCall += () =>
                    {
                        _busy = false;
                        Repaint();
                    };
                }
            });
        }

        // ------------------------------------------------------------------
        // OnGUI
        // ------------------------------------------------------------------
        private void OnGUI()
        {
            if (_api == null) return; // OnEnable hasn't run yet

            DrawTopBar();
            if (!string.IsNullOrEmpty(_error))
            {
                EditorGUILayout.HelpBox(_error, MessageType.Error);
                if (GUILayout.Button("Dismiss", GUILayout.Width(90))) _error = null;
            }
            if (_busy && _status != null)
                EditorGUILayout.LabelField(_status, EditorStyles.miniLabel);

            if (!SignedIn) { DrawLogin(); return; }
            if (_world == null && !_loading) _ = LoadWorldAsync();

            if (_editingScene != null) { DrawSceneEditorOverlay(); return; }
            if (_loading) { EditorGUILayout.LabelField("Loading world…"); return; }

            DrawAdventureBar();
            _tab = GUILayout.Toolbar(_tab, Tabs);
            switch (_tab)
            {
                case 0: DrawMapTab(); break;
                case 1: DrawNotBuiltYet("NPC library"); break;
                case 2: DrawNotBuiltYet("Monster library"); break;
                case 3: DrawNotBuiltYet("Clue library"); break;
                case 4: DrawNotBuiltYet("Sprite studio"); break;
            }
        }

        private void DrawTopBar()
        {
            using (new EditorGUILayout.HorizontalScope(EditorStyles.toolbar))
            {
                GUILayout.Label("Aidnd world builder", EditorStyles.miniBoldLabel);
                GUILayout.FlexibleSpace();
                if (SignedIn)
                {
                    GUILayout.Label($"{_api.User.Username} · admin", EditorStyles.miniLabel);
                    if (GUILayout.Button("Reload world", EditorStyles.toolbarButton, GUILayout.Width(90)))
                        _ = LoadWorldAsync();
                    if (GUILayout.Button("Sign out", EditorStyles.toolbarButton, GUILayout.Width(70)))
                    {
                        _api.Token = "";
                        _api.User = null;
                        _world = null;
                        Repaint();
                    }
                }
                else
                {
                    GUILayout.Label(new GUIContent(_url, "Server base URL"), EditorStyles.miniLabel);
                }
            }
        }

        private void DrawLogin()
        {
            EditorGUILayout.Space(24);
            EditorGUILayout.LabelField("Sign in", EditorStyles.boldLabel);
            EditorGUILayout.LabelField(
                "The world builder needs an admin account (listed in ADMIN_USERS on the server).",
                EditorStyles.wordWrappedMiniLabel);
            using (new EditorGUILayout.VerticalScope(GUILayout.Width(320)))
            {
                _url = EditorGUILayout.TextField("Server", _url);
                _loginUser = EditorGUILayout.TextField("Username", _loginUser);
                _loginPass = EditorGUILayout.PasswordField("Password", _loginPass);
                using (new EditorGUILayout.HorizontalScope())
                {
                    if (GUILayout.Button("Sign in"))
                    {
                        PlayerPrefs.SetString(UrlKey, _url);
                        var url = _url;
                        var (user, pass) = (_loginUser, _loginPass);
                        Run(async () =>
                        {
                            // Re-point the client at the entered server, then log in.
                            _api = new ApiClient(url, TokenKey);
                            var (_, u) = await _api.Login(user, pass).ConfigureAwait(false);
                            if (u != null && u.Admin)
                            {
                                _loginPass = "";
                                await LoadWorldCore().ConfigureAwait(false);
                            }
                            else
                            {
                                _error = u == null ? "Sign-in failed." : $"{u.Username} is signed in but is not an admin.";
                            }
                        }, "Signing in…");
                    }
                    if (GUILayout.Button("Register", GUILayout.Width(80)))
                    {
                        PlayerPrefs.SetString(UrlKey, _url);
                        var url = _url;
                        var (user, pass) = (_loginUser, _loginPass);
                        Run(async () =>
                        {
                            _api = new ApiClient(url, TokenKey);
                            var (_, u) = await _api.Register(user, pass).ConfigureAwait(false);
                            if (u == null || !u.Admin)
                                _error = $"{u?.Username} is signed in but is not an admin.";
                        }, "Registering…");
                    }
                }
            }
            if (_checking) EditorGUILayout.LabelField("Checking credentials…", EditorStyles.miniLabel);
        }

        private void DrawAdventureBar()
        {
            using (new EditorGUILayout.HorizontalScope())
            {
                GUILayout.Label("Adventure:", EditorStyles.miniLabel, GUILayout.Width(70));
                var options = new List<string> { "all" };
                options.AddRange(_adventures.Select((a) => a.Id));
                int idx = Mathf.Max(0, options.IndexOf(_adventureFilter));
                int next = EditorGUILayout.Popup(idx, options.ToArray(), GUILayout.Width(160));
                if (options[next] != _adventureFilter)
                {
                    _adventureFilter = options[next];
                    _selectionKind = null;
                    _selectionId = null;
                }
                GUILayout.FlexibleSpace();
            }
        }

        private void DrawNotBuiltYet(string name)
        {
            EditorGUILayout.HelpBox($"{name} arrives in a later U5 milestone.", MessageType.Info);
        }

        // ------------------------------------------------------------------
        // loading
        // ------------------------------------------------------------------
        private async Task LoadWorldAsync()
        {
            _loading = true;
            _error = null;
            try { await LoadWorldCore().ConfigureAwait(false); }
            finally
            {
                _loading = false;
                EditorApplication.delayCall += Repaint;
            }
        }

        private async Task LoadWorldCore()
        {
            // Mirrors MapBuilder.load(): world + public layouts + monsters +
            // clues in parallel (layouts/monsters/clues are best-effort).
            var worldTask = _api.GetAdminWorld();
            var layoutsTask = SafeLayouts();
            var monstersTask = SafeMonsters();
            var cluesTask = SafeClues();
            var adventuresTask = SafeAdventures();

            _world = await worldTask.ConfigureAwait(false);
            _layouts = await layoutsTask.ConfigureAwait(false);
            _monsters = await monstersTask.ConfigureAwait(false);
            var (clues, mysteries) = await cluesTask.ConfigureAwait(false);
            _clues = clues;
            _mysteries = mysteries;
            _adventures = await adventuresTask.ConfigureAwait(false);

            if (_selectedMapId == null || _world.Maps == null || !_world.Maps.Any((m) => m.Id == _selectedMapId))
                _selectedMapId = _world.Maps?.FirstOrDefault()?.Id;
        }

        private async Task<Dictionary<string, SceneLayout>> SafeLayouts()
        {
            try { return await _api.GetSceneLayouts().ConfigureAwait(false); }
            catch (Exception) { return new Dictionary<string, SceneLayout>(); }
        }

        private async Task<List<AdminMonster>> SafeMonsters()
        {
            try { return await _api.GetAdminMonsters().ConfigureAwait(false); }
            catch (Exception) { return new List<AdminMonster>(); }
        }

        private async Task<(List<AdminClue>, List<AdminMystery>)> SafeClues()
        {
            try { return await _api.GetAdminClues().ConfigureAwait(false); }
            catch (Exception) { return (new List<AdminClue>(), new List<AdminMystery>()); }
        }

        private async Task<List<AdventureView>> SafeAdventures()
        {
            try { return await _api.GetAdventures().ConfigureAwait(false); }
            catch (Exception) { return new List<AdventureView>(); }
        }

        // ------------------------------------------------------------------
        // shared helpers
        // ------------------------------------------------------------------

        /// <summary>slugify — MapBuilder.tsx line 51 (server re-slugs anyway).</summary>
        internal static string Slugify(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var chars = s.Trim().ToLowerInvariant().ToCharArray();
            var sb = new System.Text.StringBuilder(chars.Length);
            foreach (var c in chars)
                sb.Append(char.IsLetterOrDigit(c) ? c.ToString() : "-");
            string outv = sb.ToString();
            while (outv.StartsWith("-")) outv = outv.Substring(1);
            while (outv.EndsWith("-")) outv = outv.Substring(0, outv.Length - 1);
            // collapse runs of dashes (the regex replaces [^a-z0-9]+ with one -)
            var parts = outv.Split('-').Where((p) => p.Length > 0);
            return string.Join("-", parts);
        }
    }
}
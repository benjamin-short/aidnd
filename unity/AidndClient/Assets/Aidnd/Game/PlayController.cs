using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Aidnd.Client.Net;
using Aidnd.Client.Ui;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Aidnd.Client.Game
{
    /// <summary>The Unity play loop: boots the session against the live server,
    /// renders the scene, moves the hero, and routes interactions through the
    /// authoritative /api/*. The web client's App.tsx + SpriteScene.tsx flow.</summary>
    public sealed partial class PlayController : MonoBehaviour
    {
        public ApiClient Api { get; private set; }
        public PlayfieldView Field { get; private set; }
        public GameHud Hud { get; private set; }

        private Camera _cam;
        private SceneLayout _layout;
        private List<SceneEngine.Solid> _solids;
        private Vector2 _pos;
        private Vector2 _facing = new(0, 1);
        private SessionPayload _session;
        public SessionPayload Session => _session;
        private string _selfId;
        private string _fromScene;

        // Presence/report throttles
        private float _reportTimer;
        private float _pollTimer;
        private string _spriteRevision;
        private CancellationTokenSource _cts;

        private void Awake()
        {
            _cts = new CancellationTokenSource();
            Api = new ApiClient(Environment.GetEnvironmentVariable("AIDND_API_BASE"));
            MainThread.Enqueue(BuildWorld);
        }

        private void BuildWorld()
        {
            SpriteFactory.EnsureCreated();

            // Orthographic pixel camera: 1 world unit = 1 world px.
            var camGo = new GameObject("camera");
            camGo.transform.SetParent(transform, false);
            _cam = camGo.AddComponent<Camera>();
            _cam.orthographic = true;
            _cam.clearFlags = CameraClearFlags.SolidColor;
            _cam.backgroundColor = Color.black;
            _cam.nearClipPlane = -100f;
            _cam.farClipPlane = 100f;
            camGo.tag = "MainCamera";

            var fieldGo = new GameObject("playfield");
            fieldGo.transform.SetParent(transform, false);
            Field = fieldGo.AddComponent<PlayfieldView>();

            var hudGo = new GameObject("hud");
            hudGo.transform.SetParent(transform, false);
            Hud = hudGo.AddComponent<GameHud>();
            Hud.Bind(this);

            _ = Boot(_cts.Token);
        }

        private async Task Boot(CancellationToken ct)
        {
            try
            {
                var health = await Api.GetHealth(ct).ConfigureAwait(false);
                var model = health?["model"]?.Value<string>();
                MainThread.Enqueue(() => Hud.SetStatus($"server ok · {model}"));

                var layouts = await Api.GetSceneLayouts(ct).ConfigureAwait(false);

                var session = await EnsureSession(ct).ConfigureAwait(false);
                var selfId = Api.User?.Id;

                MainThread.Enqueue(() =>
                {
                    _layouts = layouts;
                    _selfId = selfId;
                    ApplySession(session, fresh: true);
                });
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("boot failed: " + e.Message));
                Debug.LogException(e);
            }
        }

        private Dictionary<string, SceneLayout> _layouts;

        /// <summary>Current session or a fresh solo one, with the guest user
        /// joined and readied — the web client's register→start→join→ready flow.</summary>
        private async Task<SessionPayload> EnsureSession(CancellationToken ct)
        {
            JObject current = null;
            try { current = await Api.LoadCurrentSession(ct).ConfigureAwait(false); }
            catch (ApiException) { /* no current — or not ours; the lobby works without */ }

            string sessionId = current?["currentId"]?.Value<string>();

            // Guest identity so the server sees a real player (join/ready/begin
            // all require a userId — same as the web client). A persisted token
            // from a previous run is reused when it still validates.
            if (Api.User == null && !string.IsNullOrEmpty(Api.Token))
            {
                try { Api.User = await Api.Me(ct).ConfigureAwait(false); }
                catch (ApiException) { Api.Token = ""; /* stale — register fresh */ }
            }
            if (Api.User == null)
            {
                try
                {
                    await Api.Register($"unity-{Guid.NewGuid().ToString("N")[..8]}", Guid.NewGuid().ToString("N"))
                        .ConfigureAwait(false);
                    // Re-check: the current-session probe ran before we had a user.
                    try { current = await Api.LoadCurrentSession(ct).ConfigureAwait(false); }
                    catch (ApiException) { /* keep null */ }
                    sessionId = current?["currentId"]?.Value<string>();
                }
                catch (ApiException e) when (e.Status == 409)
                {
                    // name taken — practically impossible; ignore
                }
            }

            if (sessionId == null)
            {
                var started = await Api.StartSession(new
                {
                    difficulty = "neutral",
                    adventure = "murder",
                    solo = true,
                }, ct).ConfigureAwait(false);
                sessionId = started.Id;
            }

            SessionPayload payload;
            try
            {
                payload = await Api.LoadSession(sessionId, ct).ConfigureAwait(false);
            }
            catch (ApiException e) when (e.Status == 403 || e.Status == 404)
            {
                // The remembered session belongs to someone else (or is gone) —
                // start a fresh solo one instead.
                var started = await Api.StartSession(new
                {
                    difficulty = "neutral",
                    adventure = "murder",
                    solo = true,
                }, ct).ConfigureAwait(false);
                sessionId = started.Id;
                payload = started;
            }
            if (payload.Status == "lobby")
            {
                if (payload.Players != null && !_contains(payload.Players, Api.User?.Id))
                    payload = await Api.JoinSession(sessionId, ct).ConfigureAwait(false);
                if (payload.Status == "lobby" && payload.Players != null && !_contains(payload.Players, Api.User?.Id))
                    payload = await Api.JoinSession(sessionId, ct).ConfigureAwait(false);
                if (payload.Status == "lobby")
                    payload = await Api.Post<SessionPayload>($"/api/session/{sessionId}/ready", new { }, ct)
                        .ConfigureAwait(false);
            }
            return payload;
        }

        private static bool _contains(List<string> list, string id)
        {
            if (id == null) return false;
            foreach (var s in list) if (s == id) return true;
            return false;
        }

        private void Update()
        {
            MainThread.Drain();
            if (_layout == null) return;

            // --- input → movement ---
            float hx = Input.GetAxisRaw("Horizontal");
            float hy = -Input.GetAxisRaw("Vertical"); // canvas y-down
            if (hx != 0 || hy != 0)
            {
                _facing = new Vector2(hx, hy);
                float step = SceneEngine.MoveSpeed * Time.deltaTime;
                _pos = SceneEngine.MoveWithCollision(_pos, hx * step, hy * step, _solids, _layout);
                Field.SetPlayerPos(_pos, SceneEngine.OnClimbable(_pos.x, _pos.y, _layout));
                _reportTimer = 0; // position changed — report soon
            }

            // Camera follows with pixel-grid snap (SceneEngine.CameraFor).
            var tl = SceneEngine.CameraFor(_pos, _layout);
            var vp = SceneEngine.ViewportSize(_layout);
            _cam.orthographicSize = vp.Height / 2f;
            _cam.transform.position = new Vector3(tl.x + vp.Width / 2, -(tl.y + vp.Height / 2), -10);

            // --- presence + sync polling ---
            _reportTimer -= Time.deltaTime;
            if (_reportTimer <= 0)
            {
                _reportTimer = 0.5f;
                _ = ReportPresence();
            }
            _pollTimer -= Time.deltaTime;
            if (_pollTimer <= 0)
            {
                _pollTimer = 1.0f;
                _ = PollSprites();
            }

            // --- interaction ---
            var near = SceneEngine.NearestHotspot(_pos, _layout.Hotspots);
            var exit = SceneEngine.ExitAt(_pos, _layout.Exits);
            Hud.SetPrompt(near, exit, _pos, _layout);
            Hud.HandleHotkeys();
            if (Input.GetKeyDown(KeyCode.E) || Input.GetKeyDown(KeyCode.Space))
                _ = Interact(near, exit);
        }

        private async Task ReportPresence()
        {
            try
            {
                await Api.ReportSprite(_session?.Id, _pos.x, _pos.y, _layout?.Id, _cts.Token)
                    .ConfigureAwait(false);
            }
            catch (Exception) { /* presence is best-effort */ }
        }
    }
}
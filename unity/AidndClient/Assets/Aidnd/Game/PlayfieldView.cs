using System.Collections.Generic;
using Aidnd.Client.Net;
using UnityEngine;

namespace Aidnd.Client.Game
{
    /// <summary>Renders a SceneLayout in world space (1 unit = 1 world px,
    /// Y-up so scene y is negated — the scene JSON is canvas-style, y-down).
    /// Placeholder art: tinted squares/circles from SpriteFactory until the
    /// §6 art export pass lands real sprites.</summary>
    public sealed class PlayfieldView : MonoBehaviour
    {
        private static readonly Color WallDefault = SpriteFactory.ColorHex("#3a3a46");
        private static readonly Color FloorDefault = SpriteFactory.ColorHex("#1c1c22");
        private static readonly Color ExitColor = new Color(1f, 0.84f, 0f, 0.35f);
        private static readonly Color PlayerColor = SpriteFactory.ColorHex("#ffd75e");
        private static readonly Color RemoteColor = SpriteFactory.ColorHex("#7ec8ff");
        private static readonly Color NpcColor = SpriteFactory.ColorHex("#c98bdb");
        private static readonly Color ClueColor = SpriteFactory.ColorHex("#8be0a4");
        private static readonly Color MonsterColor = SpriteFactory.ColorHex("#e06a5a");
        private static readonly Color DmColor = SpriteFactory.ColorHex("#b48ee0");

        private SceneLayout _layout;
        private GameObject _playerGo;
        private SpriteRenderer _playerSr;
        private readonly Dictionary<string, GameObject> _remote = new();

        public static Vector2 ToUnity(Vector2 scenePos) => new(scenePos.x, -scenePos.y);

        /// <summary>(Re)build the whole scene. Returns the solids for collision.</summary>
        public List<SceneEngine.Solid> Build(SceneLayout layout)
        {
            ClearChildren(transform);
            _remote.Clear();
            _layout = layout;
            SpriteFactory.EnsureCreated();

            // Floor
            var floor = MakeSprite(SpriteFactory.Square, ToUnity(new Vector2(layout.Size.Width / 2, layout.Size.Height / 2)),
                new Vector2(layout.Size.Width, layout.Size.Height),
                SpriteFactory.ToColor(layout.Floor?.Color, FloorDefault), 0f);
            floor.name = "floor";

            // Walls
            foreach (var w in layout.Walls)
            {
                var go = MakeSprite(SpriteFactory.Square, ToUnity(new Vector2(w.X + w.W / 2, w.Y + w.H / 2)),
                    new Vector2(w.W, w.H), WallDefault, 1f);
                go.name = $"wall-{w.X}-{w.Y}";
            }

            // Props
            foreach (var p in layout.Props)
            {
                bool rect = IsRectProp(p);
                Sprite spr = rect ? SpriteFactory.Square : SpriteFactory.Circle;
                float w = rect ? (p.W ?? 40) : (p.R ?? 20) * 2;
                float h = rect ? (p.H ?? 40) : (p.R ?? 20) * 2;
                var go = MakeSprite(spr, ToUnity(new Vector2(p.X, p.Y)), new Vector2(w, h),
                    SpriteFactory.ToColor(p.Color, SpriteFactory.ColorHex(PropDefaultColor(p.Kind), Color.gray)), 2f);
                go.name = $"prop-{p.Id}";
            }

            // Exits
            foreach (var e in layout.Exits)
            {
                var go = MakeSprite(SpriteFactory.Square, ToUnity(new Vector2(e.X + e.W / 2, e.Y + e.H / 2)),
                    new Vector2(e.W, e.H), ExitColor, 3f);
                go.name = $"exit-{e.Id}";
            }

            // Hotspot markers (npcs / clues / monsters)
            foreach (var h in layout.Hotspots)
            {
                if (h.Kind == "sign") continue;
                float r = Mathf.Min(h.HotspotRadius, 48) * 0.5f;
                var go = MakeSprite(SpriteFactory.Circle, ToUnity(new Vector2(h.X, h.Y)),
                    new Vector2(r * 2, r * 2), SpriteFactory.ColorHex(HotspotColor(h.Kind), Color.gray), 3f);
                go.name = $"spot-{h.Id}";
            }

            // DM (Winx) marker
            if (layout.Dm != null)
            {
                var go = MakeSprite(SpriteFactory.Circle,
                    ToUnity(new Vector2(layout.Dm.X, layout.Dm.Y)),
                    new Vector2(24, 24), DmColor, 5f);
                go.name = "dm";
            }

            // Local player
            _playerGo = MakeSprite(SpriteFactory.Circle, Vector2.zero,
                new Vector2(SceneEngine.PlayerRadius * 2, SceneEngine.PlayerRadius * 2), PlayerColor, 6f);
            _playerGo.name = "player";
            _playerSr = _playerGo.GetComponent<SpriteRenderer>();

            return SceneEngine.BuildSolids(layout);
        }

        public void Clear()
        {
            ClearChildren(transform);
            _remote.Clear();
            _playerGo = null;
            _playerSr = null;
            _layout = null;
        }

        public void SetPlayerPos(Vector2 scenePos, bool elevated)
        {
            if (_playerGo == null) return;
            var p = ToUnity(scenePos);
            _playerGo.transform.position = new Vector3(p.x, p.y + (elevated ? 6 : 0), _playerGo.transform.position.z);
        }

        /// <summary>Other live players from the presence poll.</summary>
        public void SetRemoteSprites(List<SpriteEntry> sprites, string selfId)
        {
            var seen = new HashSet<string>();
            foreach (var s in sprites ?? new List<SpriteEntry>())
            {
                if (s.UserId == selfId) continue;
                seen.Add(s.UserId);
                // A destroyed entry (scene rebuild / presence lapse) must be
                // recreated, not touched.
                if (_remote.TryGetValue(s.UserId, out var existing) && existing == null)
                    _remote.Remove(s.UserId);
                if (!_remote.TryGetValue(s.UserId, out var go) || go == null)
                {
                    go = MakeSprite(SpriteFactory.Circle, Vector2.zero,
                        new Vector2(20, 20), RemoteColor, 5f);
                    go.name = $"remote-{s.UserId}";
                    _remote[s.UserId] = go;
                    var label = new GameObject("name");
                    label.transform.SetParent(go.transform, false);
                    var tm = label.AddComponent<TextMesh>();
                    tm.characterSize = 0.35f;
                    tm.fontSize = 36;
                    tm.anchor = TextAnchor.MiddleCenter;
                    tm.color = Color.white;
                    tm.text = s.Username ?? "";
                    label.transform.localPosition = new Vector3(0, 18, 0);
                }
                var p = ToUnity(new Vector2(s.X, s.Y));
                go.transform.position = new Vector3(p.x, p.y, go.transform.position.z);
            }
            var toRemove = new List<string>();
            foreach (var (id, go) in _remote)
            {
                if (seen.Contains(id) && go != null) continue;
                toRemove.Add(id);
                if (go != null) Destroy(go);
            }
            foreach (var id in toRemove) _remote.Remove(id);
        }

        private static string HotspotColor(string kind) => kind switch
        {
            "npc" => "#c98bdb",
            "clue" => "#8be0a4",
            "monster" => "#e06a5a",
            _ => "#9a9aa8",
        };

        private static bool IsRectProp(SceneProp p) =>
            p.Kind is "rect" or "table" or "rug" or "fireplace" or "bar" or "shelf"
                or "crate" or "crate-stack" or "stall" or "ledge";

        private static string PropDefaultColor(string kind) => kind switch
        {
            "bar" => "#6b4a2f",
            "table" => "#7a5a3a",
            "shelf" => "#5d4630",
            "crate" or "crate-stack" => "#8a6a42",
            "barrel" => "#75562f",
            "stall" => "#6e5138",
            "fireplace" => "#4a3a3a",
            "tree" => "#3f6b3a",
            "fountain" => "#4a6a8a",
            "lamp" => "#c9b26a",
            "rug" => "#5a3a4a",
            "ledge" => "#4a4a56",
            _ => "#5a5a68",
        };

        private GameObject MakeSprite(Sprite sprite, Vector2 unityPos, Vector2 size, Color color, float z)
        {
            var go = new GameObject("shape");
            go.transform.SetParent(transform, false);
            go.transform.localPosition = new Vector3(unityPos.x, unityPos.y, z);
            go.transform.localScale = Vector3.one;
            var sr = go.AddComponent<SpriteRenderer>();
            sr.sprite = sprite;
            sr.color = color;
            sr.sortingOrder = (int)(z * 10); // higher z draws on top
            // Scale so the quad matches `size` in world units (sprite pivots are centered).
            go.transform.localScale = new Vector3(size.x, size.y, 1f);
            return go;
        }

        private static void ClearChildren(Transform root)
        {
            for (int i = 0; i < root.childCount; i++)
                Object.Destroy(root.GetChild(i).gameObject);
        }
    }
}
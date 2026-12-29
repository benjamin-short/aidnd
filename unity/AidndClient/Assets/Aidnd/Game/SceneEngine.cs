using System;
using System.Collections.Generic;
using Aidnd.Client.Net;
using UnityEngine;

namespace Aidnd.Client.Game
{
    /// <summary>Pure playfield logic — the port of src/web/sceneEngine.ts.
    /// Collision, movement, camera and hotspot/exit queries. No rendering and
    /// no input here; PlayfieldView/PlayController drive this per frame.</summary>
    public static class SceneEngine
    {
        public const float PlayerRadius = 12f;
        public const float MoveSpeed = 221f; // world px per second (+30%)
        public const float InteractReach = 1.6f; // how much past the radius the prompt/E-key reaches
        public const float DmRadius = 64f; // within this, the DM bubble/hint shows
        public const float CombatReachPx = 60f; // mirrors REACH_PX in the server combat

        /// <summary>Art-pixel grid — camera snaps to it so nothing shimmers.</summary>
        public const float Px = 2f;

        /// <summary>Props tall enough to climb (world px).</summary>
        public const float ClimbHeight = 36f;

        private static readonly HashSet<string> RectKinds = new()
        {
            "rect", "bar", "shelf", "stall", "fireplace", "crate", "crate-stack", "ledge",
        };

        public enum SolidKind { Rect, Circle }

        public struct Solid
        {
            public SolidKind Kind;
            public float X, Y, W, H, R;
        }

        public struct Climbable
        {
            public float X, Y, W, H;
        }

        /// <summary>Rect footprint of every climbable prop in the scene.</summary>
        public static List<Climbable> Climbables(SceneLayout layout)
        {
            var outList = new List<Climbable>();
            foreach (var p in layout.Props)
            {
                if ((p.Height ?? 0) >= ClimbHeight && (p.Kind == "crate-stack" || p.Kind == "ledge"))
                {
                    float w = p.W ?? 60, h = p.H ?? 28;
                    outList.Add(new Climbable { X = p.X - w / 2, Y = p.Y - h / 2, W = w, H = h });
                }
            }
            return outList;
        }

        /// <summary>Is (x, y) standing on a climbable? Used to draw the player elevated.</summary>
        public static bool OnClimbable(float x, float y, SceneLayout layout)
        {
            foreach (var c in Climbables(layout))
                if (x >= c.X && x <= c.X + c.W && y >= c.Y && y <= c.Y + c.H) return true;
            return false;
        }

        /// <summary>
        /// Attempt to mount a climbable from just outside its footprint.
        /// Returns the position on top of it, or null if there's nothing to climb.
        /// `reach` is how far beyond the edge the player may grab from.
        /// </summary>
        public static Vector2? TryClimb(Vector2 from, Vector2 dir, SceneLayout layout, float reach = 10f)
        {
            if (dir.x == 0 && dir.y == 0) return null;
            float len = Mathf.Max(Mathf.Sqrt(dir.x * dir.x + dir.y * dir.y), 1e-6f);
            float ux = dir.x / len, uy = dir.y / len;
            foreach (var c in Climbables(layout))
            {
                // Is the player within reach of this climbable's near edge, roughly facing it?
                float cx = Mathf.Max(c.X, Mathf.Min(from.x, c.X + c.W));
                float cy = Mathf.Max(c.Y, Mathf.Min(from.y, c.Y + c.H));
                float dist = Mathf.Sqrt((from.x - cx) * (from.x - cx) + (from.y - cy) * (from.y - cy));
                if (dist > reach + PlayerRadius) continue;
                // Must be moving toward it (or standing still against it).
                float dot = (cx - from.x) * ux + (cy - from.y) * uy;
                if (dot < -0.1f) continue;
                // Land on the near edge, nudged inside.
                return new Vector2(cx + ux * 4, cy + uy * 4);
            }
            return null;
        }

        /// <summary>Collision shapes for one prop, derived from its kind + dimensions.</summary>
        public static List<Solid> PropSolids(SceneProp prop)
        {
            var solids = new List<Solid>();
            if (prop.Solid == false) return solids;
            if (RectKinds.Contains(prop.Kind))
            {
                float w = prop.W ?? 40, h = prop.H ?? 40;
                solids.Add(new Solid { Kind = SolidKind.Rect, X = prop.X - w / 2, Y = prop.Y - h / 2, W = w, H = h });
            }
            else
            {
                solids.Add(new Solid { Kind = SolidKind.Circle, X = prop.X, Y = prop.Y, R = prop.R ?? 20f });
            }
            return solids;
        }

        public static List<Solid> BuildSolids(SceneLayout layout, bool climbing = false)
        {
            var solids = new List<Solid>();
            foreach (var w in layout.Walls)
                solids.Add(new Solid { Kind = SolidKind.Rect, X = w.X, Y = w.Y, W = w.W, H = w.H });
            foreach (var prop in layout.Props)
            {
                // Climbable props are not solid while the climber is on top of them.
                bool climbable = (prop.Height ?? 0) >= ClimbHeight &&
                    (prop.Kind == "crate-stack" || prop.Kind == "ledge");
                if (climbable && climbing) continue;
                solids.AddRange(PropSolids(prop));
            }
            return solids;
        }

        /// <summary>Is a player circle at (x, y) colliding with anything?</summary>
        public static bool Blocked(float x, float y, List<Solid> solids, SceneLayout layout)
        {
            float r = PlayerRadius;
            if (x < r || y < r || x > layout.Size.Width - r || y > layout.Size.Height - r) return true;
            foreach (var s in solids)
            {
                if (s.Kind == SolidKind.Rect)
                {
                    if (x > s.X - r && x < s.X + s.W + r && y > s.Y - r && y < s.Y + s.H + r) return true;
                }
                else
                {
                    float dx = x - s.X, dy = y - s.Y;
                    if (dx * dx + dy * dy < (s.R + r) * (s.R + r)) return true;
                }
            }
            return false;
        }

        /// <summary>
        /// Advance a position by (dx, dy) with axis-separated collision so the player
        /// slides along walls instead of sticking. Returns the new position.
        /// </summary>
        public static Vector2 MoveWithCollision(Vector2 from, float dx, float dy,
            List<Solid> solids, SceneLayout layout)
        {
            float x = from.x, y = from.y;
            if (dx != 0 && !Blocked(x + dx, y, solids, layout)) x += dx;
            if (dy != 0 && !Blocked(x, y + dy, solids, layout)) y += dy;
            // Safety clamp (walls should already handle this)
            x = Mathf.Max(PlayerRadius, Mathf.Min(layout.Size.Width - PlayerRadius, x));
            y = Mathf.Max(PlayerRadius, Mathf.Min(layout.Size.Height - PlayerRadius, y));
            return new Vector2(x, y);
        }

        public static Size2 ViewportSize(SceneLayout layout) => layout.Viewport != null
            ? layout.Viewport
            : new Size2 { Width = 800, Height = 520 };

        /// <summary>Camera top-left so the player stays centered, clamped to world bounds.
        /// Snapped to the art-pixel grid so terrain/sprites never shimmer while scrolling.</summary>
        public static Vector2 CameraFor(Vector2 pos, SceneLayout layout)
        {
            var vp = ViewportSize(layout);
            // JS Math.round is half-up (not banker's like C# Round) — keep parity.
            float ClampSnap(float v, float max) =>
                Mathf.Max(0, Mathf.Min(max, Mathf.Floor(v / Px + 0.5f) * Px));
            return new Vector2(
                ClampSnap(pos.x - vp.Width / 2, layout.Size.Width - vp.Width),
                ClampSnap(pos.y - vp.Height / 2, layout.Size.Height - vp.Height));
        }

        public static float HotspotRadius(SceneHotspot h) => h.Radius ?? 40f;

        /// <summary>Nearest hotspot within reach of the player, if any.</summary>
        public static SceneHotspot NearestHotspot(Vector2 pos, List<SceneHotspot> hotspots,
            float withinReach = InteractReach)
        {
            SceneHotspot best = null;
            float bestDist = float.MaxValue;
            foreach (var h in hotspots)
            {
                float dx = h.X - pos.x, dy = h.Y - pos.y;
                float d = Mathf.Sqrt(dx * dx + dy * dy);
                if (d <= HotspotRadius(h) * withinReach && d < bestDist)
                {
                    best = h;
                    bestDist = d;
                }
            }
            return best;
        }

        /// <summary>Which exit (if any) does the player overlap?</summary>
        public static SceneExit ExitAt(Vector2 pos, List<SceneExit> exits)
        {
            float r = PlayerRadius;
            foreach (var e in exits)
            {
                if (pos.x > e.X - r && pos.x < e.X + e.W + r && pos.y > e.Y - r && pos.y < e.Y + e.H + r)
                    return e;
            }
            return null;
        }

        public static Vector2 SpawnPoint(SceneLayout layout) => layout.Spawn != null
            ? new Vector2(layout.Spawn.X, layout.Spawn.Y)
            : new Vector2(layout.Size.Width / 2, layout.Size.Height / 2);

        /// <summary>
        /// Find a walkable point near `wanted` — searches outward in a spiral
        /// until a spot clears every solid.
        /// </summary>
        public static Vector2 FindWalkablePoint(Vector2 wanted, List<Solid> solids, SceneLayout layout)
        {
            float r = PlayerRadius;
            float ClampX(float x) => Mathf.Max(r + 2, Mathf.Min(layout.Size.Width - r - 2, x));
            float ClampY(float y) => Mathf.Max(r + 2, Mathf.Min(layout.Size.Height - r - 2, y));
            var start = new Vector2(ClampX(wanted.x), ClampY(wanted.y));
            if (!Blocked(start.x, start.y, solids, layout)) return start;

            float maxDim = Mathf.Max(layout.Size.Width, layout.Size.Height);
            for (float radius = 6; radius <= maxDim; radius += 6)
            {
                for (int a = 0; a < 16; a++)
                {
                    float angle = (a / 16f) * Mathf.PI * 2;
                    float x = ClampX(start.x + Mathf.Cos(angle) * radius);
                    float y = ClampY(start.y + Mathf.Sin(angle) * radius);
                    if (!Blocked(x, y, solids, layout)) return new Vector2(x, y);
                }
            }
            return new Vector2(layout.Size.Width / 2, layout.Size.Height / 2);
        }

        /// <summary>
        /// Point just inside the exit that leads to `fromScene` — where the player
        /// arrives after travelling there. Null when the scene has no matching exit.
        /// </summary>
        public static Vector2? ArrivalPoint(SceneLayout layout, string fromScene)
        {
            if (string.IsNullOrEmpty(fromScene)) return null;
            SceneExit exit = null;
            foreach (var e in layout.Exits) if (e.To == fromScene) { exit = e; break; }
            if (exit == null) return null;
            string edge = ExitEdge(exit, layout);
            float r = PlayerRadius;
            if (edge == "top") return new Vector2(exit.X + exit.W / 2, exit.Y + exit.H + r + 4);
            if (edge == "bottom") return new Vector2(exit.X + exit.W / 2, exit.Y - r - 4);
            if (edge == "left") return new Vector2(exit.X + exit.W + r + 4, exit.Y + exit.H / 2);
            return new Vector2(exit.X - r - 4, exit.Y + exit.H / 2);
        }

        private static string ExitEdge(SceneExit e, SceneLayout layout)
        {
            float dTop = e.Y;
            float dBottom = layout.Size.Height - (e.Y + e.H);
            float dLeft = e.X;
            float dRight = layout.Size.Width - (e.X + e.W);
            float m = Mathf.Min(Mathf.Min(dTop, dBottom), Mathf.Min(dLeft, dRight));
            if (m == dTop) return "top";
            if (m == dBottom) return "bottom";
            if (m == dLeft) return "left";
            return "right";
        }

        /// <summary>
        /// Point just outside a hotspot's edge, toward the player — where to walk to.
        /// Backs off along the player-to-target line until the point is walkable.
        /// </summary>
        public static Vector2 ApproachPoint(Vector2 pos, SceneHotspot h,
            List<Solid> solids = null, SceneLayout layout = null)
        {
            float dx = h.X - pos.x, dy = h.Y - pos.y;
            float d = Mathf.Max(Mathf.Sqrt(dx * dx + dy * dy), 1e-6f);
            float reach = Mathf.Max(0, HotspotRadius(h) * 0.6f);
            var desired = new Vector2(h.X - (dx / d) * reach, h.Y - (dy / d) * reach);
            if (layout == null) return desired;
            // Back off along the player-to-target line until the point is walkable. The
            // last walkable point wins, so the player ends up as close as the obstacles allow.
            Vector2? best = null;
            for (int i = 0; i <= 40; i++)
            {
                float t = i / 40f;
                float x = pos.x + (desired.x - pos.x) * t;
                float y = pos.y + (desired.y - pos.y) * t;
                if (Blocked(x, y, solids, layout)) continue;
                best = new Vector2(x, y);
                if (i == 40) break;
            }
            return best ?? pos;
        }
    }
}
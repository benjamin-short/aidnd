using System;
using System.Collections.Generic;
using System.Linq;
using Aidnd.Client;
using UnityEditor;
using UnityEngine;

namespace Aidnd.Editor
{
    public sealed partial class WorldBuilderWindow
    {
        // Phaser canvas logical size — MapBuilderCanvas.tsx lines 6-9.
        private const float CW = 960f, CH = 560f;
        private const float PAD_X = 125f, PAD_Y = 86f;

        // drag state
        private string _dragId;
        private Vector2 _dragStart;
        private bool _dragMoved;

        private void DrawMapCenterPane(AdminMap map, float paneH, float centerW)
        {
            centerScroll = EditorGUILayout.BeginScrollView(centerScroll, false, false,
                GUILayout.Width(centerW), GUILayout.Height(paneH));
            DrawMapCenterContent(map, paneH, centerW);
            EditorGUILayout.EndScrollView();
        }

        private Vector2 centerScroll;

        private void DrawMapCenterContent(AdminMap map, float paneH, float centerW)
        {
            if (map == null)
            {
                EditorGUILayout.LabelField("No maps for this adventure yet — create one with “+ New map”.",
                    EditorStyles.wordWrappedMiniLabel);
                return;
            }

            using (new EditorGUILayout.HorizontalScope())
            {
                var hubName = map.Locations?.FirstOrDefault((l) => l.Id == map.Hub)?.Name ?? "none";
                GUILayout.Label(new GUIContent($"{map.Name} · {map.Type} · hub: {hubName}"),
                    EditorStyles.miniBoldLabel);
                GUILayout.FlexibleSpace();

                var advOptions = _adventures.Select((a) => a.Id).ToList();
                if (advOptions.Count > 0)
                {
                    string current = MapAdventure(map);
                    int ai = Mathf.Max(0, advOptions.IndexOf(current));
                    int next = EditorGUILayout.Popup(ai, advOptions.ToArray(), GUILayout.Width(120));
                    if (advOptions[next] != current && advOptions[next] != map.Adventure)
                    {
                        var m = CloneMap(map);
                        m.Adventure = advOptions[next];
                        UpdateMapPersisted(m);
                    }
                }
                if (GUILayout.Button("+ Room", GUILayout.Width(70))) AddLocation(map, "room");
                if (GUILayout.Button("+ Area", GUILayout.Width(70))) AddLocation(map, "area");
                GUI.color = new Color(1f, 0.6f, 0.6f);
                if (GUILayout.Button("Delete map", GUILayout.Width(85))) DeleteMap(map);
                GUI.color = Color.white;
            }

            var levels = MapLevels(map);
            if (levels.Count > 1)
            {
                using (new EditorGUILayout.HorizontalScope())
                {
                    foreach (var lvl in levels)
                    {
                        string label = lvl == 0 ? "Ground Floor" : lvl < 0 ? $"Basement (B{-lvl})" : $"Floor L{lvl}";
                        var style = _activeLevel == lvl ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                        if (GUILayout.Button(label, style, GUILayout.Width(110))) _activeLevel = lvl;
                    }
                    GUILayout.FlexibleSpace();
                }
            }
            if (levels.Count > 0 && !levels.Contains(_activeLevel)) _activeLevel = 0;

            DrawMapCanvas(map, paneH, centerW);
            EditorGUILayout.LabelField("Drag rooms to position them · click a room to edit it · ★ marks the hub",
                EditorStyles.miniLabel);
        }

        // ------------------------------------------------------------------
        // canvas
        // ------------------------------------------------------------------
        private static Vector2 ToPx(float x, float y) =>
            new Vector2(PAD_X + x * (CW - 2 * PAD_X), PAD_Y + y * (CH - 2 * PAD_Y));

        private static Vector2 ToNorm(Vector2 px) => new Vector2(
            Mathf.Clamp01((px.x - PAD_X) / (CW - 2 * PAD_X)),
            Mathf.Clamp01((px.y - PAD_Y) / (CH - 2 * PAD_Y)));

        private void DrawMapCanvas(AdminMap map, float paneH, float centerW)
        {
            // Panes size to their content's preferred width in this IMGUI
            // build (Width options on scrollviews are ignored), so the canvas
            // carries the center column's width as its preferred width.
            Rect area = GUILayoutUtility.GetRect(centerW, Mathf.Max(40, paneH - 76),
                GUILayout.MaxHeight(CH));
            if (area.width < 10 || area.height < 10) return;
            // Phaser backgroundColor "#141a18"
            DrawRect(area.x, area.y, area.width, area.height, Hex("141a18"));

            float s = Mathf.Min(area.width / CW, area.height / CH);
            var inner = new Rect(
                area.x + (area.width - CW * s) * 0.5f,
                area.y + (area.height - CH * s) * 0.5f,
                CW * s, CH * s);

            // events are hit-tested in logical (960x560) space
            Event e = Event.current;
            Vector2 logical = (e.mousePosition - inner.position) / s;
            bool inCanvas = inner.Contains(e.mousePosition);

            var locations = (map.Locations ?? new List<AdminLocation>())
                .Where((l) => (l.Level ?? 0) == _activeLevel)
                .ToList();

            GUI.BeginGroup(inner);
            GUIUtility.ScaleAroundPivot(new Vector2(s, s), Vector2.zero);
            try
            {
                DrawCanvasBackground(map, locations);
                DrawCanvasRoads(locations);
                var rects = DrawCanvasRooms(map, locations);
                HandleCanvasInput(e, logical, inCanvas, map, rects);
            }
            finally
            {
                GUI.EndGroup();
            }
        }

        private void DrawCanvasBackground(AdminMap map, List<AdminLocation> locations)
        {
            // cobblestone ground
            DrawRect(0, 0, CW, CH, Hex("1b211c"));
            var cobble = Hex("212822");
            for (float gy = 0; gy < CH; gy += 28)
            {
                float off = ((int)(gy / 28)) % 2 == 0 ? 0 : 14;
                for (float gx = 0; gx < CW; gx += 28)
                    DrawRect(gx + off, gy, 24, 24, cobble);
            }

            // harbor water band on ground floor if city/port
            var port = locations.FirstOrDefault((l) => l.Type == "port");
            if (_activeLevel == 0 && (map.Type == "city" || port != null))
            {
                float waterY = port != null ? ToPx(port.X, port.Y).y - 24 : CH * 0.72f;
                DrawRect(0, waterY, CW, CH - waterY, Hex("132c3d"));
                DrawRect(0, waterY - 4, CW, 6, Hex("5b5446"));
            }
        }

        private void DrawCanvasRoads(List<AdminLocation> locations)
        {
            var byId = locations.ToDictionary((l) => l.Id);
            foreach (var loc in locations)
            {
                foreach (var targetId in loc.Links ?? new List<string>())
                {
                    if (!byId.TryGetValue(targetId, out var target)) continue;
                    if (string.CompareOrdinal(loc.Id, targetId) > 0) continue; // draw each pair once
                    Vector2 a = ToPx(loc.X, loc.Y);
                    Vector2 b = ToPx(target.X, target.Y);
                    bool boardwalk = loc.Type == "port" || target.Type == "port";
                    DrawLine(a, b, 22, Hex("101312"), 0.9f);
                    DrawLine(a, b, 16, Hex(boardwalk ? "5d432c" : "444038"), 1f);
                    DrawLine(a, b, 2, Hex(boardwalk ? "3b2819" : "7a7363"), 0.4f);
                }
            }
        }

        /// <summary>Draws rooms (base first, stacked on top) and returns their
        /// hit rects in logical coordinates, in draw order.</summary>
        private List<KeyValuePair<AdminLocation, Rect>> DrawCanvasRooms(AdminMap map, List<AdminLocation> locations)
        {
            var rects = new List<KeyValuePair<AdminLocation, Rect>>();
            var allById = (map.Locations ?? new List<AdminLocation>()).ToDictionary((l) => l.Id);
            var sorted = locations
                .OrderBy((l) => string.IsNullOrEmpty(l.StackWith) ? 0 : 1)
                .ToList();

            float scale = _activeLevel < 0 ? 1.45f : 0.76f;
            foreach (var loc in sorted)
            {
                AdminLocation stackParent = null;
                if (!string.IsNullOrEmpty(loc.StackWith)) allById.TryGetValue(loc.StackWith, out stackParent);
                Vector2 pos = stackParent != null ? ToPx(stackParent.X, stackParent.Y) : ToPx(loc.X, loc.Y);

                float rw = Mathf.Max(88, (loc.W ?? 0.2f) * (CW - 2 * PAD_X) * scale);
                float rh = Mathf.Max(58, (loc.H ?? 0.14f) * (CH - 2 * PAD_Y) * scale);
                bool isHub = loc.Hub;
                bool isSelected = loc.Id == (_selectionKind == "location" ? _selectionId : null);

                var rect = new Rect(pos.x - rw / 2, pos.y - rh / 2, rw, rh);
                // shadow
                DrawRect(rect.x + 4, rect.y + 5, rw, rh, new Color(0.02f, 0.027f, 0.035f, 0.65f));
                // fill (flat — the Phaser mini-scene preview needs the U5 scene
                // renderer's shared look; flat matches the no-layout branch)
                DrawRect(rect.x, rect.y, rw, rh, Hex(isHub ? "4f3e22" : "28362d"));
                // border
                DrawBorder(rect, isSelected ? 3 : isHub ? 2 : 1.5f,
                    Hex(isSelected ? "f5ecd8" : isHub ? "d6ad58" : "8fa395"), isSelected ? 1f : 0.85f);

                // label below the room
                string badge = isHub ? "★ " : loc.Level.HasValue && loc.Level < 0 ? $"B{-loc.Level} · " : "";
                var labelStyle = new GUIStyle(EditorStyles.miniLabel)
                {
                    alignment = TextAnchor.MiddleCenter,
                    normal = { textColor = Hex("f0e8d8") },
                    padding = new RectOffset(6, 6, 2, 2),
                };
                var bg = new GUIStyle();
                bg.normal.background = PixelTex(new Color(0.047f, 0.059f, 0.071f, 0.85f));
                bg.padding = new RectOffset(6, 6, 2, 2);
                GUI.Label(new Rect(pos.x - rw, rect.yMax + 4, rw * 2, 20), badge + loc.Name,
                    new GUIStyle(labelStyle) { normal = { background = bg.normal.background } });

                rects.Add(new KeyValuePair<AdminLocation, Rect>(loc, rect));
            }
            return rects;
        }

        private void HandleCanvasInput(Event e, Vector2 logical, bool inCanvas, AdminMap map,
            List<KeyValuePair<AdminLocation, Rect>> rects)
        {
            if (e.type == EventType.MouseDown && e.button == 0 && inCanvas)
            {
                // stacked rooms draw last → hit-test in reverse
                for (int i = rects.Count - 1; i >= 0; i--)
                {
                    if (rects[i].Value.Contains(logical))
                    {
                        _dragId = rects[i].Key.Id;
                        _dragStart = logical;
                        _dragMoved = false;
                        _selectionKind = "location";
                        _selectionId = _dragId;
                        e.Use();
                        Repaint();
                        return;
                    }
                }
                _selectionKind = null;
                _selectionId = null;
                e.Use();
                Repaint();
            }
            else if (e.type == EventType.MouseDrag && _dragId != null)
            {
                if (Vector2.Distance(logical, _dragStart) >= 6) _dragMoved = true;
                if (_dragMoved)
                {
                    var n = ToNorm(logical);
                    var m = SelectedMap;
                    var loc = m?.Locations?.FirstOrDefault((l) => l.Id == _dragId);
                    if (loc != null) { loc.X = n.x; loc.Y = n.y; } // optimistic, like the drag handler
                }
                e.Use();
                Repaint();
            }
            else if (e.type == EventType.MouseUp && _dragId != null)
            {
                if (_dragMoved)
                {
                    var n = ToNorm(logical);
                    MoveLocation(_dragId, n.x, n.y); // dragend → persist
                }
                _dragId = null;
                e.Use();
                Repaint();
            }
        }

        // ------------------------------------------------------------------
        // IMGUI primitives
        // ------------------------------------------------------------------
        private static Color Hex(string rgb)
        {
            int v = int.Parse(rgb, System.Globalization.NumberStyles.HexNumber);
            return new Color(((v >> 16) & 0xFF) / 255f, ((v >> 8) & 0xFF) / 255f, (v & 0xFF) / 255f, 1f);
        }

        private static void DrawRect(float x, float y, float w, float h, Color color)
        {
            var old = GUI.color;
            GUI.color = color;
            GUI.DrawTexture(new Rect(x, y, w, h), WhiteTex());
            GUI.color = old;
        }

        private static void DrawBorder(Rect rect, float width, Color color, float alpha)
        {
            // GL quads (axis-aligned strips) so thickness follows the group scale
            var c = new Color(color.r, color.g, color.b, alpha);
            GL.Begin(GL.QUADS);
            GL.Color(c);
            // top / bottom
            GL.Vertex(new Vector3(rect.xMin, rect.yMin, 0));
            GL.Vertex(new Vector3(rect.xMax, rect.yMin, 0));
            GL.Vertex(new Vector3(rect.xMax, rect.yMin + width, 0));
            GL.Vertex(new Vector3(rect.xMin, rect.yMin + width, 0));
            GL.Vertex(new Vector3(rect.xMin, rect.yMax - width, 0));
            GL.Vertex(new Vector3(rect.xMax, rect.yMax - width, 0));
            GL.Vertex(new Vector3(rect.xMax, rect.yMax, 0));
            GL.Vertex(new Vector3(rect.xMin, rect.yMax, 0));
            // left / right
            GL.Vertex(new Vector3(rect.xMin, rect.yMin, 0));
            GL.Vertex(new Vector3(rect.xMin + width, rect.yMin, 0));
            GL.Vertex(new Vector3(rect.xMin + width, rect.yMax, 0));
            GL.Vertex(new Vector3(rect.xMin, rect.yMax, 0));
            GL.Vertex(new Vector3(rect.xMax - width, rect.yMin, 0));
            GL.Vertex(new Vector3(rect.xMax, rect.yMin, 0));
            GL.Vertex(new Vector3(rect.xMax, rect.yMax, 0));
            GL.Vertex(new Vector3(rect.xMax - width, rect.yMax, 0));
            GL.End();
        }

        private static void DrawLine(Vector2 a, Vector2 b, float width, Color color, float alpha)
        {
            // GL quad instead of Handles.DrawLine — width is in logical px and
            // must follow the canvas group's scale.
            Vector2 dir = b - a;
            float len = dir.magnitude;
            if (len < 0.001f) return;
            Vector2 perp = new Vector2(-dir.y, dir.x) / len * (width * 0.5f);
            GL.Begin(GL.QUADS);
            GL.Color(new Color(color.r, color.g, color.b, alpha));
            GL.Vertex(a + perp);
            GL.Vertex(b + perp);
            GL.Vertex(b - perp);
            GL.Vertex(a - perp);
            GL.End();
        }

        private static Texture2D _whiteTex;
        private static Texture2D WhiteTex()
        {
            if (_whiteTex == null)
            {
                _whiteTex = new Texture2D(1, 1, TextureFormat.RGBA32, false);
                _whiteTex.SetPixel(0, 0, Color.white);
                _whiteTex.Apply();
                _whiteTex.hideFlags = HideFlags.DontSave;
                _whiteTex.name = "AidndEditorWhite";
            }
            return _whiteTex;
        }

        private static readonly Dictionary<int, Texture2D> PixelCache = new Dictionary<int, Texture2D>();
        private static Texture2D PixelTex(Color color)
        {
            int key = (int)(color.a * 255) << 24 ^ (int)(color.r * 255) << 16 ^ (int)(color.g * 255) << 8 ^ (int)(color.b * 255);
            if (!PixelCache.TryGetValue(key, out var tex))
            {
                tex = new Texture2D(1, 1, TextureFormat.RGBA32, false);
                tex.SetPixel(0, 0, color);
                tex.Apply();
                tex.hideFlags = HideFlags.DontSave;
                tex.name = "AidndEditorPixel";
                PixelCache[key] = tex;
            }
            return tex;
        }
    }
}
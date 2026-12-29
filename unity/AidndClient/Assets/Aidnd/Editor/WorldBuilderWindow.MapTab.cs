using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Aidnd.Client;
using UnityEditor;
using UnityEngine;

namespace Aidnd.Editor
{
    public sealed partial class WorldBuilderWindow
    {
        // --- map tab state (mirrors MapBuilder.tsx selection/draft model) ---
        private string _selectedMapId;
        private string _selectionKind; // "location" | "scene" | null
        private string _selectionId;
        private string _lastSelKind = "\u0000";
        private string _lastSelId = "\u0000";
        private int _activeLevel;

        private LocationDraft _locDraft;
        private SceneDraft _sceneDraft;
        private bool _showNewMapForm;
        private string _newMapName = "";
        private string _newMapType = "city";

        private static readonly string[] LocationTypes =
            { "room", "area", "tavern", "inn", "plaza", "port", "cave", "dungeon", "field", "wilderness", "region" };
        private static readonly string[] SceneTypes = { "scene", "moment", "beat", "event" };
        private static readonly string[] MapTypes = { "city", "region", "realm", "dungeon" };

        private static readonly System.Random Rng = new System.Random();

        private class LocationDraft
        {
            public string Id, Name, Type, Description, Notes, StackWith;
            public string X = "0.5", Y = "0.5", W = "0.2", H = "0.14", Level = "";
        }

        private class SceneDraft
        {
            public string Id, Name, Type, Location, Description, Importance;
            public string Order = "0";
        }

        private AdminMap SelectedMap =>
            VisibleMaps().FirstOrDefault((m) => m.Id == _selectedMapId) ?? VisibleMaps().FirstOrDefault();

        private List<AdminMap> VisibleMaps()
        {
            var list = _world?.Maps ?? new List<AdminMap>();
            var filtered = _adventureFilter == "all"
                ? list
                : list.Where((m) => MapAdventure(m) == _adventureFilter).ToList();
            return filtered
                .OrderBy((m) => MapAdventure(m), StringComparer.Ordinal)
                .ThenBy((m) => m.Name ?? "", StringComparer.Ordinal)
                .ToList();
        }

        /// <summary>mapAdventure — MapBuilder.tsx line 184: explicit field,
        /// then the aethrehaven special case, then world-name/scene match.</summary>
        private string MapAdventure(AdminMap m)
        {
            if (!string.IsNullOrEmpty(m.Adventure)) return m.Adventure;
            if (m.Id == "aethrehaven") return "murder";
            foreach (var a in _adventures)
            {
                if ((a.World ?? "").ToLowerInvariant() == (m.Name ?? "").ToLowerInvariant()) return a.Id;
                if (m.Locations != null && m.Locations.Any((l) => l.Id == a.Scene)) return a.Id;
            }
            return "murder";
        }

        private List<int> MapLevels(AdminMap map)
        {
            if (map == null) return new List<int> { 0 };
            var levels = (map.Locations ?? new List<AdminLocation>()).Select((l) => l.Level ?? 0).Distinct();
            return levels.OrderByDescending((l) => l).ToList();
        }

        // ------------------------------------------------------------------
        // tab layout — three fixed-width EditorGUILayout scopes (this Unity
        // builds: GUI.BeginGroup translates drawing but not the GUILayout
        // cursor, and flexible widths mis-distribute; explicit widths hold)
        // ------------------------------------------------------------------
        private void DrawMapTab()
        {
            var map = SelectedMap;
            SyncDrafts(map);

            float y = EditorGUILayout.GetControlRect(false, 0).yMax;
            float paneH = Mathf.Max(80, position.height - y - 10);
            const float leftW = 250f;
            // content-preferred sizing: the canvas's preferred width IS the
            // center pane's width; the right pane's form content lands ~250-300
            float centerW = Mathf.Max(200, position.width - 560);

            using (new EditorGUILayout.HorizontalScope())
            {
                DrawMapLeftPane(map, paneH);
                GUILayout.Space(4);
                DrawMapCenterPane(map, paneH, centerW);
                GUILayout.Space(4);
                DrawMapRightPane(map, paneH);
            }
        }

        /// <summary>Rebuild the draft when the selection changes — the
        /// useEffect on [selection.kind, selection.id] in MapBuilder.tsx.
        /// Self-healing: a missing draft rebuilds even when the selection
        /// looks unchanged (world can load after a selection is set).</summary>
        private void SyncDrafts(AdminMap map)
        {
            bool hasDraft = _selectionKind == "location" ? _locDraft != null
                : _selectionKind == "scene" ? _sceneDraft != null : true;
            if (_selectionKind == _lastSelKind && _selectionId == _lastSelId && hasDraft) return;
            _lastSelKind = _selectionKind;
            _lastSelId = _selectionId;
            _locDraft = null;
            _sceneDraft = null;
            if (_selectionKind == "location")
            {
                var loc = map?.Locations?.FirstOrDefault((l) => l.Id == _selectionId);
                if (loc != null)
                {
                    _locDraft = new LocationDraft
                    {
                        Id = loc.Id,
                        Name = loc.Name ?? "",
                        Type = loc.Type ?? "room",
                        Description = loc.Description ?? "",
                        Notes = loc.Notes ?? "",
                        StackWith = loc.StackWith ?? "",
                        X =Fmt(loc.X), Y = Fmt(loc.Y),
                        W = loc.W.HasValue ? Fmt(loc.W.Value) : "0.2",
                        H = loc.H.HasValue ? Fmt(loc.H.Value) : "0.14",
                        Level = loc.Level.HasValue ? loc.Level.Value.ToString() : "",
                    };
                }
            }
            else if (_selectionKind == "scene")
            {
                var sc = map?.Scenes?.FirstOrDefault((s) => s.Id == _selectionId);
                if (sc != null)
                {
                    _sceneDraft = new SceneDraft
                    {
                        Id = sc.Id,
                        Name = sc.Name ?? "",
                        Type = sc.Type ?? "scene",
                        Location = sc.Location ?? "",
                        Description = sc.Description ?? "",
                        Importance = sc.Importance ?? "",
                        Order = sc.Order.ToString(),
                    };
                }
            }
        }

        private static string Fmt(float v) => v.ToString("0.##", System.Globalization.CultureInfo.InvariantCulture);

        // ------------------------------------------------------------------
        // left pane: maps, rooms, scenes
        // ------------------------------------------------------------------
        private void DrawMapLeftPane(AdminMap map, float paneH)
        {
            scroll = EditorGUILayout.BeginScrollView(scroll, false, false,
                GUILayout.Width(250), GUILayout.Height(paneH));

                EditorGUILayout.LabelField("Maps", EditorStyles.boldLabel);
                foreach (var m in VisibleMaps())
                {
                    bool active = map != null && m.Id == map.Id;
                    var style = active ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                    var content = new GUIContent(m.Name,
                        $"{m.Locations?.Count ?? 0} locations · {m.Scenes?.Count ?? 0} scenes");
                    if (GUILayout.Button(content, style))
                    {
                        _selectedMapId = m.Id;
                        _selectionKind = null;
                        _selectionId = null;
                    }
                }
                if (GUILayout.Button("+ New map", EditorStyles.miniButton))
                {
                    _showNewMapForm = true;
                    _newMapName = "";
                    _newMapType = "city";
                }

                if (_showNewMapForm)
                {
                    using (new EditorGUILayout.VerticalScope(EditorStyles.helpBox))
                    {
                        _newMapName = EditorGUILayout.TextField("Name", _newMapName);
                        int ti = Mathf.Max(0, Array.IndexOf(MapTypes, _newMapType));
                        ti = EditorGUILayout.Popup("Type", ti, MapTypes);
                        _newMapType = MapTypes[ti];
                        using (new EditorGUILayout.HorizontalScope())
                        {
                            if (GUILayout.Button("Create map"))
                            {
                                var name = _newMapName.Trim();
                                if (!string.IsNullOrEmpty(name))
                                {
                                    _showNewMapForm = false;
                                    CreateMap(name, _newMapType);
                                }
                            }
                            if (GUILayout.Button("Cancel", GUILayout.Width(70))) _showNewMapForm = false;
                        }
                    }
                }

                EditorGUILayout.Space(8);
                EditorGUILayout.LabelField("Rooms", EditorStyles.boldLabel);
                foreach (var l in map?.Locations ?? new List<AdminLocation>())
                {
                    bool active = _selectionKind == "location" && _selectionId == l.Id;
                    var style = active ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                    string label = (l.Hub ? "★ " : "") + l.Name;
                    string sub = l.Type + (l.Level.HasValue && l.Level != 0 ? $" · level {l.Level}" : "");
                    if (GUILayout.Button($"{label} · {sub}", style))
                    {
                        _selectedMapId = map.Id;
                        _selectionKind = "location";
                        _selectionId = l.Id;
                    }
                }

                EditorGUILayout.Space(8);
                EditorGUILayout.LabelField("Scenes", EditorStyles.boldLabel);
                var scenes = (map?.Scenes ?? new List<AdminScene>())
                    .OrderBy((s) => s.Order).ToList();
                if (scenes.Count == 0)
                    EditorGUILayout.LabelField("No scenes yet — add one with “+ Scene”.", EditorStyles.wordWrappedMiniLabel);
                foreach (var s in scenes)
                {
                    bool active = _selectionKind == "scene" && _selectionId == s.Id;
                    var style = active ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                    var locName = map?.Locations?.FirstOrDefault((l) => l.Id == s.Location)?.Name ?? s.Location;
                    if (GUILayout.Button($"{s.Name} · {locName}", style))
                    {
                        _selectionKind = "scene";
                        _selectionId = s.Id;
                    }
                }
                if (GUILayout.Button("+ Scene", EditorStyles.miniButton)) AddScene(map);

            EditorGUILayout.EndScrollView();
        }

        private Vector2 scroll;
    }
}
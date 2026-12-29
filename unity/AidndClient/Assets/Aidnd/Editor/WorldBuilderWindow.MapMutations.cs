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
        // ------------------------------------------------------------------
        // right pane: location form, scene form, or help
        // ------------------------------------------------------------------
        private void DrawMapRightPane(AdminMap map, float paneH)
        {
            scrollRight = EditorGUILayout.BeginScrollView(scrollRight, false, false,
                GUILayout.Width(300), GUILayout.Height(paneH));

            var loc = _selectionKind == "location" ? map?.Locations?.FirstOrDefault((l) => l.Id == _selectionId) : null;
            var scene = _selectionKind == "scene" ? map?.Scenes?.FirstOrDefault((s) => s.Id == _selectionId) : null;

            if (loc != null && _locDraft != null) DrawLocationForm(map, loc);
            else if (scene != null && _sceneDraft != null) DrawSceneForm(map, scene);
            else DrawMapHelp();

            EditorGUILayout.EndScrollView();
        }

        private Vector2 scrollRight;

        private void DrawLocationForm(AdminMap map, AdminLocation loc)
        {
            EditorGUILayout.LabelField("Location", EditorStyles.boldLabel);
            _locDraft.Name = TextField("Name", _locDraft.Name);
            int ti = Mathf.Max(0, Array.IndexOf(LocationTypes, _locDraft.Type));
            ti = EditorGUILayout.Popup("Type", ti, LocationTypes);
            _locDraft.Type = LocationTypes[ti];

            using (new EditorGUILayout.HorizontalScope())
            {
                _locDraft.X = TextField("X", _locDraft.X);
                _locDraft.Y = TextField("Y", _locDraft.Y);
            }
            using (new EditorGUILayout.HorizontalScope())
            {
                _locDraft.W = TextField("Map width", _locDraft.W);
                _locDraft.H = TextField("Map height", _locDraft.H);
            }

            using (new EditorGUILayout.HorizontalScope())
            {
                var others = (map.Locations ?? new List<AdminLocation>())
                    .Where((l) => l.Id != loc.Id).ToList();
                var stackOptions = new List<string> { "" };
                stackOptions.AddRange(others.Select((l) => l.Id));
                int si = Mathf.Max(0, stackOptions.IndexOf(_locDraft.StackWith ?? ""));
                si = EditorGUILayout.Popup("Stack on", si, stackOptions.ToArray(), GUILayout.Width(130));
                _locDraft.StackWith = stackOptions[si];
                _locDraft.Level = TextField("Level (−1 = B1)", _locDraft.Level);
            }

            _locDraft.Description = TextArea("Description", _locDraft.Description, 3);
            _locDraft.Notes = TextArea("Notes (admin only)", _locDraft.Notes, 2);

            using (new EditorGUILayout.HorizontalScope())
            {
                bool isHub = map.Hub == loc.Id;
                if (GUILayout.Button(isHub ? "★ Hub (click to clear)" : "Set as hub", EditorStyles.miniButton))
                    SetHub(isHub ? null : loc.Id);
                if (GUILayout.Button("Edit playfield…", EditorStyles.miniButton))
                    OpenSceneEditor(loc.Id, false);
            }
            using (new EditorGUILayout.HorizontalScope())
            {
                if (GUILayout.Button("▶ Test walk", EditorStyles.miniButton))
                    OpenSceneEditor(loc.Id, true);
                GUI.color = new Color(1f, 0.6f, 0.6f);
                if (GUILayout.Button("Delete", EditorStyles.miniButton)) DeleteLocation(map, loc.Id);
                GUI.color = Color.white;
            }
            if (GUILayout.Button("Save location")) SaveLocationDraft(map, loc);

            // Connections — toggleLink keeps both sides in sync (MapBuilder.tsx 412)
            EditorGUILayout.LabelField("Connections", EditorStyles.boldLabel);
            foreach (var other in (map.Locations ?? new List<AdminLocation>()).Where((l) => l.Id != loc.Id))
            {
                bool linked = loc.Links != null && loc.Links.Contains(other.Id);
                var style = linked ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                if (GUILayout.Button((linked ? "● " : "○ ") + other.Name, style))
                    ToggleLink(map, loc.Id, other.Id);
            }
        }

        private void DrawSceneForm(AdminMap map, AdminScene scene)
        {
            EditorGUILayout.LabelField("Scene", EditorStyles.boldLabel);
            _sceneDraft.Name = TextField("Name", _sceneDraft.Name);
            int ti = Mathf.Max(0, Array.IndexOf(SceneTypes, _sceneDraft.Type));
            ti = EditorGUILayout.Popup("Type", ti, SceneTypes);
            _sceneDraft.Type = SceneTypes[ti];

            var locIds = (map.Locations ?? new List<AdminLocation>()).Select((l) => l.Id).ToList();
            int li = Mathf.Max(0, locIds.IndexOf(_sceneDraft.Location));
            li = EditorGUILayout.Popup("Location", li, locIds.ToArray());
            if (locIds.Count > 0) _sceneDraft.Location = locIds[li];

            _sceneDraft.Order = TextField("Order", _sceneDraft.Order);
            _sceneDraft.Description = TextArea("Description", _sceneDraft.Description, 3);
            _sceneDraft.Importance = TextArea("Important (feeds the DM)", _sceneDraft.Importance, 4);

            using (new EditorGUILayout.HorizontalScope())
            {
                GUI.color = new Color(1f, 0.6f, 0.6f);
                if (GUILayout.Button("Delete scene", EditorStyles.miniButton)) DeleteScene(map, scene.Id);
                GUI.color = Color.white;
            }
            if (GUILayout.Button("Save scene")) SaveSceneDraft(map, scene);
        }

        private void DrawMapHelp()
        {
            EditorGUILayout.LabelField("Nothing selected", EditorStyles.boldLabel);
            EditorGUILayout.LabelField("Click a node on the canvas to edit a location, or a scene in the list.",
                EditorStyles.wordWrappedMiniLabel);
            EditorGUILayout.Space(8);
            EditorGUILayout.LabelField("How it works", EditorStyles.boldLabel);
            EditorGUILayout.LabelField("• Rooms & areas are places on the map.", EditorStyles.wordWrappedMiniLabel);
            EditorGUILayout.LabelField("• Scenes are moments — with an “Important” note that is injected into the DM context when the player is in that location.", EditorStyles.wordWrappedMiniLabel);
            EditorGUILayout.LabelField("• NPCs live in the NPC library and define what each character knows and doesn't know.", EditorStyles.wordWrappedMiniLabel);
        }

        private static string TextField(string label, string value) => EditorGUILayout.TextField(label, value ?? "");

        private static string TextArea(string label, string value, int lines) =>
            EditorGUILayout.TextArea(value ?? "", GUILayout.Height(lines * 16 + 6));

        // ------------------------------------------------------------------
        // scene editor overlay (SceneEditor.tsx — full editor in milestone C)
        // ------------------------------------------------------------------
        private void OpenSceneEditor(string locationId, bool playMode)
        {
            _editingScene = new SceneEditorState { LocationId = locationId, PlayMode = playMode };
            Repaint();
        }

        private void DrawSceneEditorOverlay()
        {
            using (new EditorGUILayout.HorizontalScope())
            {
                if (GUILayout.Button($"← Back to map builder  (scene: {_editingScene.LocationId}{(_editingScene.PlayMode ? " · play test" : "")}",
                        EditorStyles.toolbarButton))
                {
                    _editingScene = null;
                    // the TS editor refreshes public layouts on close
                    Run(async () => _layouts = await SafeLayouts());
                }
            }
            if (_editingScene.PreselectKind != null)
                EditorGUILayout.HelpBox(
                    $"Preselect: place \"{_editingScene.PreselectLabel}\" ({_editingScene.PreselectKind} ref {_editingScene.PreselectRefId}) " +
                    "into this room via POST /api/admin/placement once the scene editor lands.", MessageType.Info);
            EditorGUILayout.HelpBox(
                "The grid-canvas scene editor (walls/props/hotspots/exits palette, doorway auto-carving, play-test) " +
                "lands in the next U5 milestone. The location already has a server-managed playfield — " +
                "GET /api/admin/scenes auto-creates it and syncs doors.", MessageType.Info);
        }

        private class SceneEditorState
        {
            public string LocationId;
            public bool PlayMode;
            // 📍 preselect (ScenePreselect in ScenePlacement.tsx): place this
            // library entry into the room once the scene editor lands
            public string PreselectKind;
            public string PreselectRefId;
            public string PreselectLabel;
        }

        // ------------------------------------------------------------------
        // mutations — every one goes through updateMap/persistMap semantics:
        // optimistic local update, then PUT, then replace with the server's map.
        // ------------------------------------------------------------------
        private AdminMap CloneMap(AdminMap m) => new AdminMap
        {
            Id = m.Id,
            Name = m.Name,
            Type = m.Type,
            Adventure = m.Adventure,
            Description = m.Description,
            Hub = m.Hub,
            Locations = (m.Locations ?? new List<AdminLocation>()).ToList(),
            Scenes = (m.Scenes ?? new List<AdminScene>()).ToList(),
        };

        private void ReplaceMapInWorld(AdminMap map)
        {
            if (_world?.Maps == null) return;
            for (int i = 0; i < _world.Maps.Count; i++)
                if (_world.Maps[i].Id == map.Id) { _world.Maps[i] = map; return; }
            _world.Maps.Add(map);
        }

        /// <summary>updateMap + persistMap — optimistic replace, PUT, replace
        /// with the saved map; on error, surface it and reload (TS line 280).</summary>
        private void UpdateMapPersisted(AdminMap next)
        {
            ReplaceMapInWorld(next);
            Run(async () =>
            {
                var saved = await _api.SaveAdminMap(next.Id, next).ConfigureAwait(false);
                if (saved?.Map != null) ReplaceMapInWorld(saved.Map);
            });
        }

        private void CreateMap(string name, string type)
        {
            string adventure = _adventureFilter != "all" ? _adventureFilter
                : _adventures.FirstOrDefault()?.Id;
            Run(async () =>
            {
                var resp = await _api.CreateAdminMap(new { name, type, adventure }).ConfigureAwait(false);
                if (resp?.Map != null)
                {
                    _world?.Maps?.Add(resp.Map);
                    _selectedMapId = resp.Map.Id;
                    _selectionKind = null;
                    _selectionId = null;
                }
            }, "Creating…");
        }

        private void DeleteMap(AdminMap map)
        {
            if (!EditorUtility.DisplayDialog("Delete map",
                    $"Delete map \"{map.Id}\" and all of its locations and scenes?", "Delete", "Cancel"))
                return;
            Run(async () =>
            {
                await _api.DeleteAdminMap(map.Id).ConfigureAwait(false);
                _world?.Maps?.RemoveAll((m) => m.Id == map.Id);
                if (_selectedMapId == map.Id) _selectedMapId = null;
                _selectionKind = null;
                _selectionId = null;
            });
        }

        private void AddLocation(AdminMap map, string type)
        {
            var id = $"{Slugify(type)}-{Guid.NewGuid().ToString("N").Substring(0, 4)}";
            var loc = new AdminLocation
            {
                Id = id,
                Name = $"New {type}",
                Type = type,
                Hub = false,
                X = 0.2f + (float)Rng.NextDouble() * 0.6f,
                Y = 0.2f + (float)Rng.NextDouble() * 0.6f,
                Description = "",
                Links = new List<string>(),
            };
            var next = CloneMap(map);
            next.Locations.Add(loc);
            UpdateMapPersisted(next);
            _selectionKind = "location";
            _selectionId = id;
        }

        private void AddScene(AdminMap map)
        {
            if (map == null || map.Locations == null || map.Locations.Count == 0)
            {
                _error = "Add at least one room or area before adding a scene.";
                Repaint();
                return;
            }
            var id = $"scene-{Guid.NewGuid().ToString("N").Substring(0, 4)}";
            var locId = _selectionKind == "location" ? _selectionId : map.Locations[0].Id;
            var scene = new AdminScene
            {
                Id = id,
                Location = locId,
                Name = "New scene",
                Type = "scene",
                Description = "",
                Importance = "",
                Order = (map.Scenes?.Count ?? 0) + 1,
            };
            var next = CloneMap(map);
            next.Scenes.Add(scene);
            UpdateMapPersisted(next);
            _selectionKind = "scene";
            _selectionId = id;
        }

        private void DeleteLocation(AdminMap map, string id)
        {
            if (!EditorUtility.DisplayDialog("Delete location",
                    "Delete this location? Linked scenes and connections will also be removed.", "Delete", "Cancel"))
                return;
            var next = CloneMap(map);
            if (next.Hub == id) next.Hub = null;
            next.Locations.RemoveAll((l) => l.Id == id);
            foreach (var l in next.Locations) l.Links?.RemoveAll((link) => link == id);
            next.Scenes.RemoveAll((s) => s.Location == id);
            UpdateMapPersisted(next);
            _selectionKind = null;
            _selectionId = null;
        }

        private void DeleteScene(AdminMap map, string id)
        {
            if (!EditorUtility.DisplayDialog("Delete scene", "Delete this scene?", "Delete", "Cancel"))
                return;
            var next = CloneMap(map);
            next.Scenes.RemoveAll((s) => s.Id == id);
            UpdateMapPersisted(next);
            _selectionKind = null;
            _selectionId = null;
        }

        private void MoveLocation(string id, float x, float y)
        {
            var map = SelectedMap;
            if (map == null) return;
            var next = CloneMap(map);
            foreach (var l in next.Locations)
                if (l.Id == id) { l.X = x; l.Y = y; }
            UpdateMapPersisted(next);
        }

        private void SetHub(string locationId)
        {
            var map = SelectedMap;
            if (map == null) return;
            var next = CloneMap(map);
            next.Hub = locationId;
            foreach (var l in next.Locations) l.Hub = l.Id == locationId;
            UpdateMapPersisted(next);
        }

        private void ToggleLink(AdminMap map, string locationId, string targetId)
        {
            var next = CloneMap(map);
            foreach (var l in next.Locations)
            {
                if (l.Id == locationId)
                {
                    l.Links = l.Links ?? new List<string>();
                    if (l.Links.Contains(targetId)) l.Links.Remove(targetId);
                    else l.Links.Add(targetId);
                }
                else if (l.Id == targetId)
                {
                    l.Links = l.Links ?? new List<string>();
                    if (l.Links.Contains(locationId)) l.Links.Remove(locationId);
                    else l.Links.Add(locationId);
                }
            }
            UpdateMapPersisted(next);
        }

        private static float ParseClamped(string s, float fallback, float min, float max)
        {
            float v = fallback;
            if (!float.TryParse(s, System.Globalization.NumberStyles.Float,
                    System.Globalization.CultureInfo.InvariantCulture, out v)) v = fallback;
            return Mathf.Clamp(v, min, max);
        }

        private void SaveLocationDraft(AdminMap map, AdminLocation loc)
        {
            var next = CloneMap(map);
            for (int i = 0; i < next.Locations.Count; i++)
            {
                if (next.Locations[i].Id != loc.Id) continue;
                var l = next.Locations[i];
                l.Name = string.IsNullOrEmpty(_locDraft.Name) ? l.Name : _locDraft.Name;
                l.Type = string.IsNullOrEmpty(_locDraft.Type) ? l.Type : _locDraft.Type;
                l.Description = _locDraft.Description ?? "";
                l.Notes = string.IsNullOrEmpty(_locDraft.Notes) ? null : _locDraft.Notes;
                l.X = ParseClamped(_locDraft.X, l.X, 0f, 1f);
                l.Y = ParseClamped(_locDraft.Y, l.Y, 0f, 1f);
                l.W = ParseClamped(_locDraft.W, l.W ?? 0.2f, 0.05f, 1f);
                l.H = ParseClamped(_locDraft.H, l.H ?? 0.14f, 0.05f, 1f);
                l.StackWith = string.IsNullOrEmpty(_locDraft.StackWith) ? null : _locDraft.StackWith;
                l.Level = string.IsNullOrEmpty(_locDraft.Level) ? (int?)null : (int)ParseClamped(_locDraft.Level, l.Level ?? 0, int.MinValue, int.MaxValue);
                next.Locations[i] = l;
            }
            UpdateMapPersisted(next);
            _locDraft = null; // TS: setDraft(null) — selection stays, re-click reopens
        }

        private void SaveSceneDraft(AdminMap map, AdminScene scene)
        {
            var next = CloneMap(map);
            foreach (var s in next.Scenes)
            {
                if (s.Id != scene.Id) continue;
                s.Name = string.IsNullOrEmpty(_sceneDraft.Name) ? s.Name : _sceneDraft.Name;
                s.Type = string.IsNullOrEmpty(_sceneDraft.Type) ? s.Type : _sceneDraft.Type;
                if (!string.IsNullOrEmpty(_sceneDraft.Location)) s.Location = _sceneDraft.Location;
                s.Description = _sceneDraft.Description ?? "";
                s.Importance = _sceneDraft.Importance ?? "";
                s.Order = int.TryParse(_sceneDraft.Order, out var o) ? o : 0;
            }
            UpdateMapPersisted(next);
            _sceneDraft = null; // TS: setDraft(null) — selection stays, re-click reopens
        }
    }
}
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
        // shared library state — MapBuilder.tsx selection ids + drafts
        // ------------------------------------------------------------------
        private string _selNpcId;
        private string _selMonsterId;
        private string _selClueId;

        private NpcDraft _npcDraft;
        private string _lastNpcId = "\u0000";
        private MonsterDraft _monsterDraft;
        private string _lastMonsterId = "\u0000";
        private ClueDraft _clueDraft;
        private string _lastClueId = "\u0000";

        private class NpcDraft
        {
            public string Id, Name, Type, Adventure, Location, Disposition, Description, KnowsText, DoesNotKnowText, Notes;
        }

        private class MonsterDraft
        {
            public string Id, Name;
            public string Hp = "0", Ac = "0", AttackBonus = "0", DexMod = "0", DiceN = "1", DiceSides = "6", Xp = "0";
            public string DamageType = "slashing", Notes = "";
        }

        private class ClueDraft
        {
            public string Id, MysteryId, Name, Location, Description, TagsText;
        }

        /// <summary>All locations across maps, with their map name — the
        /// TS editor's allLocations (location pickers, clue/monster places).</summary>
        private List<(AdminLocation loc, string mapName)> AllLocations()
        {
            var outv = new List<(AdminLocation, string)>();
            foreach (var m in _world?.Maps ?? new List<AdminMap>())
                foreach (var l in m.Locations ?? new List<AdminLocation>())
                    outv.Add((l, m.Name));
            return outv;
        }

        /// <summary>npcAdventure — explicit field, else the location's map
        /// adventure, else "unassigned" (MapBuilder.tsx line 198).</summary>
        private string NpcAdventure(AdminNpc n)
        {
            if (!string.IsNullOrEmpty(n.Adventure)) return n.Adventure;
            if (!string.IsNullOrEmpty(n.Location))
            {
                foreach (var m in _world?.Maps ?? new List<AdminMap>())
                {
                    if (m.Locations?.Any((l) => l.Id == n.Location) == true)
                        return MapAdventure(m);
                }
            }
            return "unassigned";
        }

        private List<AdminNpc> VisibleNpcs()
        {
            var list = _world?.Npcs ?? new List<AdminNpc>();
            var filtered = _adventureFilter == "all"
                ? list
                : list.Where((n) =>
                {
                    var adv = NpcAdventure(n);
                    return adv == _adventureFilter || adv == "unassigned";
                }).ToList();
            return filtered
                .OrderBy((n) => NpcAdventure(n), StringComparer.Ordinal)
                .ThenBy((n) => n.Location ?? "", StringComparer.Ordinal)
                .ThenBy((n) => n.Name ?? "", StringComparer.Ordinal)
                .ToList();
        }

        private float PaneHeight()
        {
            float y = EditorGUILayout.GetControlRect(false, 0).yMax;
            return Mathf.Max(80, position.height - y - 10);
        }

        // ------------------------------------------------------------------
        // NPC library tab
        // ------------------------------------------------------------------
        private void DrawNpcTab()
        {
            float paneH = PaneHeight();
            var sel = VisibleNpcs().FirstOrDefault((n) => n.Id == _selNpcId);
            SyncNpcDraft(sel);

            using (new EditorGUILayout.HorizontalScope())
            {
                scroll = EditorGUILayout.BeginScrollView(scroll, false, false,
                    GUILayout.Width(250), GUILayout.Height(paneH));
                EditorGUILayout.LabelField("NPC library", EditorStyles.boldLabel);
                foreach (var n in VisibleNpcs())
                {
                    var locName = n.Location != null
                        ? (AllLocations().FirstOrDefault((x) => x.loc.Id == n.Location).loc?.Name ?? n.Location)
                        : "no location";
                    bool active = _selNpcId == n.Id;
                    var style = active ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                    using (new EditorGUILayout.HorizontalScope())
                    {
                        if (GUILayout.Button(new GUIContent(n.Name ?? n.Id, locName), style))
                            _selNpcId = n.Id;
                        if (GUILayout.Button("📍", EditorStyles.miniButtonRight, GUILayout.Width(24)))
                            PlaceEntry("npc", n.Id, n.Name, n.Location);
                    }
                }
                if (GUILayout.Button("+ New NPC", EditorStyles.miniButton)) AddNpc();
                EditorGUILayout.EndScrollView();

                GUILayout.Space(4);
                scrollRight = EditorGUILayout.BeginScrollView(scrollRight, false, false,
                    GUILayout.Width(300), GUILayout.Height(paneH));
                if (sel != null && _npcDraft != null) DrawNpcForm(sel);
                else EditorGUILayout.HelpBox("Pick an NPC from the library, or add a new one.", MessageType.Info);
                EditorGUILayout.EndScrollView();
            }
        }

        private void SyncNpcDraft(AdminNpc sel)
        {
            if (_selNpcId == _lastNpcId && _npcDraft != null) return;
            _lastNpcId = _selNpcId;
            _npcDraft = null;
            if (sel == null) return;
            _npcDraft = new NpcDraft
            {
                Id = sel.Id,
                Name = sel.Name ?? "",
                Type = sel.Type ?? "npc",
                Adventure = sel.Adventure ?? "",
                Location = sel.Location ?? "",
                Disposition = sel.Disposition ?? "",
                Description = sel.Description ?? "",
                KnowsText = string.Join("\n", sel.Knows ?? new List<string>()),
                DoesNotKnowText = string.Join("\n", sel.DoesNotKnow ?? new List<string>()),
                Notes = sel.Notes ?? "",
            };
        }

        private void DrawNpcForm(AdminNpc npc)
        {
            EditorGUILayout.LabelField("NPC", EditorStyles.boldLabel);
            _npcDraft.Name = TextField("Name", _npcDraft.Name);
            _npcDraft.Type = TextField("Type", _npcDraft.Type);

            var advOptions = new List<string> { "" };
            advOptions.AddRange(_adventures.Select((a) => a.Id));
            int ai = Mathf.Max(0, advOptions.IndexOf(_npcDraft.Adventure ?? ""));
            int anext = EditorGUILayout.Popup("Adventure", ai, advOptions.ToArray());
            _npcDraft.Adventure = advOptions[anext];

            var locs = AllLocations();
            var locOptions = new List<string> { "" };
            locOptions.AddRange(locs.Select((x) => x.loc.Id));
            int li = Mathf.Max(0, locOptions.IndexOf(_npcDraft.Location ?? ""));
            int lnext = EditorGUILayout.Popup("Location", li, locOptions.ToArray());
            _npcDraft.Location = locOptions[lnext];
            if (lnext > 0)
                EditorGUILayout.LabelField($"  → {locs[lnext - 1].loc.Name} ({locs[lnext - 1].mapName})",
                    EditorStyles.miniLabel);

            _npcDraft.Disposition = TextField("Disposition", _npcDraft.Disposition);
            _npcDraft.Description = TextArea("Description", _npcDraft.Description, 3);
            _npcDraft.KnowsText = TextArea("Knows (one per line)", _npcDraft.KnowsText, 4);
            _npcDraft.DoesNotKnowText = TextArea("Does NOT know (one per line)", _npcDraft.DoesNotKnowText, 4);
            _npcDraft.Notes = TextArea("Notes (admin only)", _npcDraft.Notes, 2);

            using (new EditorGUILayout.HorizontalScope())
            {
                GUI.color = new Color(1f, 0.6f, 0.6f);
                if (GUILayout.Button("Delete NPC", EditorStyles.miniButton)) DeleteNpc(npc.Id);
                GUI.color = Color.white;
            }
            if (GUILayout.Button("Save NPC")) SaveNpcDraft(npc);
        }

        private static List<string> Lines(string text) =>
            (text ?? "").Split('\n').Select((s) => s.Trim()).Where((s) => s.Length > 0).ToList();

        private void AddNpc()
        {
            var loc = AllLocations().FirstOrDefault().loc?.Id ?? "";
            string adv = _adventureFilter != "all" ? _adventureFilter : null;
            Run(async () =>
            {
                var resp = await _api.CreateAdminNpc(new
                {
                    name = "New NPC",
                    type = "npc",
                    adventure = adv,
                    location = loc,
                    description = "",
                    disposition = "uncertain",
                    knows = new List<string>(),
                    doesNotKnow = new List<string>(),
                }).ConfigureAwait(false);
                if (resp?.Npc != null)
                {
                    _world?.Npcs?.Add(resp.Npc);
                    _selNpcId = resp.Npc.Id;
                }
            }, "Creating…");
        }

        private void SaveNpcDraft(AdminNpc npc)
        {
            Run(async () =>
            {
                var resp = await _api.SaveAdminNpc(npc.Id, new
                {
                    name = _npcDraft.Name,
                    type = _npcDraft.Type,
                    adventure = string.IsNullOrEmpty(_npcDraft.Adventure) ? null : _npcDraft.Adventure,
                    location = _npcDraft.Location,
                    description = _npcDraft.Description ?? "",
                    disposition = string.IsNullOrEmpty(_npcDraft.Disposition) ? null : _npcDraft.Disposition,
                    knows = Lines(_npcDraft.KnowsText),
                    doesNotKnow = Lines(_npcDraft.DoesNotKnowText),
                    notes = string.IsNullOrEmpty(_npcDraft.Notes) ? null : _npcDraft.Notes,
                }).ConfigureAwait(false);
                if (resp?.Npc != null && _world?.Npcs != null)
                {
                    for (int i = 0; i < _world.Npcs.Count; i++)
                        if (_world.Npcs[i].Id == resp.Npc.Id) _world.Npcs[i] = resp.Npc;
                }
                _npcDraft = null; // TS: setDraft(null)
            });
        }

        private void DeleteNpc(string id)
        {
            if (!EditorUtility.DisplayDialog("Delete NPC", "Delete this NPC?", "Delete", "Cancel")) return;
            Run(async () =>
            {
                await _api.DeleteAdminNpc(id).ConfigureAwait(false);
                _world?.Npcs?.RemoveAll((n) => n.Id == id);
                if (_selNpcId == id) _selNpcId = null;
            });
        }

        // ------------------------------------------------------------------
        // Monster library tab
        // ------------------------------------------------------------------
        private void DrawMonsterTab()
        {
            float paneH = PaneHeight();
            var sel = (_monsters ?? new List<AdminMonster>()).FirstOrDefault((m) => m.Id == _selMonsterId);
            SyncMonsterDraft(sel);

            using (new EditorGUILayout.HorizontalScope())
            {
                scroll = EditorGUILayout.BeginScrollView(scroll, false, false,
                    GUILayout.Width(250), GUILayout.Height(paneH));
                EditorGUILayout.LabelField("Monster library", EditorStyles.boldLabel);
                foreach (var m in (_monsters ?? new List<AdminMonster>()).OrderBy((m) => m.Name ?? "", StringComparer.Ordinal))
                {
                    bool active = _selMonsterId == m.Id;
                    var style = active ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                    using (new EditorGUILayout.HorizontalScope())
                    {
                        if (GUILayout.Button(new GUIContent(m.Name ?? m.Id,
                                $"{m.Hp} HP · AC {m.Ac} · {m.Xp} XP"), style))
                            _selMonsterId = m.Id;
                        if (GUILayout.Button("📍", EditorStyles.miniButtonRight, GUILayout.Width(24)))
                            PlaceEntry("monster", m.Id, m.Name, null);
                    }
                }
                if (GUILayout.Button("+ New monster", EditorStyles.miniButton)) AddMonster();
                EditorGUILayout.EndScrollView();

                GUILayout.Space(4);
                scrollRight = EditorGUILayout.BeginScrollView(scrollRight, false, false,
                    GUILayout.Width(300), GUILayout.Height(paneH));
                if (sel != null && _monsterDraft != null) DrawMonsterForm(sel);
                else EditorGUILayout.HelpBox("Pick a monster, or add a new one.", MessageType.Info);
                EditorGUILayout.EndScrollView();
            }
        }

        private void SyncMonsterDraft(AdminMonster sel)
        {
            if (_selMonsterId == _lastMonsterId && _monsterDraft != null) return;
            _lastMonsterId = _selMonsterId;
            _monsterDraft = null;
            if (sel == null) return;
            var dice = sel.DamageDice ?? new List<int> { 1, 6 };
            _monsterDraft = new MonsterDraft
            {
                Id = sel.Id,
                Name = sel.Name ?? "",
                Hp = sel.Hp.ToString(),
                Ac = sel.Ac.ToString(),
                AttackBonus = sel.AttackBonus.ToString(),
                DexMod = sel.DexMod.ToString(),
                DiceN = dice.Count > 0 ? dice[0].ToString() : "1",
                DiceSides = dice.Count > 1 ? dice[1].ToString() : "6",
                Xp = sel.Xp.ToString(),
                DamageType = sel.DamageType ?? "slashing",
                Notes = sel.Notes ?? "",
            };
        }

        private void DrawMonsterForm(AdminMonster m)
        {
            EditorGUILayout.LabelField("Monster", EditorStyles.boldLabel);
            _monsterDraft.Name = TextField("Name", _monsterDraft.Name);
            using (new EditorGUILayout.HorizontalScope())
            {
                _monsterDraft.Hp = TextField("HP", _monsterDraft.Hp);
                _monsterDraft.Ac = TextField("AC", _monsterDraft.Ac);
            }
            using (new EditorGUILayout.HorizontalScope())
            {
                _monsterDraft.AttackBonus = TextField("Attack bonus", _monsterDraft.AttackBonus);
                _monsterDraft.DexMod = TextField("DEX mod", _monsterDraft.DexMod);
            }
            using (new EditorGUILayout.HorizontalScope())
            {
                _monsterDraft.DiceN = TextField("Damage dice (n)", _monsterDraft.DiceN);
                _monsterDraft.DiceSides = TextField("Sides (d?)", _monsterDraft.DiceSides);
            }
            using (new EditorGUILayout.HorizontalScope())
            {
                _monsterDraft.Xp = TextField("XP", _monsterDraft.Xp);
                _monsterDraft.DamageType = TextField("Damage type", _monsterDraft.DamageType);
            }
            _monsterDraft.Notes = TextArea("Notes (DM only)", _monsterDraft.Notes, 2);

            using (new EditorGUILayout.HorizontalScope())
            {
                GUI.color = new Color(1f, 0.6f, 0.6f);
                if (GUILayout.Button("Delete", EditorStyles.miniButton)) DeleteMonster(m.Id);
                GUI.color = Color.white;
                if (GUILayout.Button("📍 Place in room", EditorStyles.miniButton))
                    PlaceEntry("monster", m.Id, m.Name, null);
            }
            if (GUILayout.Button("Save monster")) SaveMonsterDraft(m);
        }

        private static int IntOr(string s, int fallback) =>
            int.TryParse(s, out var v) ? v : fallback;

        private void AddMonster()
        {
            Run(async () =>
            {
                var resp = await _api.CreateAdminMonster(new
                {
                    name = "New Monster",
                    hp = 8,
                    ac = 13,
                    attackBonus = 3,
                    damageDice = new[] { 1, 6 },
                    dexMod = 0,
                    xp = 100,
                    damageType = "slashing",
                    notes = "",
                }).ConfigureAwait(false);
                if (resp?.Monster != null)
                {
                    _monsters?.Add(resp.Monster);
                    _selMonsterId = resp.Monster.Id;
                }
            }, "Creating…");
        }

        private void SaveMonsterDraft(AdminMonster m)
        {
            Run(async () =>
            {
                var resp = await _api.SaveAdminMonster(m.Id, new
                {
                    name = _monsterDraft.Name,
                    hp = IntOr(_monsterDraft.Hp, 7),
                    ac = IntOr(_monsterDraft.Ac, 15),
                    attackBonus = IntOr(_monsterDraft.AttackBonus, 4),
                    damageDice = new[] { IntOr(_monsterDraft.DiceN, 1), IntOr(_monsterDraft.DiceSides, 6) },
                    dexMod = IntOr(_monsterDraft.DexMod, 0),
                    xp = IntOr(_monsterDraft.Xp, 100),
                    damageType = _monsterDraft.DamageType,
                    notes = _monsterDraft.Notes ?? "",
                }).ConfigureAwait(false);
                if (resp?.Monster != null && _monsters != null)
                {
                    for (int i = 0; i < _monsters.Count; i++)
                        if (_monsters[i].Id == resp.Monster.Id) _monsters[i] = resp.Monster;
                }
                _monsterDraft = null;
            });
        }

        private void DeleteMonster(string id)
        {
            if (!EditorUtility.DisplayDialog("Delete monster", "Delete this monster?", "Delete", "Cancel")) return;
            Run(async () =>
            {
                await _api.DeleteAdminMonster(id).ConfigureAwait(false);
                _monsters?.RemoveAll((m) => m.Id == id);
                if (_selMonsterId == id) _selMonsterId = null;
            });
        }

        // ------------------------------------------------------------------
        // Clue library tab
        // ------------------------------------------------------------------
        private void DrawClueTab()
        {
            float paneH = PaneHeight();
            var sel = (_clues ?? new List<AdminClue>()).FirstOrDefault((c) => c.Id == _selClueId);
            SyncClueDraft(sel);

            using (new EditorGUILayout.HorizontalScope())
            {
                scroll = EditorGUILayout.BeginScrollView(scroll, false, false,
                    GUILayout.Width(250), GUILayout.Height(paneH));
                EditorGUILayout.LabelField("Clue library", EditorStyles.boldLabel);
                foreach (var c in (_clues ?? new List<AdminClue>()).OrderBy((c) => c.Name ?? "", StringComparer.Ordinal))
                {
                    bool active = _selClueId == c.Id;
                    var style = active ? EditorStyles.miniButton : EditorStyles.miniButtonLeft;
                    using (new EditorGUILayout.HorizontalScope())
                    {
                        if (GUILayout.Button(new GUIContent(c.Name ?? c.Id,
                                (c.MysteryTitle ?? "") + (c.Location != null ? $" · {c.Location}" : "")), style))
                            _selClueId = c.Id;
                        if (GUILayout.Button("📍", EditorStyles.miniButtonRight, GUILayout.Width(24)))
                            PlaceEntry("clue", c.Id, c.Name, c.Location);
                    }
                }
                if (GUILayout.Button("+ New clue", EditorStyles.miniButton)) AddClue();
                EditorGUILayout.EndScrollView();

                GUILayout.Space(4);
                scrollRight = EditorGUILayout.BeginScrollView(scrollRight, false, false,
                    GUILayout.Width(300), GUILayout.Height(paneH));
                if (sel != null && _clueDraft != null) DrawClueForm(sel);
                else EditorGUILayout.HelpBox("Pick a clue, or add a new one.", MessageType.Info);
                EditorGUILayout.EndScrollView();
            }
        }

        private void SyncClueDraft(AdminClue sel)
        {
            if (_selClueId == _lastClueId && _clueDraft != null) return;
            _lastClueId = _selClueId;
            _clueDraft = null;
            if (sel == null) return;
            _clueDraft = new ClueDraft
            {
                Id = sel.Id,
                MysteryId = sel.MysteryId ?? "",
                Name = sel.Name ?? "",
                Location = sel.Location ?? "",
                Description = sel.Description ?? "",
                TagsText = string.Join(", ", sel.Tags ?? new List<string>()),
            };
        }

        private void DrawClueForm(AdminClue c)
        {
            EditorGUILayout.LabelField("Clue", EditorStyles.boldLabel);
            var mysteries = _mysteries ?? new List<AdminMystery>();
            var mOptions = mysteries.Select((m) => m.Id).ToList();
            int mi = Mathf.Max(0, mOptions.IndexOf(_clueDraft.MysteryId ?? ""));
            int mnext = EditorGUILayout.Popup("Mystery", mi, mysteries.ConvertAll((m) => m.Title ?? m.Id).ToArray());
            if (mOptions.Count > 0) _clueDraft.MysteryId = mOptions[mnext];

            _clueDraft.Name = TextField("Name", _clueDraft.Name);

            var locs = AllLocations();
            var locOptions = new List<string> { "" };
            locOptions.AddRange(locs.Select((x) => x.loc.Id));
            int li = Mathf.Max(0, locOptions.IndexOf(_clueDraft.Location ?? ""));
            int lnext = EditorGUILayout.Popup("Location", li,
                locOptions.ConvertAll((id) => id == "" ? "— none —"
                    : locs.First((x) => x.loc.Id == id).loc.Name).ToArray());
            if (locOptions.Count > 0) _clueDraft.Location = locOptions[lnext];

            _clueDraft.Description = TextArea("Description (hidden until discovered)", _clueDraft.Description, 4);
            _clueDraft.TagsText = TextField("Tags (comma separated)", _clueDraft.TagsText);

            using (new EditorGUILayout.HorizontalScope())
            {
                GUI.color = new Color(1f, 0.6f, 0.6f);
                if (GUILayout.Button("Delete", EditorStyles.miniButton)) DeleteClue(c);
                GUI.color = Color.white;
                if (GUILayout.Button("📍 Place in room", EditorStyles.miniButton))
                    PlaceEntry("clue", c.Id, c.Name, c.Location);
            }
            if (GUILayout.Button("Save clue")) SaveClueDraft(c);
        }

        private void AddClue()
        {
            var mysteryId = (_mysteries != null && _mysteries.Count > 0) ? _mysteries[0].Id : "";
            if (string.IsNullOrEmpty(mysteryId))
            {
                _error = "No mysteries to hold a clue yet.";
                Repaint();
                return;
            }
            Run(async () =>
            {
                var resp = await _api.CreateAdminClue(new
                {
                    mysteryId,
                    name = "New clue",
                    description = "",
                    location = AllLocations().FirstOrDefault().loc?.Id ?? "",
                    tags = new List<string>(),
                }).ConfigureAwait(false);
                if (resp?.Clue != null)
                {
                    _clues?.Add(resp.Clue);
                    _selClueId = resp.Clue.Id;
                }
            }, "Creating…");
        }

        private void SaveClueDraft(AdminClue c)
        {
            Run(async () =>
            {
                var resp = await _api.SaveAdminClue(c.Id, new
                {
                    mysteryId = _clueDraft.MysteryId,
                    name = _clueDraft.Name,
                    description = _clueDraft.Description ?? "",
                    location = _clueDraft.Location ?? "",
                    tags = (_clueDraft.TagsText ?? "")
                        .Split(',', StringSplitOptions.RemoveEmptyEntries)
                        .Select((s) => s.Trim()).Where((s) => s.Length > 0).ToList(),
                }).ConfigureAwait(false);
                if (resp?.Clue != null && _clues != null)
                {
                    for (int i = 0; i < _clues.Count; i++)
                        if (_clues[i].Id == resp.Clue.Id) _clues[i] = resp.Clue;
                }
                _clueDraft = null;
            });
        }

        private void DeleteClue(AdminClue c)
        {
            if (!EditorUtility.DisplayDialog("Delete clue", "Delete this clue?", "Delete", "Cancel")) return;
            Run(async () =>
            {
                await _api.DeleteAdminClue(c.MysteryId, c.Id).ConfigureAwait(false);
                _clues?.RemoveAll((x) => x.Id == c.Id && x.MysteryId == c.MysteryId);
                if (_selClueId == c.Id) _selClueId = null;
            });
        }

        // ------------------------------------------------------------------
        // 📍 place-in-room (openPlayfield with a preselect — the scene
        // editor consumes the preselect in milestone C)
        // ------------------------------------------------------------------
        private void PlaceEntry(string kind, string refId, string label, string room)
        {
            var roomId = room;
            if (string.IsNullOrEmpty(roomId))
            {
                var first = SelectedMap?.Locations?.FirstOrDefault()?.Id
                    ?? AllLocations().FirstOrDefault().loc?.Id;
                roomId = first;
            }
            if (string.IsNullOrEmpty(roomId))
            {
                _error = "No rooms exist yet — add one on the map tab first.";
                Repaint();
                return;
            }
            // select the map that owns the room, like TS openPlayfield
            foreach (var m in _world?.Maps ?? new List<AdminMap>())
            {
                if (m.Locations?.Any((l) => l.Id == roomId) == true) { _selectedMapId = m.Id; break; }
            }
            _editingScene = new SceneEditorState
            {
                LocationId = roomId,
                PlayMode = false,
                PreselectKind = kind,
                PreselectRefId = refId,
                PreselectLabel = label,
            };
            Repaint();
        }
    }
}
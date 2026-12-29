using System.Collections.Generic;
using System.Text;
using Aidnd.Client.Game;
using Aidnd.Client.Net;
using UnityEngine;
using UnityEngine.UI;

namespace Aidnd.Client.Ui
{
    /// <summary>Combat bar, dice strip, case (clues+quests) panel and NPC
    /// dialog — the HUD's secondary surfaces. Built in code like GameHud.</summary>
    public static class Panels
    {
        private static GameHud _hud;
        private static PlayController _ctrl;

        // combat
        private static GameObject _combatBar;
        private static Text _combatRound;
        private static Text _combatList;
        private static string _targetId;
        private static CombatStateView _combat;

        // dice
        private static Text _diceLog;

        // case
        private static GameObject _casePanel;
        private static Text _caseText;

        // npc dialog
        private static GameObject _npcPanel;
        private static Text _npcSpeaker;
        private static Text _npcText;
        private static InputField _npcInput;
        private static SceneHotspot _npcHotspot;

        public static void Build(Transform canvas, GameHud hud)
        {
            _hud = hud;
            _ctrl = hud.Controller;
            BuildCombatBar(canvas);
            BuildDice(canvas);
            BuildCase(canvas);
            BuildNpcDialog(canvas);
        }

        public static void CloseAll()
        {
            if (_casePanel != null) _casePanel.SetActive(false);
            if (_npcPanel != null) _npcPanel.SetActive(false);
        }

        // --- combat bar ---------------------------------------------------------

        private static void BuildCombatBar(Transform canvas)
        {
            _combatBar = GameHud.MakePanel(canvas, "combat-bar", new Vector2(0.5f, 0), new Vector2(0.5f, 0),
                new Vector2(0, 214), new Vector2(760, 150), new Color(0.12f, 0.06f, 0.06f, 0.95f));
            _combatBar.SetActive(false);
            _combatRound = GameHud.MakeLabel(_combatBar.transform, "round", 13, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(12, -6), new Vector2(300, 18));
            _combatRound.color = new Color(1f, 0.6f, 0.5f);
            _combatList = GameHud.MakeLabel(_combatBar.transform, "list", 12, TextAnchor.UpperLeft,
                new Vector2(0, 0), new Vector2(1, 1), new Vector2(12, -26), new Vector2(420, -34));

            // anchoredPosition is relative to the panel center (760x150)
            var buttons = new (string label, string action, float x, float y)[]
            {
                ("ATTACK", "attack", 140, 48), ("DODGE", "dodge", 280, 48),
                ("DASH", "dash", 140, 12), ("DISENGAGE", "disengage", 280, 12),
                ("END TURN", "end-turn", 140, -24), ("SECOND WIND", "second-wind", 280, -24),
                ("TARGET ⟳", "target", 280, -60), ("SKIP", "skip-offline", 140, -60),
            };
            foreach (var (label, action, x, y) in buttons)
            {
                string act = action;
                GameHud.MakeButton(_combatBar.transform, "btn-" + action, label,
                    new Vector2(x, y), new Vector2(120, 30), () =>
                    {
                        if (act == "target") CycleTarget();
                        else _ctrl.CombatTurn(act, _targetId);
                    });
            }
        }

        public static void SetCombat(CombatStateView combat)
        {
            if (_combatBar == null) return;
            _combat = combat;
            _combatBar.SetActive(combat != null && combat.Active);
            if (combat == null) return;
            _combatRound.text = $"ROUND {combat.Round}" +
                (combat.ActionUsed ? " · action used" : "") +
                (combat.Movement != null ? $" · move {combat.Movement.Used}/{combat.Movement.Max}" : "") +
                (combat.OfflineTurn ? " · OFFLINE TURN — SKIP to let the server act" : "");

            var sb = new StringBuilder();
            var order = combat.Initiative?.Order;
            var byId = new Dictionary<string, CombatantView>();
            foreach (var c in combat.Combatants ?? new List<CombatantView>()) byId[c.Id] = c;
            if (order != null)
            {
                int cursor = combat.Initiative.Cursor;
                for (int i = 0; i < order.Count; i++)
                {
                    if (!byId.TryGetValue(order[i], out var c)) continue;
                    string mark = i == cursor ? "▶ " : "  ";
                    sb.AppendLine($"{mark}{c.Name}  {c.Hp}/{c.MaxHp} HP" +
                        (c.IsMonster && c.Id == _targetId ? "  [TARGET]" : ""));
                }
            }
            if (combat.LastExchange != null) sb.AppendLine();
            if (combat.LastExchange != null) sb.AppendLine(combat.LastExchange);
            _combatList.text = sb.ToString();
        }

        public static void ClearCombat()
        {
            _targetId = null;
            if (_combatBar != null) _combatBar.SetActive(false);
        }

        /// <summary>Click a combatant line to target it — monsters only.</summary>
        public static void TargetCombatant(string id)
        {
            if (_combat == null) return;
            foreach (var c in _combat.Combatants ?? new List<CombatantView>())
                if (c.Id == id && c.IsMonster && c.Alive) _targetId = id;
            SetCombat(_combat);
        }

        /// <summary>Tab: cycle the attack target among living monsters.</summary>
        public static void CycleTarget()
        {
            if (_combat?.Combatants == null) return;
            var living = new List<CombatantView>();
            foreach (var c in _combat.Combatants)
                if (c.IsMonster && c.Alive) living.Add(c);
            if (living.Count == 0) return;
            int idx = living.FindIndex(c => c.Id == _targetId);
            _targetId = living[(idx + 1) % living.Count].Id;
            SetCombat(_combat);
        }

        // --- dice strip ---------------------------------------------------------

        private static void BuildDice(Transform canvas)
        {
            // Canvas is 1280x720 center-relative; the strip sits under the
            // character plate (top-left), buttons 44x24.
            int[] sides = { 4, 6, 8, 10, 12, 20, 100 };
            float x = -574;
            foreach (var s in sides)
            {
                int dice = s;
                GameHud.MakeButton(canvas, $"dice-{s}", $"d{dice}", new Vector2(x, 236),
                    new Vector2(44, 24), () => _ctrl.RollDice(dice));
                x += 48;
            }
            _diceLog = GameHud.MakeLabel(canvas, "dice-log", 12, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(12, -140), new Vector2(400, 40));
            _diceLog.color = new Color(0.8f, 0.8f, 0.85f);
        }

        public static void SetDice(List<DiceResult> history)
        {
            if (_diceLog == null || history == null || history.Count == 0) return;
            var last = history[history.Count - 1];
            _diceLog.text = $"🎲 {last.Label} = {last.Total}";
        }

        // --- case panel -----------------------------------------------------------

        private static void BuildCase(Transform canvas)
        {
            _casePanel = GameHud.MakePanel(canvas, "case", new Vector2(0.5f, 0.5f), new Vector2(0.5f, 0.5f),
                Vector2.zero, new Vector2(560, 420), new Color(0.07f, 0.07f, 0.1f, 0.97f));
            _casePanel.SetActive(false);
            GameHud.MakeLabel(_casePanel.transform, "header", 15, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(14, -8), new Vector2(300, 20)).text = "CASE";
            _caseText = GameHud.MakeLabel(_casePanel.transform, "body", 12, TextAnchor.UpperLeft,
                new Vector2(0, 0), new Vector2(1, 1), new Vector2(14, -34), new Vector2(-28, -12));
            // Panel is 560x420; ✕ inside the top-right corner (center-relative).
            GameHud.MakeButton(_casePanel.transform, "close", "✕", new Vector2(266, 196), new Vector2(26, 22),
                () => _casePanel.SetActive(false)).targetGraphic.color = new Color(0.3f, 0.1f, 0.1f, 0.9f);
            // Top-right of the screen (canvas-centered coordinates).
            GameHud.MakeButton(canvas, "case-toggle", "CASE [C]", new Vector2(590, 340),
                new Vector2(90, 24), ToggleCase);
        }

        private static void ToggleCase()
        {
            if (_casePanel != null) _casePanel.SetActive(!_casePanel.activeSelf);
        }

        public static void SetQuests(List<Quest> quests) { _quests = quests; RefreshCase(); }
        public static void SetClues(List<string> clues) { _clues = clues; RefreshCase(); }

        private static List<Quest> _quests;
        private static List<string> _clues;

        private static void RefreshCase()
        {
            if (_caseText == null) return;
            var sb = new StringBuilder();
            if (_clues != null)
            {
                sb.AppendLine($"Clues found: {_clues.Count}");
                foreach (var c in _clues) sb.AppendLine($"  • {c}");
                sb.AppendLine();
            }
            if (_quests != null)
            {
                foreach (var q in _quests)
                {
                    sb.AppendLine($"{(q.Status == "complete" ? "✔" : "◻")} {q.Title}");
                    if (q.Steps != null)
                        foreach (var s in q.Steps)
                            sb.AppendLine($"    {(s.Done ? "✔" : "○")} {s.Label}");
                }
            }
            _caseText.text = sb.ToString();
        }

        // --- NPC dialog -----------------------------------------------------------

        private static void BuildNpcDialog(Transform canvas)
        {
            _npcPanel = GameHud.MakePanel(canvas, "npc-dialog", new Vector2(0.5f, 0), new Vector2(0.5f, 0),
                new Vector2(0, 12), new Vector2(760, 210), new Color(0.09f, 0.07f, 0.11f, 0.96f));
            _npcPanel.SetActive(false);
            _npcSpeaker = GameHud.MakeLabel(_npcPanel.transform, "speaker", 15, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(14, -8), new Vector2(400, 20));
            _npcSpeaker.color = new Color(0.8f, 0.65f, 1f);
            _npcText = GameHud.MakeLabel(_npcPanel.transform, "text", 13, TextAnchor.UpperLeft,
                new Vector2(0, 0), new Vector2(1, 1), new Vector2(14, -32), new Vector2(-28, -70));
            _npcInput = GameHud.MakeInputField(_npcPanel.transform, "input",
                new Vector2(0, 0), new Vector2(1, 0), new Vector2(14, 10), new Vector2(-134, 48),
                "Speak…");
            GameHud.MakeButton(_npcPanel.transform, "send", "Speak", new Vector2(300, 34), new Vector2(90, 36), () =>
            {
                var text = _npcInput.text;
                if (_npcHotspot != null && !string.IsNullOrWhiteSpace(text))
                {
                    _npcInput.text = "";
                    _ctrl.SendNpcMessagePublic(_npcHotspot, text.Trim());
                }
            });
            // Panel is 760x210; ✕ inside the top-right corner (center-relative).
            GameHud.MakeButton(_npcPanel.transform, "close", "✕", new Vector2(366, 92), new Vector2(26, 22),
                () => _npcPanel.SetActive(false)).targetGraphic.color = new Color(0.3f, 0.1f, 0.1f, 0.9f);
        }

        public static void OpenNpcDialog(SceneHotspot hotspot)
        {
            _npcHotspot = hotspot;
            if (_npcPanel == null) return;
            _npcPanel.SetActive(true);
            _npcSpeaker.text = hotspot.Label.ToUpperInvariant();
            var prompt = !string.IsNullOrEmpty(hotspot.Prompt) ? hotspot.Prompt : "…";
            _npcText.text = prompt;
        }

        public static void AppendNpcReply(SceneHotspot hotspot, NpcTalkReply reply)
        {
            if (_npcText == null || _npcHotspot?.Id != hotspot.Id) return;
            _npcText.text += "\n\n" + (reply?.Reply ?? "…");
        }
    }
}
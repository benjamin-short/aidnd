using System.Collections.Generic;
using System.Text;
using Aidnd.Client.Game;
using Aidnd.Client.Net;
using UnityEngine;
using UnityEngine.UI;

namespace Aidnd.Client.Ui
{
    /// <summary>Screen-space HUD: character plate, interaction prompt, narrator
    /// dialog, party log. Built entirely in code (no prefabs) for now — the
    /// web client's dialog box + party log equivalents.</summary>
    public sealed class GameHud : MonoBehaviour
    {
        private PlayController _ctrl;

        private Text _status;
        private Text _charName;
        private Text _charDetail;
        private Image _hpFill;
        private Text _hpText;
        private Text _prompt;

        private GameObject _narratorPanel;
        private Text _narratorSpeaker;
        private Text _narratorChip;
        private Text _narratorText;
        private Button _narratorSend;
        private InputField _narratorInput;

        private GameObject _partyPanel;
        private Text _partyLog;

        public PlayController Controller => _ctrl;

        public void Bind(PlayController ctrl)
        {
            _ctrl = ctrl;
            var canvasGo = new GameObject("canvas");
            canvasGo.transform.SetParent(transform, false);
            var canvas = canvasGo.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.sortingOrder = 10;
            var scaler = canvasGo.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1280, 720);
            canvasGo.AddComponent<GraphicRaycaster>();

            BuildCharacterPlate(canvasGo.transform);
            _status = MakeLabel(canvasGo.transform, "status", 14, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(12, -8), new Vector2(500, 24));
            _prompt = MakeLabel(canvasGo.transform, "prompt", 16, TextAnchor.MiddleCenter,
                new Vector2(0.5f, 0), new Vector2(0.5f, 0), new Vector2(0, 56), new Vector2(700, 30));
            _prompt.color = new Color(1f, 0.9f, 0.5f);

            BuildNarrator(canvasGo.transform);
            BuildPartyLog(canvasGo.transform);
            Panels.Build(canvasGo.transform, this);
        }

        // --- helpers ---------------------------------------------------------

        public static Text MakeLabel(Transform parent, string name, int size, TextAnchor anchor,
            Vector2 anchorMin, Vector2 anchorMax, Vector2 anchoredPos, Vector2 sizeDelta)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = anchorMin;
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = sizeDelta;
            var t = go.AddComponent<Text>();
            t.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (t.font == null) t.font = Font.CreateDynamicFontFromOSFont("Arial", size);
            t.fontSize = size;
            t.alignment = anchor;
            t.color = Color.white;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            return t;
        }

        public static GameObject MakePanel(Transform parent, string name, Vector2 anchorMin, Vector2 anchorMax,
            Vector2 anchoredPos, Vector2 sizeDelta, Color bg)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = anchorMin;
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = sizeDelta;
            var img = go.AddComponent<Image>();
            img.color = bg;
            return go;
        }

        public static Button MakeButton(Transform parent, string name, string label, Vector2 anchoredPos,
            Vector2 sizeDelta, System.Action onClick)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = new Vector2(0.5f, 0.5f);
            rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = sizeDelta;
            var img = go.AddComponent<Image>();
            img.color = new Color(0.16f, 0.16f, 0.2f, 0.95f);
            var btn = go.AddComponent<Button>();
            btn.targetGraphic = img;
            if (onClick != null) btn.onClick.AddListener(() => onClick());
            var t = MakeLabel(go.transform, "label", 14, TextAnchor.MiddleCenter,
                Vector2.zero, Vector2.one, Vector2.zero, Vector2.zero);
            t.text = label;
            t.raycastTarget = false;
            return btn;
        }

        // --- character plate ---------------------------------------------------

        private void BuildCharacterPlate(Transform canvas)
        {
            var plate = MakePanel(canvas, "char-plate", new Vector2(0, 1), new Vector2(0, 1),
                new Vector2(12, -40), new Vector2(240, 64), new Color(0.08f, 0.08f, 0.1f, 0.85f));
            _charName = MakeLabel(plate.transform, "name", 16, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(10, -6), new Vector2(220, 22));
            _charDetail = MakeLabel(plate.transform, "detail", 12, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(10, -28), new Vector2(220, 18));

            var barBg = MakePanel(plate.transform, "hp-bg", new Vector2(0, 0), new Vector2(1, 0),
                new Vector2(10, 6), new Vector2(220, 10), new Color(0.3f, 0.1f, 0.1f, 0.9f));
            var fillGo = new GameObject("hp-fill");
            fillGo.transform.SetParent(barBg.transform, false);
            var fillRt = fillGo.AddComponent<RectTransform>();
            fillRt.anchorMin = Vector2.zero;
            fillRt.anchorMax = Vector2.one;
            fillRt.offsetMin = Vector2.zero;
            fillRt.offsetMax = Vector2.zero;
            _hpFill = fillGo.AddComponent<Image>();
            _hpFill.type = Image.Type.Filled;
            _hpFill.fillMethod = Image.FillMethod.Horizontal;
            _hpFill.color = new Color(0.35f, 0.75f, 0.4f);
            _hpText = MakeLabel(plate.transform, "hp-text", 11, TextAnchor.MiddleRight,
                new Vector2(1, 0), new Vector2(1, 0), new Vector2(-10, 4), new Vector2(200, 14));
        }

        // --- narrator dialog ----------------------------------------------------

        private void BuildNarrator(Transform canvas)
        {
            _narratorPanel = MakePanel(canvas, "narrator", new Vector2(0.5f, 0), new Vector2(0.5f, 0),
                new Vector2(0, 12), new Vector2(760, 190), new Color(0.07f, 0.07f, 0.1f, 0.95f));
            _narratorPanel.SetActive(false);
            _narratorSpeaker = MakeLabel(_narratorPanel.transform, "speaker", 15, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(14, -8), new Vector2(400, 20));
            _narratorSpeaker.color = new Color(0.8f, 0.65f, 1f);
            _narratorChip = MakeLabel(_narratorPanel.transform, "chip", 12, TextAnchor.UpperRight,
                new Vector2(1, 1), new Vector2(1, 1), new Vector2(-14, -8), new Vector2(260, 18));
            _narratorChip.color = new Color(0.55f, 0.85f, 0.6f);
            _narratorText = MakeLabel(_narratorPanel.transform, "text", 14, TextAnchor.UpperLeft,
                new Vector2(0, 0), new Vector2(1, 1), new Vector2(14, -64), new Vector2(-28, -32));

            _narratorInput = MakeInputField(_narratorPanel.transform, "input",
                new Vector2(0, 0), new Vector2(1, 0), new Vector2(14, 10), new Vector2(-134, 44),
                "Say something…");
            _narratorSend = MakeButton(_narratorPanel.transform, "send", "Speak",
                new Vector2(330, 32), new Vector2(80, 34), () =>
                {
                    var text = _narratorInput.text;
                    if (!string.IsNullOrWhiteSpace(text))
                    {
                        _narratorInput.text = "";
                        _ctrl.SendNarratorMessagePublic(text.Trim());
                    }
                });
            // Close sits beside Speak (Esc also closes); positions are relative
            // to the panel center (760x190).
            MakeButton(_narratorPanel.transform, "close", "✕", new Vector2(262, 32), new Vector2(24, 30),
                () => _narratorPanel.SetActive(false)).targetGraphic.color = new Color(0.3f, 0.1f, 0.1f, 0.9f);
        }

        public static InputField MakeInputField(Transform parent, string name, Vector2 anchorMin, Vector2 anchorMax,
            Vector2 anchoredPos, Vector2 sizeDelta, string placeholder)
        {
            var go = new GameObject(name);
            go.transform.SetParent(parent, false);
            var rt = go.AddComponent<RectTransform>();
            rt.anchorMin = anchorMin;
            rt.anchorMax = anchorMax;
            rt.pivot = anchorMin;
            rt.anchoredPosition = anchoredPos;
            rt.sizeDelta = sizeDelta;
            var img = go.AddComponent<Image>();
            img.color = new Color(0.12f, 0.12f, 0.16f, 0.95f);
            var input = go.AddComponent<InputField>();
            input.targetGraphic = img;

            var phGo = new GameObject("placeholder");
            phGo.transform.SetParent(go.transform, false);
            var phRt = phGo.AddComponent<RectTransform>();
            phRt.anchorMin = Vector2.zero; phRt.anchorMax = Vector2.one;
            phRt.offsetMin = new Vector2(8, 0); phRt.offsetMax = new Vector2(-8, 0);
            var ph = phGo.AddComponent<Text>();
            ph.font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            if (ph.font == null) ph.font = Font.CreateDynamicFontFromOSFont("Arial", 13);
            ph.fontSize = 13; ph.color = new Color(1, 1, 1, 0.35f);
            ph.text = placeholder;

            var txtGo = new GameObject("text");
            txtGo.transform.SetParent(go.transform, false);
            var txtRt = txtGo.AddComponent<RectTransform>();
            txtRt.anchorMin = Vector2.zero; txtRt.anchorMax = Vector2.one;
            txtRt.offsetMin = new Vector2(8, 0); txtRt.offsetMax = new Vector2(-8, 0);
            var txt = txtGo.AddComponent<Text>();
            txt.font = ph.font; txt.fontSize = 13; txt.color = Color.white;
            input.textComponent = txt;
            input.placeholder = ph;
            return input;
        }

        // --- party log ------------------------------------------------------------

        private void BuildPartyLog(Transform canvas)
        {
            _partyPanel = MakePanel(canvas, "party-log", new Vector2(1, 1), new Vector2(1, 1),
                new Vector2(-312, -520), new Vector2(300, 460), new Color(0.07f, 0.07f, 0.1f, 0.92f));
            _partyPanel.SetActive(false);
            MakeLabel(_partyPanel.transform, "header", 13, TextAnchor.UpperLeft,
                new Vector2(0, 1), new Vector2(0, 1), new Vector2(10, -6), new Vector2(200, 18)).text = "PARTY LOG";
            _partyLog = MakeLabel(_partyPanel.transform, "log", 11, TextAnchor.UpperLeft,
                new Vector2(0, 0), new Vector2(1, 1), new Vector2(10, -28), new Vector2(-20, -8));
            _partyLog.supportRichText = false;
            // Panel is 300x460; ✕ sits inside the top-right corner (center-relative).
            MakeButton(_partyPanel.transform, "close", "✕", new Vector2(138, 218), new Vector2(24, 20),
                () => _partyPanel.SetActive(false)).targetGraphic.color = new Color(0.3f, 0.1f, 0.1f, 0.9f);
        }

        // --- public state setters (main thread only) ---------------------------------

        public void SetStatus(string text) { if (_status != null) _status.text = text; }

        public void SetCharacter(CharacterView c)
        {
            if (c == null) return;
            if (_charName != null) _charName.text = c.Name ?? "";
            if (_charDetail != null) _charDetail.text = $"{c.Race} {c.CharClass} · Lv {c.Level}";
            SetHp(c.Hp, c.MaxHp);
        }

        public void SetHp(int hp, int maxHp)
        {
            float frac = maxHp > 0 ? Mathf.Clamp01(hp / (float)maxHp) : 0;
            if (_hpFill != null) _hpFill.fillAmount = frac;
            if (_hpText != null) _hpText.text = $"{hp}/{maxHp}";
        }

        public void SetPrompt(SceneHotspot near, SceneExit exit, Vector2 pos, SceneLayout layout)
        {
            if (_prompt == null) return;
            if (near != null)
                _prompt.text = $"[E] {near.Label}";
            else if (exit != null)
                _prompt.text = $"[E] {exit.Label}";
            else
                _prompt.text = "";
        }

        public void ShowNarration(string text, string chip)
        {
            if (_narratorPanel == null) return;
            _narratorPanel.SetActive(true);
            var dmName = _ctrl.Session?.DmName ?? "Narrator";
            _narratorSpeaker.text = dmName;
            _narratorChip.text = chip ?? "";
            _narratorText.text = text ?? "";
        }

        public void AppendLiveNarration(string delta)
        {
            if (_narratorText == null) return;
            _narratorPanel.SetActive(true);
            _narratorText.text += delta;
        }

        public void SetNarratorBusy(bool busy)
        {
            if (_narratorSend != null) _narratorSend.interactable = !busy;
            if (busy && _narratorPanel != null) _narratorPanel.SetActive(true);
        }

        public void SetPartyLog(List<UiMessage> messages)
        {
            if (_partyLog == null || messages == null) return;
            var sb = new StringBuilder();
            foreach (var m in messages)
            {
                var who = m.Role == "assistant" ? (_ctrl.Session?.DmName ?? "DM")
                    : (m.Username ?? "player");
                sb.AppendLine($"{who}: {m.Content}");
                sb.AppendLine();
            }
            _partyLog.text = sb.ToString();
        }

        public SessionPayload Session => _ctrl?.Session;

        // --- forwards to the panels (called from PlayController) ---

        public void SetSession(SessionPayload payload)
        {
            if (payload == null) return;
            if (payload.Character != null) SetCharacter(payload.Character);
            if (payload.Quests != null) Panels.SetQuests(payload.Quests);
            if (payload.KnownClues != null) Panels.SetClues(payload.KnownClues);
            if (payload.DiceHistory != null) Panels.SetDice(payload.DiceHistory);
        }

        public void SetCombat(CombatStateView combat) => Panels.SetCombat(combat);
        public void ClearCombat() => Panels.ClearCombat();
        public void SetQuests(List<Quest> quests) => Panels.SetQuests(quests);
        public void SetClues(List<string> clues) => Panels.SetClues(clues);
        public void SetDice(List<DiceResult> dice) => Panels.SetDice(dice);
        public void OpenNpcDialog(SceneHotspot hotspot) => Panels.OpenNpcDialog(hotspot);
        public void AppendNpcReply(SceneHotspot hotspot, NpcTalkReply reply) => Panels.AppendNpcReply(hotspot, reply);

        /// <summary>Toggle keys: L party log, C case, Tab target, Esc close panels.</summary>
        public void HandleHotkeys()
        {
            if (Input.GetKeyDown(KeyCode.L) && _partyPanel != null)
                _partyPanel.SetActive(!_partyPanel.activeSelf);
            if (Input.GetKeyDown(KeyCode.Tab)) Panels.CycleTarget();
            if (Input.GetKeyDown(KeyCode.Escape))
            {
                if (_narratorPanel != null) _narratorPanel.SetActive(false);
                Panels.CloseAll();
            }
        }
    }
}
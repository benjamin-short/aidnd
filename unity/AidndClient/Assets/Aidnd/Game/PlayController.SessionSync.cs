using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Aidnd.Client.Net;
using UnityEngine;

namespace Aidnd.Client.Game
{
    public sealed partial class PlayController
    {
        // --- lobby screen actions (called from the HUD, main thread) ---

        public async Task RefreshLobbies()
        {
            try
            {
                var lobbies = await Api.GetLobbies(_cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => Hud.SetLobbies(lobbies));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("lobbies failed: " + e.Message));
            }
        }

        /// <summary>Join an open lobby by id, ready up, and wait for the host.</summary>
        public void JoinLobby(string lobbyId) => _ = JoinLobbyCore(() => Api.JoinSession(lobbyId, _cts.Token));

        public void JoinLobbyByCode(string code) =>
            _ = JoinLobbyCore(() => Api.JoinLobbyByCode(code, _cts.Token));

        private async Task JoinLobbyCore(Func<Task<SessionPayload>> join)
        {
            try
            {
                var payload = await join().ConfigureAwait(false);
                if (payload.Status == "lobby")
                {
                    if (payload.Players != null && !_contains(payload.Players, Api.User?.Id))
                        payload = await Api.JoinSession(payload.Id, _cts.Token).ConfigureAwait(false);
                    // The web client shows a ready dialog; Unity readies up right away.
                    if (payload.Status == "lobby")
                        payload = await Api.Post<SessionPayload>($"/api/session/{payload.Id}/ready", new { }, _cts.Token)
                            .ConfigureAwait(false);
                }
                MainThread.Enqueue(() =>
                {
                    Hud.CloseLobbyScreen();
                    ApplySession(payload, fresh: true);
                });
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("join failed: " + e.Message));
            }
        }

        /// <summary>Create a fresh solo adventure — starts the moment we ready.</summary>
        public void CreateSolo()
        {
            MainThread.Enqueue(() => Hud.CloseLobbyScreen());
            _ = CreateSoloCore();
        }

        private async Task CreateSoloCore()
        {
            try
            {
                var started = await Api.StartSession(new
                {
                    difficulty = "neutral",
                    adventure = "murder",
                    solo = true,
                }, _cts.Token).ConfigureAwait(false);
                var payload = started;
                if (payload.Status == "lobby")
                {
                    if (payload.Players != null && !_contains(payload.Players, Api.User?.Id))
                        payload = await Api.JoinSession(started.Id, _cts.Token).ConfigureAwait(false);
                    if (payload.Status == "lobby")
                        payload = await Api.Post<SessionPayload>($"/api/session/{started.Id}/ready", new { }, _cts.Token)
                            .ConfigureAwait(false);
                }
                MainThread.Enqueue(() => ApplySession(payload, fresh: true));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("start failed: " + e.Message));
            }
        }

        /// <summary>Host pressed Begin on our lobby (or ready auto-began it).</summary>
        public void BeginLobby()
        {
            if (_session == null) return;
            var id = _session.Id;
            _ = BeginLobbyCore(id);
        }

        private async Task BeginLobbyCore(string id)
        {
            try
            {
                var payload = await Api.BeginLobby(id, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() =>
                {
                    Hud.CloseLobbyScreen();
                    ApplySession(payload, fresh: true);
                });
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("begin failed: " + e.Message));
            }
        }
        /// <summary>Apply a SessionPayload: rebuild the scene if it changed,
        /// surface new narration, refresh HUD state.</summary>
        private void ApplySession(SessionPayload payload, bool fresh = false)
        {
            if (payload == null) return;
            var previous = _session;
            _session = payload;
            if (!string.IsNullOrEmpty(payload.Id))
            {
                _rememberedSessionId = payload.Id;
                PlayerPrefs.SetString("aidnd_session", payload.Id);
            }

            string sceneId = payload.Scene ?? _layout?.Id;
            bool sceneChanged = fresh || sceneId != _layout?.Id;

            if (sceneChanged && sceneId != null && _layouts != null && _layouts.TryGetValue(sceneId, out var layout))
            {
                _fromScene = _layout?.Id;
                _layout = layout;
                _solids = Field.Build(layout);
                Vector2 spawn = SceneEngine.ArrivalPoint(layout, _fromScene)
                    ?? SceneEngine.SpawnPoint(layout);
                _pos = SceneEngine.FindWalkablePoint(spawn, _solids, layout);
                Field.SetPlayerPos(_pos, false);
            }

            // New assistant messages since the last payload → narration dialog.
            if (payload.Messages != null)
            {
                int from = previous?.Messages?.Count ?? 0;
                if (fresh) from = 0;
                for (int i = from; i < payload.Messages.Count; i++)
                {
                    var m = payload.Messages[i];
                    if (m.Role == "assistant") Hud.ShowNarration(m.Content, m.Chip);
                }
                Hud.SetPartyLog(payload.Messages);
            }

            Hud.SetSession(payload);
            if (payload.Combat != null && payload.Combat.Active)
                Hud.SetCombat(payload.Combat);
            else
                Hud.ClearCombat();
            Hud.SetQuests(payload.Quests);
            Hud.SetClues(payload.KnownClues);
            Hud.SetDice(payload.DiceHistory);
        }

        private async Task PollSprites()
        {
            if (_session == null || _cts.IsCancellationRequested) return;

            // Waiting in someone else's lobby: watch for the host's Begin.
            if (_session.Status == "lobby" && _session.OwnerId != Api.User?.Id)
            {
                try
                {
                    var fresh = await Api.LoadSession(_session.Id, _cts.Token).ConfigureAwait(false);
                    if (fresh != null && fresh.Status != "lobby")
                        MainThread.Enqueue(() => ApplySession(fresh));
                }
                catch (Exception) { /* best-effort */ }
                return;
            }

            try
            {
                var poll = await Api.GetSprites(_session.Id, _spriteRevision, _cts.Token).ConfigureAwait(false);
                if (poll == null) return;
                MainThread.Enqueue(() =>
                {
                    _spriteRevision = poll.Revision;
                    Field.SetRemoteSprites(poll.Sprites, Api.User?.Id);
                    if (poll.Combat != null)
                    {
                        if (poll.Combat.Active) Hud.SetCombat(poll.Combat);
                        else Hud.ClearCombat();
                    }
                    if (poll.Quests != null) Hud.SetQuests(poll.Quests);
                    if (poll.Character != null) Hud.SetCharacter(poll.Character);
                });
            }
            catch (Exception) { /* polling is best-effort */ }
        }

        /// <summary>E/Space: interact with the nearest hotspot, or take an exit.
        /// Routing mirrors the web client: clue → /discover (refId), monster →
        /// /combat/start (hotspotId), npc → dialog, sign/cellar → /explore.</summary>
        private async Task Interact(SceneHotspot near, SceneExit exit)
        {
            if (_session == null) return;
            if (near != null)
            {
                switch (near.Kind)
                {
                    case "npc":
                        Hud.OpenNpcDialog(near);
                        return;
                    case "clue":
                        await Discover(near);
                        return;
                    case "monster":
                        await StartWorldCombat(near);
                        return;
                    default:
                        await Explore(near.Id);
                        return;
                }
            }
            if (exit != null)
            {
                var payload = await Api.SetScene(_session.Id, exit.To, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => ApplySession(payload));
            }
        }

        /// <summary>Note a clue — already-found clues just restate locally.</summary>
        private async Task Discover(SceneHotspot hotspot)
        {
            if (string.IsNullOrEmpty(hotspot.RefId)) return;
            var found = _session.KnownClues != null && _session.KnownClues.Contains(hotspot.RefId);
            if (found)
            {
                MainThread.Enqueue(() => Hud.ShowNarration(
                    $"You already noted \"{hotspot.Label}\" in your case file.", null));
                return;
            }
            try
            {
                var payload = await Api.DiscoverClue(_session.Id, hotspot.RefId, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => ApplySession(payload));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("discover failed: " + e.Message));
            }
        }

        /// <summary>A world encounter (monster hotspot) — server-validated fight.</summary>
        private async Task StartWorldCombat(SceneHotspot hotspot)
        {
            if (_session == null) return;
            try
            {
                var payload = await Api.StartCombat(_session.Id, null, hotspot.Id,
                    new Vec2 { X = _pos.x, Y = _pos.y }, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => ApplySession(payload));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("combat failed: " + e.Message));
            }
        }

        /// <summary>Explore a hotspot (clue / sign / monster) — the server
        /// narrates and may start combat; the reply arrives in the payload.</summary>
        private async Task Explore(string hotspotId)
        {
            if (_session == null) return;
            try
            {
                var payload = await Api.Explore(_session.Id, hotspotId, new Vec2 { X = _pos.x, Y = _pos.y },
                    _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => ApplySession(payload));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("explore failed: " + e.Message));
            }
        }

        // --- combat turn API (combat bar buttons) ---

        public async Task CombatTurn(string action, string targetId = null)
        {
            if (_session?.Combat == null) return;
            try
            {
                var payload = await Api.CombatTurn(_session.Id, action, null,
                    new Vec2 { X = _pos.x, Y = _pos.y }, targetId, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => ApplySession(payload));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("turn failed: " + e.Message));
            }
        }

        public async Task RollDice(int sides)
        {
            if (_session == null) return;
            try
            {
                var payload = await Api.RollDice(_session.Id, sides, ct: _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => ApplySession(payload));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("roll failed: " + e.Message));
            }
        }

        // --- DM narrator chat ---

        private async Task SendNarratorMessage(string content)
        {
            if (_session == null) return;
            Hud.SetNarratorBusy(true);
            try
            {
                await Api.SendMessageStream(_session.Id, content, text =>
                {
                    MainThread.Enqueue(() => Hud.AppendLiveNarration(text));
                }, _cts.Token).ConfigureAwait(false);
                var payload = await Api.LoadSession(_session.Id, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() =>
                {
                    Hud.SetNarratorBusy(false);
                    ApplySession(payload);
                });
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() =>
                {
                    Hud.SetNarratorBusy(false);
                    Hud.SetStatus("narrator failed: " + e.Message);
                });
            }
        }

        // --- NPC dialog ---

        private async Task SendNpcMessage(SceneHotspot npc, string message)
        {
            try
            {
                var reply = await Api.TalkToNpc(npc.RefId ?? npc.Id, message, _session?.Id,
                    _session?.Character?.Name, _cts.Token).ConfigureAwait(false);
                MainThread.Enqueue(() => Hud.AppendNpcReply(npc, reply));
            }
            catch (Exception e)
            {
                MainThread.Enqueue(() => Hud.SetStatus("talk failed: " + e.Message));
            }
        }

        public void SendNarratorMessagePublic(string content) => _ = SendNarratorMessage(content);
        public void SendNpcMessagePublic(SceneHotspot npc, string content) => _ = SendNpcMessage(npc, content);
    }
}
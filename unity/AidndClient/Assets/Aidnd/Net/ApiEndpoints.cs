using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Aidnd.Client.Net;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Aidnd.Client
{
    /// <summary>Typed endpoints — one method per /api/* call the client makes,
    /// mirroring src/web/clientApi.ts.</summary>
    public sealed partial class ApiClient
    {
        // --- health / meta ---
        public Task<JObject> GetHealth(CancellationToken ct = default) => Get<JObject>("/api/health", ct);
        public Task<List<AdventureView>> GetAdventures(CancellationToken ct = default) => Get<List<AdventureView>>("/api/adventures", ct);
        public Task<List<DifficultyView>> GetDifficulties(string adventure = null, CancellationToken ct = default) =>
            Get<List<DifficultyView>>("/api/difficulties" + (adventure != null ? "?adventure=" + Uri.EscapeDataString(adventure) : ""), ct);

        // --- auth ---
        public async Task<(string token, UserView user)> Register(string username, string password)
        {
            var body = await Post<JObject>("/api/auth/register", new { username, password }).ConfigureAwait(false);
            var token = body["token"]?.Value<string>();
            var user = body["user"]?.ToObject<UserView>();
            Token = token;
            User = user;
            return (token, user);
        }

        public async Task<(string token, UserView user)> Login(string username, string password)
        {
            var body = await Post<JObject>("/api/auth/login", new { username, password }).ConfigureAwait(false);
            var token = body["token"]?.Value<string>();
            var user = body["user"]?.ToObject<UserView>();
            Token = token;
            User = user;
            return (token, user);
        }

        /// <summary>The signed-in user — the endpoint wraps it: {user: …}.</summary>
        public async Task<UserView> Me(CancellationToken ct = default)
        {
            var body = await Get<JObject>("/api/auth/me", ct).ConfigureAwait(false);
            var token = body?["user"];
            return token == null || token.Type == JTokenType.Null ? null : token.ToObject<UserView>();
        }

        // --- sessions ---
        public Task<JObject> ListSessions(CancellationToken ct = default) => Get<JObject>("/api/sessions", ct);

        public Task<SessionPayload> StartSession(object opts, CancellationToken ct = default) =>
            Post<SessionPayload>("/api/session/start", opts, ct);

        public Task<JObject> LoadCurrentSession(CancellationToken ct = default) => Get<JObject>("/api/session/current", ct);

        public Task<SessionPayload> LoadSession(string id, CancellationToken ct = default) =>
            Get<SessionPayload>($"/api/session/{id}", ct);

        public Task<SessionPayload> JoinSession(string id, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{id}/join", new { }, ct);

        /// <summary>Open lobbies (non-solo, status "lobby") — visible to everyone.</summary>
        public class LobbiesResponse
        {
            [JsonProperty("lobbies")] public List<LobbySummary> Lobbies;
        }

        public async Task<List<LobbySummary>> GetLobbies(CancellationToken ct = default)
        {
            var resp = await Get<LobbiesResponse>("/api/lobbies", ct).ConfigureAwait(false);
            return resp?.Lobbies ?? new List<LobbySummary>();
        }

        public Task<SessionPayload> JoinLobbyByCode(string code, CancellationToken ct = default) =>
            Post<SessionPayload>("/api/lobbies/join-by-code", new { code }, ct);

        /// <summary>Host-only: start the adventure for a ready lobby.</summary>
        public Task<SessionPayload> BeginLobby(string id, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{id}/begin", new { }, ct);

        public Task DeleteSession(string id, CancellationToken ct = default) =>
            Delete<JObject>($"/api/session/{id}", ct);

        // --- gameplay ---
        public Task<SessionPayload> Explore(string sessionId, string hotspotId, Vec2 pos, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/explore", new { id = hotspotId, pos }, ct);

        /// <summary>Note a clue in the case file (the hotspot's refId, not id).</summary>
        public Task<SessionPayload> DiscoverClue(string sessionId, string clueId, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/discover", new { clueId }, ct);

        public Task<SessionPayload> SetScene(string sessionId, string sceneId, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/scene", new { sceneId }, ct);

        public Task<SessionPayload> PerformAction(string sessionId, string kind, object opts = null, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/action", opts ?? new { kind }, ct);

        public Task<SessionPayload> RollDice(string sessionId, int sides, int numDice = 1, int modifier = 0, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/roll", new { sides, numDice, modifier }, ct);

        public Task<SessionPayload> StartCombat(string sessionId, string monster = null, string hotspotId = null, Vec2 playerPos = null, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/combat/start", new { monster, hotspotId, playerPos }, ct);

        public Task<SessionPayload> CombatTurn(string sessionId, string action = "attack", int? movementUsed = null,
            Vec2 playerPos = null, string targetId = null, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/combat/turn", new
            {
                action,
                movementUsed,
                playerPos,
                targetId,
            }, ct);

        public Task<SessionPayload> EndCombat(string sessionId, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/combat/end", new { }, ct);

        public Task<NpcTalkReply> TalkToNpc(string npcId, string message, string sessionId, string characterName, CancellationToken ct = default) =>
            Post<NpcTalkReply>($"/api/npcs/{Uri.EscapeDataString(npcId)}/talk",
                new { message, sessionId, characterName }, ct);

        public Task<JObject> EndNpcTalk(string sessionId, string npcId, CancellationToken ct = default) =>
            Post<JObject>($"/api/session/{sessionId}/talk-end", new { npcId }, ct);

        public Task<SessionPayload> NpcAction(string sessionId, string npcId, string action, string item = null, string mode = null, CancellationToken ct = default) =>
            Post<SessionPayload>($"/api/session/{sessionId}/npc-action", new { npcId, action, item, mode }, ct);

        // --- scenes ---
        public class SceneLayoutsResponse
        {
            [JsonProperty("layouts")] public Dictionary<string, SceneLayout> Layouts;
        }

        public async Task<Dictionary<string, SceneLayout>> GetSceneLayouts(CancellationToken ct = default)
        {
            var resp = await Get<SceneLayoutsResponse>("/api/scenes/layouts", ct).ConfigureAwait(false);
            return resp?.Layouts ?? new Dictionary<string, SceneLayout>();
        }

        // --- sprite presence (the main sync poll) ---
        public Task ReportSprite(string sessionId, float x, float y, string scene, CancellationToken ct = default)
        {
            // Fire-and-forget presence ping (the web client does the same).
            return Request<object>(HttpMethod.Post, $"/api/session/{sessionId}/sprite",
                new { x, y, scene }, ct);
        }

        public Task LeavePlayfield(string sessionId, CancellationToken ct = default) =>
            Request<object>(HttpMethod.Post, $"/api/session/{sessionId}/sprite", new { leave = true }, ct);

        public Task<SpritePollPayload> GetSprites(string sessionId, string revision, CancellationToken ct = default) =>
            Get<SpritePollPayload>($"/api/session/{sessionId}/sprite?revision={Uri.EscapeDataString(revision ?? "")}", ct);

        // --- DM message stream (SSE) ---

        /// <summary>Streams the DM reply for a player message; `onChunk` fires
        /// for each narration delta (may be off the main thread). The stream only
        /// carries deltas — the caller re-fetches the session afterwards (the web
        /// client's sendMessageStream does loadSession for the final payload).</summary>
        public async Task SendMessageStream(string sessionId, string content,
            Action<string> onChunk, CancellationToken ct = default)
        {
            string body = JsonConvert.SerializeObject(new { content });
            using var request = Build(HttpMethod.Post, $"/api/session/{sessionId}/message/stream", body);
            using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct)
                .ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
            {
                string text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
                throw new ApiException((int)response.StatusCode, ExtractError((int)response.StatusCode, text));
            }
            using var stream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false);
            using var reader = new System.IO.StreamReader(stream, Encoding.UTF8);
            string line;
            while ((line = await reader.ReadLineAsync().ConfigureAwait(false)) != null)
            {
                if (!line.StartsWith("data: ")) continue;
                var node = JObject.Parse(line.Substring(6));
                var kind = node["type"]?.Value<string>();
                if (kind == "chunk") onChunk?.Invoke(node["text"]?.Value<string>() ?? "");
                else if (kind == "error") throw new ApiException(500, node["error"]?.Value<string>() ?? "stream error");
                else if (kind == "done") break;
            }
        }
    }
}
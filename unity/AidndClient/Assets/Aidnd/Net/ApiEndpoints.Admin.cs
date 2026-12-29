using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using Aidnd.Client.Net;
using Newtonsoft.Json.Linq;

namespace Aidnd.Client
{
    /// <summary>Admin (world-builder) endpoints — one method per /api/admin/*
    /// call the TS editor makes through clientApi.ts. The server owns all
    /// writes: slugify, normalize, door sync (syncMapDoors on map PUT and
    /// world GET), exit validation. The editor is a pure API client, exactly
    /// like the web editor at /editor.html.</summary>
    public sealed partial class ApiClient
    {
        // --- world ---
        public Task<AdminWorld> GetAdminWorld(CancellationToken ct = default) =>
            Get<AdminWorld>("/api/admin/world", ct);

        // --- maps ---
        public Task<AdminMapResult> CreateAdminMap(object body, CancellationToken ct = default) =>
            Post<AdminMapResult>("/api/admin/maps", body, ct);

        public Task<AdminMapResult> SaveAdminMap(string mapId, object body, CancellationToken ct = default) =>
            Put<AdminMapResult>($"/api/admin/maps/{Uri.EscapeDataString(mapId)}", body, ct);

        public Task<AdminOk> DeleteAdminMap(string mapId, CancellationToken ct = default) =>
            Delete<AdminOk>($"/api/admin/maps/{Uri.EscapeDataString(mapId)}", ct);

        // --- npc library ---
        public Task<AdminNpcResult> CreateAdminNpc(object body, CancellationToken ct = default) =>
            Post<AdminNpcResult>("/api/admin/npcs", body, ct);

        public Task<AdminNpcResult> SaveAdminNpc(string npcId, object body, CancellationToken ct = default) =>
            Put<AdminNpcResult>($"/api/admin/npcs/{Uri.EscapeDataString(npcId)}", body, ct);

        public Task<AdminOk> DeleteAdminNpc(string npcId, CancellationToken ct = default) =>
            Delete<AdminOk>($"/api/admin/npcs/{Uri.EscapeDataString(npcId)}", ct);

        // --- scene playfields ---
        /// <summary>GET auto-creates the default layout and syncs doors for a
        /// location that has one (server-side sceneDoors.ts); layout is null
        /// when the location is not on any map.</summary>
        public async Task<SceneLayout> GetAdminScene(string sceneId, CancellationToken ct = default)
        {
            var resp = await Get<AdminSceneResult>($"/api/admin/scenes/{Uri.EscapeDataString(sceneId)}", ct)
                .ConfigureAwait(false);
            return resp?.Layout;
        }

        public Task<AdminSceneResult> SaveAdminScene(string sceneId, object layout, CancellationToken ct = default) =>
            Put<AdminSceneResult>($"/api/admin/scenes/{Uri.EscapeDataString(sceneId)}", layout, ct);

        public Task<AdminOk> DeleteAdminScene(string sceneId, CancellationToken ct = default) =>
            Delete<AdminOk>($"/api/admin/scenes/{Uri.EscapeDataString(sceneId)}", ct);

        // --- custom sprites & routing (typed when the studio lands in U5) ---
        public Task<JObject> GetAdminSprites(CancellationToken ct = default) =>
            Get<JObject>("/api/admin/sprites", ct);

        public Task<JObject> CreateAdminSprite(object body, CancellationToken ct = default) =>
            Post<JObject>("/api/admin/sprites", body, ct);

        public Task<JObject> SaveAdminSpriteRoutes(object routes, CancellationToken ct = default) =>
            Put<JObject>("/api/admin/sprites/routes", routes, ct);

        public Task<JObject> SaveAdminSprite(string spriteId, object body, CancellationToken ct = default) =>
            Put<JObject>($"/api/admin/sprites/{Uri.EscapeDataString(spriteId)}", body, ct);

        public Task<AdminOk> DeleteAdminSprite(string spriteId, CancellationToken ct = default) =>
            Delete<AdminOk>($"/api/admin/sprites/{Uri.EscapeDataString(spriteId)}", ct);

        // --- monster library ---
        public async Task<List<AdminMonster>> GetAdminMonsters(CancellationToken ct = default)
        {
            var resp = await Get<AdminMonstersResponse>("/api/admin/monsters", ct).ConfigureAwait(false);
            return resp?.Monsters ?? new List<AdminMonster>();
        }

        public Task<AdminMonsterResult> CreateAdminMonster(object body, CancellationToken ct = default) =>
            Post<AdminMonsterResult>("/api/admin/monsters", body, ct);

        public Task<AdminMonsterResult> SaveAdminMonster(string monsterId, object body, CancellationToken ct = default) =>
            Put<AdminMonsterResult>($"/api/admin/monsters/{Uri.EscapeDataString(monsterId)}", body, ct);

        public Task<AdminOk> DeleteAdminMonster(string monsterId, CancellationToken ct = default) =>
            Delete<AdminOk>($"/api/admin/monsters/{Uri.EscapeDataString(monsterId)}", ct);

        // --- clue library ---
        public async Task<(List<AdminClue> clues, List<AdminMystery> mysteries)> GetAdminClues(CancellationToken ct = default)
        {
            var resp = await Get<AdminCluesResponse>("/api/admin/clues", ct).ConfigureAwait(false);
            return (resp?.Clues ?? new List<AdminClue>(), resp?.Mysteries ?? new List<AdminMystery>());
        }

        public Task<AdminClueResult> CreateAdminClue(object body, CancellationToken ct = default) =>
            Post<AdminClueResult>("/api/admin/clues", body, ct);

        public Task<AdminClueResult> SaveAdminClue(string clueId, object body, CancellationToken ct = default) =>
            Put<AdminClueResult>($"/api/admin/clues/{Uri.EscapeDataString(clueId)}", body, ct);

        public Task<AdminOk> DeleteAdminClue(string mysteryId, string clueId, CancellationToken ct = default) =>
            Delete<AdminOk>($"/api/admin/clues/{Uri.EscapeDataString(clueId)}?mystery={Uri.EscapeDataString(mysteryId ?? "")}", ct);

        // --- placement: library entries straight into a room's playfield ---
        public Task<AdminSceneResult> PlaceHotspot(AdminPlacementInput input, CancellationToken ct = default) =>
            Post<AdminSceneResult>("/api/admin/placement", input, ct);

        public Task<AdminSceneResult> UnplaceHotspot(string room, string hotspot, CancellationToken ct = default) =>
            Delete<AdminSceneResult>($"/api/admin/placement?room={Uri.EscapeDataString(room ?? "")}&hotspot={Uri.EscapeDataString(hotspot ?? "")}", ct);
    }
}
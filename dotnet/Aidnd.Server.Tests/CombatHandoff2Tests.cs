using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// Port of scripts/test-combat.ts part 2 (lines 119-170, 238-266): mid-fight
/// death, per-player scenes, save/load roster repair, lobby join, appearance
/// persistence, NPC listen-in transcripts, map fog, and layout light clamps.
/// </summary>
public class CombatHandoff2Tests(CombatFlowFixture fx = null!) : IClassFixture<CombatFlowFixture>
{
    private readonly CombatFlowFixture _fx = fx ?? new CombatFlowFixture();

    private static Vec2 At(double x, double y = 500) => new(x, y);

    [Fact]
    public async Task MidFightDeath_SaveLoadRepair_JoinLobby()
    {
        var a = _fx.SheetA();
        var b = _fx.SheetB();
        var session = _fx.BaseSession(a, b);
        _fx.Engine.Remember(session);
        _fx.Rng.Value = 0.5;

        // b walks into a second fight on 1 HP and dies in the goblins' slots
        b.Stats.Dex = 20;
        b.Hp = 1;
        _fx.Sprites.SetSpritePosition("test", "b", 500, 500, "docks");
        var origin = At(500);
        var source = new CombatSource("docks", "another");
        await _fx.Engine.StartCombat("test", "a", "goblin", source, origin, [], At(600));
        async Task Turn(string id, PlayerCombatAction action, double x, string? target = null) =>
            await _fx.Engine.CombatPlayerAction("test", id, action, 0, At(x), target);
        await Turn("b", PlayerCombatAction.EndTurn, 500);
        await Turn("a", PlayerCombatAction.EndTurn, 600);
        Assert.Equal(0, b.Hp);
        Assert.True(session.Combat!.Active);
        await _fx.Engine.CombatPlayerAction("test", "a", PlayerCombatAction.Dash, 0, At(600));
        Assert.Equal(600, session.Combat.Movement.Max);
        await _fx.Engine.EndCombat("test");

        // Per-player scenes: b moves on, a stays; the save carries both.
        b.Hp = 10;
        await _fx.Engine.SetScene("test", "b", "inn");
        Assert.Equal("docks", _fx.Engine.SceneFor(session, "a"));
        var loaded = _fx.Saves.LoadSession("test");
        Assert.NotNull(loaded);
        Assert.Equal("inn", _fx.Engine.SceneFor(loaded!, "b"));

        // A save that binds two player slots to one roster file gets repaired.
        var shared = a.Clone();
        shared.OwnerId = "a";
        shared.Id = "shared";
        var bShared = shared.Clone();
        bShared.Hp = 6;
        session.Characters.Clear();
        session.Characters["a"] = shared;
        session.Characters["b"] = bShared;
        _fx.Saves.SaveSession(session);
        var repaired = _fx.Saves.LoadSession("test")!;
        Assert.Equal("b", repaired.Characters["b"].OwnerId);
        Assert.NotEqual("shared", repaired.Characters["b"].Id);
        Assert.Equal(6, repaired.Characters["b"].Hp); // clamped to the dying sheet's HP

        // Joining adds the player with their own default sheet.
        await _fx.Engine.JoinLobby("test", "c");
        Assert.Equal("c", session.Characters["c"].OwnerId);
    }

    [Fact]
    public async Task UpdateAppearance_PersistsOnTheRightSheet()
    {
        var a = _fx.SheetA();
        var b = _fx.SheetB();
        var session = _fx.BaseSession(a, b, "looks");
        _fx.Engine.Remember(session);
        var outfit = AppearanceRules.Normalize(new Appearance { Hair = "Braids", Headwear = "Circlet", Tunic = "#392070" });
        await _fx.Engine.UpdateAppearance(session, "b", outfit);
        var loaded = _fx.Saves.LoadSession("looks")!;
        Assert.Equal("Braids", loaded.Characters["b"].Appearance!.Hair);
        Assert.Equal("Circlet", loaded.Characters["b"].Appearance!.Headwear);
        Assert.Equal("#392070", loaded.Characters["b"].Appearance!.Tunic);
        Assert.Null(a.Appearance);
    }

    [Fact]
    public async Task NpcTalks_AccumulateTakeOverExpire()
    {
        var a = _fx.SheetA();
        var b = _fx.SheetB();
        var session = _fx.BaseSession(a, b, "talks");
        session.Combat = null;
        _fx.Engine.Remember(session);

        Task Say(string userId, string username) => _fx.Engine.RecordNpcTalk("talks",
            new SessionEngine.NpcTalkRecord("pippa", "Pippa", userId, username, "Hello", "Welcome!"));

        await Say("a", "Ada");
        Assert.Equal(2, _fx.Engine.ActiveNpcTalks(session)["pippa"].Lines.Count);
        await Say("a", "Ada");
        Assert.Equal(4, _fx.Engine.ActiveNpcTalks(session)["pippa"].Lines.Count);
        // A different speaker takes the conversation over with a fresh transcript.
        await Say("b", "Bea");
        var takeover = _fx.Engine.ActiveNpcTalks(session)["pippa"];
        Assert.Equal("Bea", takeover.Username);
        Assert.Equal(2, takeover.Lines.Count);
        await _fx.Engine.EndNpcTalk("talks", "pippa");
        Assert.Empty(_fx.Engine.ActiveNpcTalks(session));
        // Stale conversations stop being live without a delete.
        await Say("a", "Ada");
        session.NpcTalks!["pippa"].UpdatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - 400_000;
        Assert.Empty(_fx.Engine.ActiveNpcTalks(session));

        // Map fog of war: only the traveller's visited list grows.
        await _fx.Engine.SetScene("talks", "a", "market-square");
        var loaded = _fx.Saves.LoadSession("talks")!;
        Assert.Contains("market-square", loaded.VisitedScenes!["a"]);
        Assert.False(loaded.VisitedScenes.TryGetValue("b", out var bScenes) && bScenes.Contains("market-square"));
    }

    [Fact]
    public void ParseLayout_LightClamps()
    {
        using var hot = JsonDocument.Parse("""{ "id": "x", "light": 2 }""");
        Assert.Equal(1, SceneStore.ParseLayout(hot.RootElement)!.Light);
        using var mid = JsonDocument.Parse("""{ "id": "x", "light": 0.4 }""");
        Assert.Equal(0.4, SceneStore.ParseLayout(mid.RootElement)!.Light);
        using var none = JsonDocument.Parse("""{ "id": "x" }""");
        Assert.Null(SceneStore.ParseLayout(none.RootElement)!.Light);
    }
}
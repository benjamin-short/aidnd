using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// Port of scripts/test-combat.ts part 3 (lines 267-347): hide, view-cone
/// perception, pickpocket, trade, and the brewer's vault exploration chain.
/// </summary>
public class StealthVaultTests(CombatFlowFixture fx = null!) : IClassFixture<CombatFlowFixture>
{
    private readonly CombatFlowFixture _fx = fx ?? new CombatFlowFixture();

    private SavedSession NewSession(string id, params Character[] chars)
    {
        var a = _fx.SheetA();
        var session = _fx.BaseSession(a, _fx.SheetB(), id);
        session.Combat = null;
        session.Flags = [];
        session.UiMessages = [];
        session.Scene = "market-square";
        session.Characters.Clear();
        foreach (var c in chars) session.Characters[c.OwnerId ?? "a"] = c;
        _fx.Engine.Remember(session);
        return session;
    }

    private static Character ThiefSheet(Character a)
    {
        var thief = a.Clone();
        thief.Inventory = ["Health Potion"];
        thief.Stats.Dex = 16;
        return thief;
    }

    [Fact]
    public async Task StealPerceptionTrade_Flow()
    {
        var a = _fx.SheetA();
        var session = NewSession("thief", ThiefSheet(a));
        var thiefSheet = session.Characters["a"];
        _fx.Rng.Value = 0.999; // d20 → 20: every check succeeds

        // Pickpocketing needs close quarters.
        await Assert.ThrowsAsync<InvalidOperationException>(() => _fx.Engine.NpcAction(session, "a",
            new SessionEngine.NpcActionInput { NpcId = "pippa", Action = "steal", Item = "Painted Suns" }));

        var market = _fx.Scenes.LoadSceneLayout("market-square")!;
        var pippaSpot = market.Hotspots.Find(h => h.Id == "npc-pippa")!;
        _fx.Sprites.SetSpritePosition("thief", "a", pippaSpot.X, pippaSpot.Y, "market-square");

        await _fx.Engine.HideCharacter(session, "a", true);
        Assert.Equal(23, session.Hidden!.Roll); // d20 20 + DEX 3

        // Pippa (PP 11) and Ash (PP 16) both fail to notice the 23.
        await _fx.Engine.NpcPerception(session, "a", "pippa");
        await _fx.Engine.NpcPerception(session, "a", "clan-watch");
        Assert.NotNull(session.Hidden);

        await _fx.Engine.NpcAction(session, "a", new SessionEngine.NpcActionInput { NpcId = "pippa", Action = "steal", Item = "Painted Suns" });
        Assert.Contains("Painted Suns", thiefSheet.Inventory);
        Assert.Equal(["Wooden Coins", "Scroll of Bless"], session.NpcState!["pippa"].Inventory);
        await Assert.ThrowsAsync<InvalidOperationException>(() => _fx.Engine.NpcAction(session, "a",
            new SessionEngine.NpcActionInput { NpcId = "pippa", Action = "steal", Item = "Painted Suns" })); // isn't carrying

        // A weak hide gets spotted: perception clears it and tells the party.
        session.Hidden.Roll = 8;
        await _fx.Engine.NpcPerception(session, "a", "clan-watch");
        Assert.Null(session.Hidden);
        Assert.Contains("SPOTTED", session.UiMessages[^1].Chip);

        // Caught in the act: the mark is wary, the item stays, hiding persists.
        await _fx.Engine.HideCharacter(session, "a", true);
        var ashSpot = market.Hotspots.Find(h => h.RefId == "clan-watch")!;
        _fx.Sprites.SetSpritePosition("thief", "a", ashSpot.X, ashSpot.Y, "market-square");
        _fx.Rng.Value = 0.05; // d20 → 2, +3 DEX +5 hidden = 10 vs PP 16
        await _fx.Engine.NpcAction(session, "a", new SessionEngine.NpcActionInput { NpcId = "clan-watch", Action = "steal", Item = "Lockknife" });
        Assert.False(session.NpcState!.ContainsKey("clan-watch")); // the grab failed — nothing moved
        Assert.DoesNotContain("Lockknife", thiefSheet.Inventory);
        Assert.Contains("clan-watch", session.Hidden!.SeenBy);

        // Barter: the broker wants the potion and gives the coin purse.
        await _fx.Engine.NpcAction(session, "a", new SessionEngine.NpcActionInput { NpcId = "clan-broker", Action = "trade", Item = "Health Potion" });
        Assert.Contains("Coin Purse", thiefSheet.Inventory);
        Assert.DoesNotContain("Health Potion", thiefSheet.Inventory);
        Assert.Equal(["Shadow Sigil", "Scroll of Fireball", "Scroll of Hold Person"], session.NpcState["clan-broker"]!.Inventory);
        await Assert.ThrowsAsync<InvalidOperationException>(() => _fx.Engine.NpcAction(session, "a",
            new SessionEngine.NpcActionInput { NpcId = "pippa", Action = "trade", Item = "Painted Suns" })); // no use for
        await Assert.ThrowsAsync<InvalidOperationException>(() => _fx.Engine.NpcAction(session, "a",
            new SessionEngine.NpcActionInput { NpcId = "innkeeper", Action = "steal", Item = "Room Keys" })); // wrong location

        // The base world data is untouched — session state only shadows it.
        var pippa = _fx.Data.LoadWorld().Npcs.Find(n => n.Id == "pippa")!;
        Assert.Equal(["Painted Suns", "Wooden Coins", "Scroll of Bless"], pippa.Inventory);
    }

    [Fact]
    public async Task Vault_SealsTrapChestDrink_Flow()
    {
        var a = _fx.SheetA();
        var b = _fx.SheetB();
        var party = _fx.BaseSession(a, b, "vault");
        party.Combat = null;
        party.Flags = [];
        party.UiMessages = [];
        party.PlayerScenes = new Dictionary<string, string> { ["a"] = "kettle-cellar", ["b"] = "kettle-cellar" };
        a.Hp = 25; a.Inventory = [];
        b.Hp = 25; b.Inventory = [];
        party.Characters.Clear();
        party.Characters["a"] = a;
        party.Characters["b"] = b;
        _fx.Engine.Remember(party);

        var vault = _fx.Scenes.LoadSceneLayout("kettle-cellar")!;
        Task Use(string id, string uid = "a") => _fx.Engine.Explore(party, uid, id,
            vault.Hotspots.Find(h => h.Id == id) is { } h ? new Vec2(h.X, h.Y) : null);

        _fx.Rng.Value = 0; // every roll is 1
        await Use("arrow-west");
        Assert.Equal(24, a.Hp);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Use("arrow-west", "b")); // spent

        await Use("rain");
        await Use("flame", "b"); // wrong order after rain
        Assert.DoesNotContain("cellar:rain", party.Flags);
        await Use("rain");
        await Use("barley", "b");
        await Use("flame");
        Assert.Contains("cellar:open", party.Flags);

        await Assert.ThrowsAsync<InvalidOperationException>(() => Use("vault-chest")); // locked
        party.Flags.Add("slain:kettle-cellar:vault-guard");
        await Use("vault-chest", "b");
        await Assert.ThrowsAsync<InvalidOperationException>(() => Use("vault-chest")); // empty
        Assert.Equal(23, b.Hp); // CON save 1 vs 12 → 1d4 = 1
        Assert.Equal(3, b.Inventory.Count);
        await Use("drink", "b");
        Assert.Equal(27, b.Hp); // 2d4+2 at roll-1 → +4
        Assert.Equal(2, _fx.Saves.LoadSession("vault")!.Characters["b"].Inventory.Count);
    }
}
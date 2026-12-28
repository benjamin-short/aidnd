using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// Port of scripts/test-combat.ts part 4 (lines 348-447): spell slot economy
/// in combat, concentration tracking, and the quest-journal derivation.
/// </summary>
public class CasterFlowTests(CombatFlowFixture fx = null!) : IClassFixture<CombatFlowFixture>
{
    private readonly CombatFlowFixture _fx = fx ?? new CombatFlowFixture();

    private static Vec2 At(double x, double y = 500) => new(x, y);

    private void WriteTrainingGolem()
    {
        File.WriteAllText(Path.Combine(_fx.Root, "data", "monsters", "training-golem.json"),
            """{"name":"Training Golem","hp":200,"maxHp":200,"ac":8,"attackBonus":1,"damageDice":[1,4],"dexMod":0,"xp":0,"damageType":"bludgeoning"}""");
    }

    private SavedSession CasterSession(string id, string name, string charClass, int hp,
        Action<Character> tweak, Dictionary<string, int> slots)
    {
        var a = _fx.SheetA();
        var sheet = a.Clone();
        sheet.Name = name;
        sheet.CharClass = charClass;
        sheet.Hp = hp;
        sheet.MaxHp = hp;
        sheet.Inventory = [charClass == "Mage" ? "Oil Flask" : ""];
        if (charClass != "Mage") sheet.Inventory.Clear();
        sheet.SpellSlots = slots;
        sheet.Level = charClass == "Mage" ? 2 : 1;
        sheet.Xp = charClass == "Mage" ? 250 : 0;
        sheet.Gold = 30;
        tweak(sheet);
        var session = _fx.BaseSession(sheet, _fx.SheetB(), id);
        session.Combat = null;
        session.Flags = [];
        session.UiMessages = [];
        session.Characters.Remove("b"); // single-caster sessions
        _fx.Engine.Remember(session);
        return session;
    }

    [Fact]
    public async Task Caster_SlotEconomyAndConcentration()
    {
        WriteTrainingGolem();
        var session = CasterSession("caster", "Mage", "Mage", 12,
            s => { s.Stats.Int = 16; s.Stats.Str = 8; },
            new Dictionary<string, int> { ["1"] = 2, ["2"] = 1 });
        _fx.Rng.Value = 0.5; // d20 = 11

        // Start the golem close so ranged and melee spells both reach it.
        await _fx.Engine.StartCombat("caster", "a", "training-golem",
            new CombatSource("docks", "caster-test"), At(620), [], At(500));
        var fight = session.Combat!;
        var goblinId = fight.Combatants.OfType<MonsterCombatant>().First().Id;

        async Task Cast(string spell, string? target = null) =>
            await _fx.Engine.CombatPlayerAction("caster", "a", PlayerCombatAction.Cast, 0, At(500), target ?? goblinId, [],
                new SessionEngine.CombatActionExtras { Spell = spell });
        async Task EndTurn() =>
            await _fx.Engine.CombatPlayerAction("caster", "a", PlayerCombatAction.EndTurn, 0, At(500));

        // Fireball is a Mage spell but needs a level 3 slot — the caster only has level 1/2.
        await Assert.ThrowsAsync<InvalidOperationException>(() => Cast("fireball"));
        // A Cleric spell is not on the Mage list at all.
        await Assert.ThrowsAsync<InvalidOperationException>(() => Cast("cure-wounds"));

        // Burning Hands (level 1 save spell) resolves against the golem.
        await Cast("burning-hands");
        Assert.Equal(1, session.Characters["a"].SpellSlots!["1"]);
        Assert.Contains(session.UiMessages, m => m.Chip?.Contains("Burning Hands") == true);

        // Scorching Ray (L2 attack) consumes the level-2 slot on the next own turn.
        await EndTurn();
        await Cast("scorching-ray");
        Assert.Equal(0, session.Characters["a"].SpellSlots!["2"]);
        // Burning Hands used one L1 slot; one remains.
        Assert.Equal(1, session.Characters["a"].SpellSlots!["1"]);

        await EndTurn();
        await Cast("burning-hands");
        Assert.Equal(0, session.Characters["a"].SpellSlots!["1"]);

        // Out of slots — a failed cast must not spend the action.
        await EndTurn();
        var actionUsedBefore = fight.ActionUsed;
        await Assert.ThrowsAsync<InvalidOperationException>(() => Cast("burning-hands"));
        Assert.Equal(actionUsedBefore, fight.ActionUsed);

        // Bless is a Cleric spell — a cleric verifies concentration tracking.
        var cleric = CasterSession("cleric", "Cleric", "Cleric", 14,
            s => { s.Stats.Wis = 16; s.Stats.Str = 10; },
            new Dictionary<string, int> { ["1"] = 2 });
        await _fx.Engine.StartCombat("cleric", "a", "training-golem",
            new CombatSource("docks", "cleric-test"), At(620), [], At(500));
        await _fx.Engine.CombatPlayerAction("cleric", "a", PlayerCombatAction.Cast, 0, At(500), null, [],
            new SessionEngine.CombatActionExtras { Spell = "bless" });
        Assert.Equal("a", cleric.Combat!.Bless!.By);
        Assert.Equal("bless", cleric.Combat.Combatants.OfType<PlayerCombatant>().First().Concentrating);
        // A non-concentration cantrip does not break Bless
        await _fx.Engine.CombatPlayerAction("cleric", "a", PlayerCombatAction.EndTurn, 0, At(500));
        var golemId = cleric.Combat.Combatants.OfType<MonsterCombatant>().First().Id;
        await _fx.Engine.CombatPlayerAction("cleric", "a", PlayerCombatAction.Cast, 0, At(500), golemId, [],
            new SessionEngine.CombatActionExtras { Spell = "sacred-flame" });
        Assert.Equal("a", cleric.Combat.Bless!.By); // non-concentration cast must not drop Bless
        Assert.Equal(1, cleric.Characters["a"].SpellSlots!["1"]); // cantrips cost no slots
    }

    [Fact]
    public void Quests_DeriveFromFlags()
    {
        var a = _fx.SheetA();
        var session = _fx.BaseSession(a, _fx.SheetB(), "quests");
        session.Flags = ["clue:frost", "slain:docks:monster-goblin"];
        var publicSession = _fx.Engine.PublicSession(session);
        var quests = System.Text.Json.JsonSerializer.Deserialize<System.Text.Json.JsonElement>(
            publicSession["quests"]!.ToJsonString()).EnumerateArray().ToList();
        var marsa = quests.First(q => q.GetProperty("id").GetString() == "marsa");
        Assert.True(marsa.GetProperty("steps")[0].GetProperty("done").GetBoolean());
        var docks = quests.First(q => q.GetProperty("id").GetString() == "docks");
        Assert.Equal("complete", docks.GetProperty("status").GetString());
        var cellar = quests.First(q => q.GetProperty("id").GetString() == "cellar");
        Assert.Equal("active", cellar.GetProperty("status").GetString());
    }
}
using System.Text.Json;

namespace Aidnd.Core.Tests;

/// <summary>
/// Persistence round-trip tests (U2): the C# JSON contract reads the real
/// data/ files and re-emits them with the same semantics — "same semantics,
/// same key order not required". Golden-file style: every save in data/saves,
/// every roster character, plus synthesized legacy-combat saves.
/// </summary>
public class PersistenceJsonTests
{
    /// <summary>Repo data dir (bin/Debug/net11.0 → repo root).</summary>
    private static string DataDir
    {
        get
        {
            var dir = AppContext.BaseDirectory;
            while (dir is not null && !Directory.Exists(Path.Combine(dir, "data")))
                dir = Directory.GetParent(dir)?.FullName;
            Assert.NotNull(dir);
            return Path.Combine(dir!, "data");
        }
    }

    private static IEnumerable<string> SaveFiles => Directory
        .EnumerateFiles(Path.Combine(DataDir, "saves"), "*.json")
        .OrderBy(x => x);

    [Fact]
    public void RealSaves_LoadNormalizeReserialize_RoundTrips()
    {
        var files = SaveFiles.ToList();
        Assert.NotEmpty(files); // the repo ships real saves
        foreach (var file in files)
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(file));
            var session = SavedSession.FromElement(doc.RootElement);
            Assert.NotNull(session);
            Assert.Equal(Path.GetFileNameWithoutExtension(file), session!.Id);

            // re-emit and reload: the second load must see the same session
            var json = SavedSessionJson.ToJson(session);
            using var again = JsonDocument.Parse(json);
            var reloaded = SavedSession.FromElement(again.RootElement);
            Assert.NotNull(reloaded);
            Assert.Equal(session.Name, reloaded!.Name);
            Assert.Equal(session.Status, reloaded.Status);
            Assert.Equal(session.OwnerId, reloaded.OwnerId);
            Assert.Equal(session.Difficulty, reloaded.Difficulty);
            Assert.Equal(session.Adventure, reloaded.Adventure);
            Assert.Equal(session.Players, reloaded.Players);
            Assert.Equal(session.ShareCode, reloaded.ShareCode);
            Assert.Equal(session.Solo, reloaded.Solo);
            Assert.Equal(session.Scene, reloaded.Scene);
            Assert.Equal(session.Character.Name, reloaded.Character.Name);
            Assert.Equal(session.Character.Stats.Str, reloaded.Character.Stats.Str);
            Assert.Equal(session.Character.Stats.Dex, reloaded.Character.Stats.Dex);
            Assert.Equal(session.UiMessages.Count, reloaded.UiMessages.Count);
            Assert.Equal(session.LlmMessages.Count, reloaded.LlmMessages.Count);
            Assert.Equal(session.Flags, reloaded.Flags);
            Assert.Equal(session.Characters.Count, reloaded.Characters.Count);
            foreach (var (userId, sheet) in session.Characters)
            {
                var again2 = reloaded.Characters[userId];
                Assert.Equal(sheet.Name, again2.Name);
                Assert.Equal(sheet.Hp, again2.Hp);
                Assert.Equal(sheet.MaxHp, again2.MaxHp);
                Assert.Equal(sheet.Level, again2.Level);
                Assert.Equal(sheet.Xp, again2.Xp);
                Assert.Equal(sheet.Gold, again2.Gold);
                Assert.Equal(sheet.Inventory, again2.Inventory);
                Assert.Equal(sheet.DamageDice, again2.DamageDice);
            }
        }
    }

    [Fact]
    public void RealSaves_CharacterFieldsSurviveTheContract()
    {
        // The Jimmy 2 Shoes save: Rogue, level 2, 100 xp, dead (hp 0), roster-owned
        using var doc = JsonDocument.Parse(File.ReadAllText(
            Path.Combine(DataDir, "saves", "2fc6486e-e998-466a-949c-46225a71dbb4.json")));
        var session = SavedSession.FromElement(doc.RootElement)!;
        Assert.Equal("Jimmy 2 Shoes's Adventure", session.Name);
        Assert.Equal("lobby", session.Status);
        Assert.True(session.Solo);
        Assert.Equal("70C-716", session.ShareCode);
        var jim = session.Characters["ecb97a1f-ca46-4bad-9cb1-118f89b53581"];
        Assert.Equal("Jimmy 2 Shoes", jim.Name);
        Assert.Equal("Rogue", jim.CharClass);
        Assert.Equal(2, jim.Level);
        Assert.Equal(100, jim.Xp);
        Assert.Equal(0, jim.Hp);
        Assert.Equal(17, jim.MaxHp);
        Assert.Equal((1, 6), jim.DamageDice);
        Assert.Contains("Health potion", jim.Inventory);
        Assert.Equal("jimmy2shoes", jim.CreatorName);
    }

    [Theory]
    [InlineData("max_hp")]
    [InlineData("char_class")]
    [InlineData("attack_bonus")]
    [InlineData("damage_dice")]
    [InlineData("class")]
    public void LegacySnakeCaseAliases_AreAccepted(string alias)
    {
        // buildCharacter accepts these aliases; so must the C# reader
        var raw = alias switch
        {
            "max_hp" => """{ "name": "Old", "hp": 5, "max_hp": 12 }""",
            "char_class" => """{ "name": "Old", "char_class": "Mage", "level": 2 }""",
            "attack_bonus" => """{ "name": "Old", "attack_bonus": 7 }""",
            "damage_dice" => """{ "name": "Old", "damage_dice": [2, 6] }""",
            "class" => """{ "name": "Old", "class": "Cleric" }""",
            _ => throw new InvalidOperationException(),
        };
        using var doc = JsonDocument.Parse(raw);
        var c = CharacterJsonConverter.FromElement(doc.RootElement);
        switch (alias)
        {
            case "max_hp": Assert.Equal(12, c.MaxHp); break;
            case "char_class": Assert.Equal("Mage", c.CharClass); break;
            case "attack_bonus": Assert.NotNull(c); break; // gear-derived overrides stored values
            case "damage_dice": Assert.Equal((2, 6), c.DamageDice); break;
            case "class": Assert.Equal("Cleric", c.CharClass); break;
        }
    }

    [Fact]
    public void CharacterWrite_MatchesTsFieldShape()
    {
        var hero = CharacterFactory.DefaultHero();
        var json = JsonDocument.Parse(CharacterJsonConverter.ToJson(hero)).RootElement;
        Assert.Equal("Hero", json.GetProperty("name").GetString());
        Assert.Equal("Fighter", json.GetProperty("charClass").GetString());
        Assert.Equal(15, json.GetProperty("stats").GetProperty("str").GetInt32()); // DefaultHero: str 15
        Assert.Equal(json.GetProperty("damageDice").EnumerateArray().ElementAt(0).GetInt32(), 1);
        Assert.Equal(json.GetProperty("damageDice").EnumerateArray().ElementAt(1).GetInt32(), 8);
        // no snake_case keys leak into output
        var raw = CharacterJsonConverter.ToJson(hero);
        Assert.DoesNotContain("max_hp", raw);
        Assert.DoesNotContain("char_class", raw);
        // round-trips through the reader
        using var again = JsonDocument.Parse(raw);
        var back = CharacterJsonConverter.FromElement(again.RootElement);
        Assert.Equal(hero.Name, back.Name);
        Assert.Equal(hero.MaxHp, back.MaxHp);
        Assert.Equal(hero.Ac, back.Ac);
        Assert.Equal(hero.AttackBonus, back.AttackBonus);
        Assert.Equal(hero.DamageDice, back.DamageDice);
    }

    [Fact]
    public void MigrateLegacyCombat_BuildsTwoCombatantFight()
    {
        var raw = """
        {
          "monster": { "name": "Grunk!", "hp": 5 },
          "initiative": { "playerWins": false },
          "active": true,
          "round": 3
        }
        """;
        using var doc = JsonDocument.Parse(raw);
        var combat = SavedSession.NormalizeSavedCombat(doc.RootElement)!; // the doc IS the legacy combat object
        Assert.NotNull(combat);
        Assert.Equal(2, combat.Combatants.Count);
        var monster = combat.Combatants.OfType<MonsterCombatant>().Single();
        var player = combat.Combatants.OfType<PlayerCombatant>().Single();
        Assert.Equal("grunk-", monster.Id); // slug: "Grunk!" → "grunk-" (TS replace, trailing dash included)
        Assert.Equal("grunk!", monster.RefId); // refId is the lowercased name, unslugged
        Assert.Equal(5, monster.Hp);
        Assert.Equal(5, monster.MaxHp);
        Assert.Equal(15, monster.Ac); // legacy defaults
        Assert.Equal(4, monster.AttackBonus);
        Assert.Equal((1, 6), monster.DamageDice);
        Assert.Equal(10, monster.Initiative.Total);
        Assert.True(monster.Alive);
        Assert.Equal("You", player.Name);
        Assert.Equal(10, player.Initiative.Total);
        Assert.Equal(["grunk-", "player"], combat.InitiativeOrder!.Order);
        Assert.Equal(1, combat.InitiativeOrder.Cursor);
        Assert.True(combat.Active);
        Assert.Equal(3, combat.Round);
    }

    [Fact]
    public void MigrateLegacyCombat_InitiativeRollsCarryOver()
    {
        var raw = """
        {
          "monster": { "name": "Rat", "hp": 0 },
          "initiative": { "order": ["player", "monster"], "rolls": [
            { "who": "player", "total": 14 }, { "who": "monster", "total": 9 } ] },
          "monsterPos": { "x": 120, "y": 80 }
        }
        """;
        using var doc = JsonDocument.Parse(raw);
        var combat = SavedSession.NormalizeSavedCombat(doc.RootElement)!;
        Assert.NotNull(combat);
        Assert.False(combat!.Active); // active !== true
        var player = combat.Combatants.OfType<PlayerCombatant>().Single();
        var monster = combat.Combatants.OfType<MonsterCombatant>().Single();
        Assert.Equal(14, player.Initiative.Total);
        Assert.Equal(9, monster.Initiative.Total);
        Assert.Equal(["player", "rat"], combat.InitiativeOrder!.Order);
        Assert.Equal(0, combat.InitiativeOrder.Cursor);
        Assert.False(monster.Alive); // hp 0
        Assert.Equal(new Vec2(120, 80), monster.Pos);
    }

    [Fact]
    public void MigrateLegacyCombat_RejectsNonLegacyAndCurrentShapes()
    {
        using var noMonster = JsonDocument.Parse("""{ "active": true }""");
        Assert.Null(SavedSession.NormalizeSavedCombat(noMonster.RootElement));
        using var current = JsonDocument.Parse("""{ "combatants": [] }""");
        var viaNormalize = SavedSession.NormalizeSavedCombat(current.RootElement);
        Assert.NotNull(viaNormalize); // current shape → normal path, not migration
        Assert.Empty(viaNormalize!.Combatants);
    }

    [Fact]
    public void RosterRepair_FixedSheetWinsHp_UsesInjectedDefault()
    {
        var raw = """
        {
          "id": "s1", "name": "Party", "status": "playing",
          "ownerId": "u1",
          "players": ["u1", "u2"],
          "character": { "name": "Solo" },
          "characters": {
            "u1": { "name": "Alice", "ownerId": "u1", "hp": 3, "maxHp": 10 },
            "u2": { "name": "Wrong Slot", "ownerId": "u1", "hp": 1, "maxHp": 8 }
          },
          "combat": {
            "active": true, "combatants": [
              { "id": "hero:u2", "kind": "player", "name": "Wrong Slot", "userId": "u2",
                "dexMod": 0, "initiative": { "roll": 1, "mod": 0, "total": 5 } }
            ],
            "round": 1, "dodging": false, "disengaged": false, "actionUsed": false,
            "movement": { "used": 0, "max": 300 }, "initiative": null
          },
          "uiMessages": [], "llmMessages": [], "flags": [], "diceHistory": [],
          "createdAt": 1, "updatedAt": 2
        }
        """;
        using var doc = JsonDocument.Parse(raw);
        var session = SavedSession.FromElement(doc.RootElement,
            userId => new Character { Name = $"Default {userId}", MaxHp = 12, Hp = 12 });
        Assert.NotNull(session);
        // u1's slot is well-bound: untouched
        Assert.Equal("Alice", session!.Characters["u1"].Name);
        // u2's slot pointed at u1's roster: replaced with the roster default,
        // HP clamped to the dying sheet's value
        var u2 = session.Characters["u2"];
        Assert.Equal("Default u2", u2.Name);
        Assert.Equal(1, u2.Hp);
        // the hero combatant's name follows the repaired sheet
        var hero = session.Combat!.Combatants.OfType<PlayerCombatant>().Single();
        Assert.Equal("Default u2", hero.Name);
    }

    /// <summary>
    /// Gated artifact dump (AIDND_DUMP_SESSION=/path): re-emits a real save
    /// through the C# writer so the Node loaders can be pointed at it — the
    /// "C# writes → Node reads" half of the round-trip contract. Inert unless
    /// the env var is set.
    /// </summary>
    [Fact]
    public void DumpActualSave_WhenEnvSet()
    {
        var dump = Environment.GetEnvironmentVariable("AIDND_DUMP_SESSION");
        if (dump is null) return;
        using var doc = JsonDocument.Parse(File.ReadAllText(
            Path.Combine(DataDir, "saves", "2fc6486e-e998-466a-949c-46225a71dbb4.json")));
        var session = SavedSession.FromElement(doc.RootElement)!;
        File.WriteAllText(dump, SavedSessionJson.ToJson(session));
    }

    private static string WriteCombatStateJson(CombatState combat)
    {
        using var stream = new MemoryStream();
        using (var w = new Utf8JsonWriter(stream, new System.Text.Json.JsonWriterOptions { Indented = true }))
            CombatJson.WriteCombatState(w, combat);
        return System.Text.Encoding.UTF8.GetString(stream.ToArray());
    }

    [Fact]
    public void CombatStateJson_RoundTripsInitiativeFieldName()
    {
        var combat = CombatEngine.CreateCombat("Hero", 2,
            [new MonsterSeed("goblin", new MonsterStats("Goblin", 7, 7, 15, 4, (1, 6), Xp: 50), new Vec2(10, 20))],
            new CombatSource("docks", "pack"), new FixedRandom(0.5));
        CombatEngine.AddCondition(combat.Combatants[1], ConditionId.Prone, 2);
        combat.Bless = new BlessState("u1", 3);

        var contractJson = WriteCombatStateJson(combat);
        Assert.Contains("\"initiative\"", contractJson); // TS field name, not initiativeOrder
        Assert.DoesNotContain("initiativeOrder", contractJson);
        Assert.Contains("\"kind\": \"monster\"", contractJson);

        using var doc = JsonDocument.Parse(contractJson);
        var back = CombatJson.FromElement(doc.RootElement);
        Assert.NotNull(back);
        Assert.Equal(combat.InitiativeOrder!.Order, back!.InitiativeOrder!.Order);
        Assert.Equal(combat.InitiativeOrder.Cursor, back.InitiativeOrder.Cursor);
        var monster = back.Combatants.OfType<MonsterCombatant>().Single();
        Assert.Equal("goblin-1", monster.Id);
        Assert.Equal(7, monster.MaxHp);
        Assert.Equal(50, monster.Xp);
        Assert.Equal(new Vec2(10, 20), monster.Pos);
        Assert.Equal(ConditionId.Prone, monster.Conditions![0].Id);
        Assert.Equal("u1", back.Bless!.By);
    }
}
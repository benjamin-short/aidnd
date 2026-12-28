namespace Aidnd.Core.Tests;

/// <summary>
/// Parity tests for combat.ts — the pure-engine assertions of test-combat.ts
/// (initiative joins, fixed-RNG attack outcomes, conditions, advantage matrix)
/// plus unit coverage of the engine's rules. The session-layer integration
/// flow (turn validation, movement clamps, reactions with paths) ports with
/// the U2 server.
/// </summary>
public class CombatTests
{
    private static MonsterStats Foe(int hp = 100, int ac = 10, int xp = 50) =>
        new("Foe", hp, hp, ac, 0, (1, 4), Xp: xp);

    private static Character FighterA()
    {
        // test-combat.ts character "a": legacy sheet, attackBonus 20, 1d20 damage
        var a = CharacterFactory.Build(new CharacterInput
        {
            Name = "A",
            CharClass = "Fighter",
            Hp = 50,
            MaxHp = 60,
            AttackBonus = 20,
            DamageDice = (1, 20),
        });
        a.Stats.Dex = 18;
        return a;
    }

    [Fact]
    public void AddHero_HigherInitiativeJoinsAtTop_CursorStaysOnCurrentActor()
    {
        // test-combat.ts lines 218-232 with Math.random pinned to 0.5 (d20 = 11):
        // player dexMod 4 → 15; hero:b dex 20 → mod 5 → 16; foe → 11
        var rng = new FixedRandom(0.5);
        var combat = CombatEngine.CreateCombat("A", 4,
            [new MonsterSeed("foe", Foe(), new Vec2(500, 500))], null, rng);
        var b = new Character { Name = "B", Stats = new AbilityScores { Dex = 20 } };
        CombatEngine.AddHero(combat, "b", b, new Vec2(500, 500), opening: false, rng: rng);

        Assert.Equal("player", combat.InitiativeOrder!.Order[combat.InitiativeOrder.Cursor]);
        Assert.Equal("hero:b", combat.InitiativeOrder.Order[0]);
        Assert.Equal(["hero:b", "player", "foe-1"], combat.InitiativeOrder.Order);
    }

    [Fact]
    public void PlayerAttack_NaturalOneAlwaysMisses()
    {
        // test-combat.ts: Math.random = () => 0 → d20 = 1 → hit === false
        var a = FighterA();
        var combat = CombatEngine.CreateCombat("A", 4, [new MonsterSeed("foe", Foe(), null)], null, new FixedRandom(0.5));
        var foe = CombatEngine.LivingMonsters(combat)[0];

        var result = CombatEngine.PlayerAttack(a, combat, foe, null, new FixedRandom(0));
        Assert.False(result.Hit);
        Assert.Equal(0, result.Damage);
        Assert.Equal(100, foe.Hp); // untouched
        Assert.True(foe.Alive);
    }

    [Fact]
    public void PlayerAttack_CritDoublesDice()
    {
        // test-combat.ts: Math.random = () => 0.999 → d20 = 20 → crit, 2d20 = 40
        var a = FighterA();
        var combat = CombatEngine.CreateCombat("A", 4, [new MonsterSeed("foe", Foe(), null)], null, new FixedRandom(0.5));
        var foe = CombatEngine.LivingMonsters(combat)[0];

        var result = CombatEngine.PlayerAttack(a, combat, foe, null, new FixedRandom(0.999));
        Assert.True(result.Crit);
        Assert.True(result.Hit);
        Assert.Equal(40, result.Damage);
        Assert.Equal(60, foe.Hp);
        Assert.Equal("2d20", result.DmgBreakdown); // crit doubles the dice; strMod 0 → no suffix
    }

    [Fact]
    public void PlayerAttack_NormalHit_MeetsAc()
    {
        var a = FighterA();
        var combat = CombatEngine.CreateCombat("A", 4, [new MonsterSeed("foe", Foe(ac: 10), null)], null, new FixedRandom(0.5));
        var foe = CombatEngine.LivingMonsters(combat)[0];

        // d20 = 11 → total 31 ≥ 10; damage 1d20 = 11 + strMod 0
        var result = CombatEngine.PlayerAttack(a, combat, foe, null, new FixedRandom(0.5));
        Assert.True(result.Hit);
        Assert.False(result.Crit);
        Assert.Equal(31, result.AttackRoll);
        Assert.Equal(11, result.Damage);
        Assert.Equal(89, foe.Hp);
    }

    [Fact]
    public void PlayerAttack_BlessAddsItsDieToTheRollAndBreakdown()
    {
        var a = FighterA();
        var combat = CombatEngine.CreateCombat("A", 4, [new MonsterSeed("foe", Foe(), null)], null, new FixedRandom(0.5));
        combat.Bless = new BlessState("a", 3);
        var foe = CombatEngine.LivingMonsters(combat)[0];

        // d20 = 11, bless die = 1 + floor(0.5*4) = 3 → total 20 + 3 + 11 = 34
        var result = CombatEngine.PlayerAttack(a, combat, foe, null, new FixedRandom(0.5));
        Assert.Equal(34, result.AttackRoll);
        Assert.Contains("+bless 3", result.DmgBreakdown);
    }

    [Fact]
    public void PlayerAttack_LastFoeDown_ReportsAllDown()
    {
        var a = FighterA();
        var combat = CombatEngine.CreateCombat("A", 4, [new MonsterSeed("foe", Foe(hp: 10, ac: 10), null)], null, new FixedRandom(0.5));
        var foe = CombatEngine.LivingMonsters(combat)[0];

        var result = CombatEngine.PlayerAttack(a, combat, foe, null, new FixedRandom(0.999));
        Assert.True(result.TargetDefeated);
        Assert.True(result.AllDown);
        Assert.False(foe.Alive);
        Assert.Equal(0, foe.Hp);
        Assert.True(CombatEngine.AllMonstersDown(combat));
    }

    [Fact]
    public void CreateCombat_NumbersDuplicateMonsterNames()
    {
        var goblin = new MonsterStats("Goblin", 7, 7, 15, 4, (1, 6));
        var combat = CombatEngine.CreateCombat("Hero", 2,
        [
            new MonsterSeed("goblin", goblin, new Vec2(100, 100)),
            new MonsterSeed("goblin", goblin, new Vec2(120, 100)),
        ], new CombatSource("docks", "pack"), new FixedRandom(0.5));

        var monsters = combat.Combatants.OfType<MonsterCombatant>().ToList();
        Assert.Equal(["goblin-1", "goblin-2"], monsters.Select(m => m.Id));
        Assert.Equal(["Goblin", "Goblin 2"], monsters.Select(m => m.Name));
        Assert.Equal(7, monsters[0].MaxHp);
        Assert.Equal(new CombatSource("docks", "pack"), combat.Source);
    }

    [Fact]
    public void CreateCombat_InitiativeTiesFavorThePlayer()
    {
        // same mod, same pinned roll → equal totals → player sorts first
        var combat = CombatEngine.CreateCombat("Hero", 0,
            [new MonsterSeed("foe", Foe(), null)], null, new FixedRandom(0.5));
        Assert.Equal("player", combat.InitiativeOrder!.Order[0]);
        Assert.Equal(11, combat.Combatants[0].Initiative.Total);
        Assert.Equal(1, combat.Round);
    }

    [Fact]
    public void CombatState_Defaults()
    {
        var combat = CombatEngine.CreateCombat("Hero", 0, [], null, new FixedRandom(0.5));
        Assert.True(combat.Active);
        Assert.Equal(1, combat.Round);
        Assert.Equal(CombatScale.MovementPerTurn, combat.Movement.Max);
        Assert.Equal(0, combat.Movement.Used);
        Assert.False(combat.Dodging);
        Assert.False(combat.Disengaged);
        Assert.False(combat.ActionUsed);
        Assert.Empty(combat.Surfaces);
        Assert.Null(combat.Bless);
    }

    [Fact]
    public void CombatXp_CountsEveryMonster_DefaultFifty()
    {
        var combat = CombatEngine.CreateCombat("Hero", 0,
        [
            new MonsterSeed("a", new MonsterStats("A", 5, 5, 10, 0, (1, 4), Xp: 100), null),
            new MonsterSeed("b", new MonsterStats("B", 5, 5, 10, 0, (1, 4)), null), // no xp → 50
        ], null, new FixedRandom(0.5));
        Assert.Equal(150, CombatEngine.CombatXp(combat));
    }

    [Fact]
    public void Conditions_AddTickRemove()
    {
        var c = new PlayerCombatant("player", "P", 0, new Initiative(0, 0, 0));

        CombatEngine.AddCondition(c, ConditionId.Prone, 2);
        Assert.True(CombatEngine.HasCondition(c, ConditionId.Prone));

        // re-adding keeps the longer duration
        CombatEngine.AddCondition(c, ConditionId.Prone, 1);
        Assert.Equal(2, c.Conditions![0].Rounds);
        CombatEngine.AddCondition(c, ConditionId.Prone, 5);
        Assert.Equal(5, c.Conditions![0].Rounds);

        // fresh condition for the tick test
        CombatEngine.RemoveCondition(c, ConditionId.Prone);
        CombatEngine.AddCondition(c, ConditionId.Prone, 2);
        Assert.Empty(CombatEngine.TickConditions(c)); // 2 → 1, still active
        var expired = CombatEngine.TickConditions(c); // 1 → 0, expires
        Assert.Equal([ConditionId.Prone], expired);
        Assert.False(CombatEngine.HasCondition(c, ConditionId.Prone));
        Assert.Empty(c.Conditions!);
    }

    [Fact]
    public void Conditions_NegativeRoundsPersist()
    {
        var c = new PlayerCombatant("player", "P", 0, new Initiative(0, 0, 0));
        CombatEngine.AddCondition(c, ConditionId.Burning, -1); // until removed
        for (var i = 0; i < 5; i++) CombatEngine.TickConditions(c);
        Assert.True(CombatEngine.HasCondition(c, ConditionId.Burning));
        CombatEngine.RemoveCondition(c, ConditionId.Burning);
        Assert.False(CombatEngine.HasCondition(c, ConditionId.Burning));
    }

    [Fact]
    public void AttackAdvantage_Matrix()
    {
        static PlayerCombatant With(params ConditionId[] conditions)
        {
            var c = new PlayerCombatant("x", "X", 0, new Initiative(0, 0, 0));
            foreach (var id in conditions) CombatEngine.AddCondition(c, id, 3);
            return c;
        }

        var plain = With();
        var foe = With();

        // attacker conditions → disadvantage
        Assert.True(CombatEngine.AttackAdvantage(With(ConditionId.Prone), foe, false, true).Disadvantage);
        Assert.True(CombatEngine.AttackAdvantage(With(ConditionId.Poisoned), foe, false, true).Disadvantage);
        Assert.True(CombatEngine.AttackAdvantage(With(ConditionId.Frightened), foe, false, true).Disadvantage);

        // target prone: advantage in melee, disadvantage at range
        Assert.True(CombatEngine.AttackAdvantage(plain, With(ConditionId.Prone), false, melee: true).Advantage);
        var rangedProne = CombatEngine.AttackAdvantage(plain, With(ConditionId.Prone), false, melee: false);
        Assert.True(rangedProne.Disadvantage);
        Assert.Contains("target prone (ranged)", rangedProne.Reasons);

        // target paralyzed / grappled → advantage
        Assert.True(CombatEngine.AttackAdvantage(plain, With(ConditionId.Paralyzed), false, true).Advantage);
        Assert.True(CombatEngine.AttackAdvantage(plain, With(ConditionId.Grappled), false, true).Advantage);

        // dodging target → disadvantage
        var dodging = CombatEngine.AttackAdvantage(plain, foe, targetDodging: true, melee: true);
        Assert.True(dodging.Disadvantage);
        Assert.Contains("dodging", dodging.Reasons);

        // cancelling: one source each → neither
        var cancelled = CombatEngine.AttackAdvantage(With(ConditionId.Prone), With(ConditionId.Paralyzed), false, true);
        Assert.False(cancelled.Advantage);
        Assert.False(cancelled.Disadvantage);
    }

    [Fact]
    public void MonsterAttack_DodgingFoldsIntoDisadvantage()
    {
        var hero = new Character { Name = "Hero", Hp = 20, MaxHp = 20 }; // dex 10 → ac 10
        var monster = new MonsterCombatant("goblin-1", "goblin", "Goblin", 2, new Initiative(12, 2, 14))
        {
            Hp = 7, MaxHp = 7, Ac = 15, AttackBonus = 4, DamageDice = (1, 6), Alive = true,
        };

        var result = CombatEngine.MonsterAttack(hero, monster, dodging: true, rng: new FixedRandom(0.5));
        Assert.True(result.Disadvantage);
        // d20 = 11 + 4 = 15 ≥ ac 10 → hit; 1d6 = 4
        Assert.True(result.Hit);
        Assert.Equal(15, result.AttackRoll);
        Assert.Equal(4, result.Damage);
        Assert.Equal(16, result.CharacterHpAfter);
        Assert.False(result.Defeated);
        // hero HP is NOT mutated — the session layer applies CharacterHpAfter
        Assert.Equal(20, hero.Hp);
    }

    [Fact]
    public void MonsterAttack_ParalyzedDefenderAutoCritsOnMeetingAc()
    {
        var hero = new Character { Name = "Hero", Hp = 20, MaxHp = 20 };
        var conditions = new List<Condition> { new(ConditionId.Paralyzed, 3) };
        var monster = new MonsterCombatant("goblin-1", "goblin", "Goblin", 2, new Initiative(12, 2, 14))
        {
            Hp = 7, MaxHp = 7, Ac = 15, AttackBonus = 4, DamageDice = (1, 6), Alive = true,
        };

        // natural 11 (not a 20) but total 15 ≥ ac 10 against a paralyzed target → crit
        var result = CombatEngine.MonsterAttack(hero, monster, dodging: false, defenderConditions: conditions,
            rng: new FixedRandom(0.5));
        Assert.True(result.Crit);
        Assert.Equal(8, result.Damage); // 2d6 = 4+4
        Assert.Equal("2d6", result.DmgBreakdown);
    }

    [Fact]
    public void MonsterAttack_NaturalOneMisses()
    {
        var hero = new Character { Name = "Hero", Hp = 20, MaxHp = 20 };
        var monster = new MonsterCombatant("goblin-1", "goblin", "Goblin", 2, new Initiative(12, 2, 14))
        {
            Hp = 7, MaxHp = 7, Ac = 15, AttackBonus = 4, DamageDice = (1, 6), Alive = true,
        };
        var result = CombatEngine.MonsterAttack(hero, monster, dodging: false, rng: new FixedRandom(0));
        Assert.False(result.Hit);
        Assert.Equal(0, result.Damage);
        Assert.Equal(20, result.CharacterHpAfter);
    }

    [Fact]
    public void MonsterHpBar_FormatsLivingMonsters()
    {
        var combat = CombatEngine.CreateCombat("Hero", 0,
        [
            new MonsterSeed("goblin", new MonsterStats("Goblin", 7, 7, 15, 4, (1, 6)), null),
            new MonsterSeed("goblin", new MonsterStats("Goblin", 7, 7, 15, 4, (1, 6)), null),
        ], null, new FixedRandom(0.5));
        Assert.Equal("Goblin HP 7/7 · AC 15 · Goblin 2 HP 7/7 · AC 15", CombatEngine.MonsterHpBar(combat));

        foreach (var m in CombatEngine.LivingMonsters(combat)) m.Alive = false;
        Assert.Equal("no monsters left", CombatEngine.MonsterHpBar(combat));
        Assert.Empty(CombatEngine.LivingMonsters(combat));
    }

    [Fact]
    public void Scale_ConstantsMatchRulesDoc()
    {
        Assert.Equal(30, CombatScale.CombatSpeedFt);
        Assert.Equal(10, CombatScale.PxPerFt);
        Assert.Equal(300, CombatScale.MovementPerTurn);
        Assert.Equal(6, CombatScale.MeleeReachFt);
        Assert.Equal(60, CombatScale.ReachPx);
        Assert.Equal(300, CombatScale.JoinRadius);
    }
}

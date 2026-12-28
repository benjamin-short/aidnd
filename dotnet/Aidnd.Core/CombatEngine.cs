namespace Aidnd.Core;

/// <summary>
/// Port of the combat engine from src/server/combat.ts — Baldur's Gate 3 /
/// D&amp;D 5e rules adapted for aidnd. See data/rules/combat.md for the ruleset.
/// RNG is injectable (the TS original uses Math.random).
/// </summary>
public static class CombatEngine
{
    public static Initiative RollInitiative(int mod, Random? rng = null)
    {
        rng ??= Random.Shared;
        var roll = 1 + rng.Next(20);
        return new Initiative(roll, mod, roll + mod);
    }

    /// <summary>Highest initiative acts first; ties favor the player, then spawn order.</summary>
    public static int CompareInitiative(Combatant a, Combatant b)
    {
        var byTotal = b.Initiative.Total - a.Initiative.Total;
        if (byTotal != 0) return byTotal;
        return (b.Kind == CombatantKind.Player ? 1 : 0) - (a.Kind == CombatantKind.Player ? 1 : 0);
    }

    public static bool HasCondition(Combatant c, ConditionId id) =>
        c.Conditions?.Any(x => x.Id == id && x.Rounds != 0) ?? false;

    public static void AddCondition(Combatant c, ConditionId id, int rounds)
    {
        c.Conditions ??= [];
        var existing = c.Conditions.Find(x => x.Id == id);
        if (existing is not null) existing.Rounds = Math.Max(existing.Rounds, rounds);
        else c.Conditions.Add(new Condition(id, rounds));
    }

    public static void RemoveCondition(Combatant c, ConditionId id)
    {
        if (c.Conditions is not null) c.Conditions = c.Conditions.FindAll(x => x.Id != id);
    }

    /// <summary>Tick condition durations at the start of a combatant's turn; returns expired ids.</summary>
    public static List<ConditionId> TickConditions(Combatant c)
    {
        var expired = new List<ConditionId>();
        if (c.Conditions is null) return expired;
        foreach (var cond in c.Conditions)
        {
            if (cond.Rounds > 0) cond.Rounds -= 1;
            if (cond.Rounds == 0) expired.Add(cond.Id);
        }
        c.Conditions = c.Conditions.FindAll(x => x.Rounds != 0);
        return expired;
    }

    public sealed record AdvantageResult(bool Advantage, bool Disadvantage, List<string> Reasons);

    /// <summary>Advantage/disadvantage for an attack roll from conditions + dodge.</summary>
    public static AdvantageResult AttackAdvantage(Combatant attacker, Combatant target,
        bool targetDodging, bool melee)
    {
        var reasons = new List<string>();
        var adv = 0;
        var dis = 0;
        if (HasCondition(attacker, ConditionId.Prone)) { dis += 1; reasons.Add("prone"); }
        if (HasCondition(attacker, ConditionId.Poisoned)) { dis += 1; reasons.Add("poisoned"); }
        if (HasCondition(attacker, ConditionId.Frightened)) { dis += 1; reasons.Add("frightened"); }
        if (HasCondition(target, ConditionId.Prone))
        {
            if (melee) { adv += 1; reasons.Add("target prone"); }
            else { dis += 1; reasons.Add("target prone (ranged)"); }
        }
        if (HasCondition(target, ConditionId.Paralyzed)) { adv += 1; reasons.Add("target paralyzed"); }
        if (HasCondition(target, ConditionId.Grappled)) { adv += 1; reasons.Add("target grappled"); }
        if (targetDodging) { dis += 1; reasons.Add("dodging"); }
        // Invisible/hidden attackers: caller passes via opts (see PlayerAttackOptions).
        return new AdvantageResult(adv > dis, dis > adv, reasons);
    }

    public static void AddHero(CombatState combat, string userId, Character actor, Vec2 pos,
        bool opening = false, Random? rng = null)
    {
        var init = combat.InitiativeOrder!;
        var current = init.Order[init.Cursor];
        var dexMod = Tools.AbilityMod(actor.Stats.Dex);
        combat.Combatants.Add(new PlayerCombatant($"hero:{userId}", actor.Name, dexMod, RollInitiative(dexMod, rng))
        {
            UserId = userId,
            Pos = new Vec2(pos.X, pos.Y),
            Conditions = [],
            Concentrating = null,
        });
        // Explicit index tiebreak mirrors the TS stable sort (spawn order among equals).
        init.Order = combat.Combatants
            .Select((c, i) => (c, i))
            .OrderByDescending(x => x.c.Initiative.Total)
            .ThenByDescending(x => x.c.Kind == CombatantKind.Player ? 1 : 0)
            .ThenBy(x => x.i)
            .Select(x => x.c.Id)
            .ToList();
        init.Cursor = opening ? 0 : init.Order.IndexOf(current);
    }

    public static CombatState CreateCombat(string playerName, int playerDexMod,
        List<MonsterSeed> monsters, CombatSource? source = null, Random? rng = null)
    {
        rng ??= Random.Shared;
        var player = new PlayerCombatant("player", playerName, playerDexMod, RollInitiative(playerDexMod, rng))
        {
            Conditions = [],
            Concentrating = null,
        };
        // Duplicate monster names get numbered so cards/labels stay distinguishable
        var seen = new Dictionary<string, int>(StringComparer.Ordinal);
        var monsterList = new List<MonsterCombatant>();
        for (var i = 0; i < monsters.Count; i++)
        {
            var seed = monsters[i];
            var baseName = seed.Stats.Name.Length > 0 ? seed.Stats.Name : seed.RefId;
            var n = seen.GetValueOrDefault(baseName) + 1;
            seen[baseName] = n;
            var stats = seed.Stats;
            monsterList.Add(new MonsterCombatant($"{seed.RefId}-{i + 1}", seed.RefId,
                n > 1 ? $"{baseName} {n}" : baseName, stats.DexMod ?? 0, RollInitiative(stats.DexMod ?? 0, rng))
            {
                Hp = stats.Hp,
                MaxHp = stats.MaxHp ?? stats.Hp,
                Ac = stats.Ac,
                AttackBonus = stats.AttackBonus,
                DamageDice = stats.DamageDice,
                DamageType = stats.DamageType,
                Xp = stats.Xp,
                Pos = seed.Pos is { } p ? new Vec2(p.X, p.Y) : null,
                HotspotId = seed.HotspotId,
                Alive = true,
                Conditions = [],
                Concentrating = null,
            });
        }

        var all = new List<Combatant> { player };
        all.AddRange(monsterList);
        var ordered = all
            .Select((c, i) => (c, i))
            .OrderByDescending(x => x.c.Initiative.Total)
            .ThenByDescending(x => x.c.Kind == CombatantKind.Player ? 1 : 0)
            .ThenBy(x => x.i)
            .Select(x => x.c.Id)
            .ToList();

        return new CombatState
        {
            Active = true,
            Combatants = all,
            Round = 1,
            LastAction = null,
            InitiativeOrder = new InitiativeTracker(ordered, 0),
            Dodging = false,
            Disengaged = false,
            ActionUsed = false,
            Movement = new MovementBudget(0, CombatScale.MovementPerTurn),
            Source = source,
            Surfaces = [],
            Bless = null,
        };
    }

    public static List<MonsterCombatant> LivingMonsters(CombatState combat) =>
        combat.Combatants.OfType<MonsterCombatant>().Where(c => c.Alive).ToList();

    public static bool AllMonstersDown(CombatState combat) => LivingMonsters(combat).Count == 0;

    /// <summary>Total XP carried by living (and dead) monsters in this fight.</summary>
    public static int CombatXp(CombatState combat) =>
        combat.Combatants.OfType<MonsterCombatant>().Sum(c => c.Xp ?? 50);

    public sealed class PlayerAttackOptions
    {
        public bool? Hidden { get; set; }
        public bool? Melee { get; set; }
        public Combatant? Attacker { get; set; }
    }

    public sealed record PlayerAttackResult(
        bool Hit,
        int Damage,
        int AttackRoll,
        int[] Rolls,
        int DamageRoll,
        string DmgBreakdown,
        string TargetId,
        int TargetHpAfter,
        bool TargetDefeated,
        bool AllDown,
        bool Advantage,
        bool Disadvantage,
        bool Crit,
        string Weapon,
        string DamageType);

    public static PlayerAttackResult PlayerAttack(Character character, CombatState combat,
        MonsterCombatant target, PlayerAttackOptions? opts = null, Random? rng = null)
    {
        rng ??= Random.Shared;
        opts ??= new PlayerAttackOptions();
        var derived = DerivedStats.DeriveCombat(character);
        var attacker = opts.Attacker ?? new PlayerCombatant("player", character.Name,
            Tools.AbilityMod(character.Stats.Dex), new Initiative(0, 0, 0))
        {
            Conditions = [],
        };
        var melee = opts.Melee ?? !derived.Ranged;
        var adv = AttackAdvantage(attacker, target, targetDodging: false, melee);
        var hidden = opts.Hidden ?? false;
        var advantage = adv.Advantage || hidden;
        var disadvantage = adv.Disadvantage;
        if (hidden) adv.Reasons.Add("hidden");
        // Bless: +1d4 to attack rolls
        var blessDie = combat.Bless is not null ? Tools.RollDice(4, 1, 0, rng) : null;
        var roll = Tools.RollD20(derived.AttackBonus + (blessDie?.Total ?? 0), advantage, disadvantage, rng);
        var crit = roll.Natural == 20 ||
                   (HasCondition(target, ConditionId.Paralyzed) && melee && roll.Total >= target.Ac);
        var hit = crit || (roll.Natural != 1 && roll.Total >= target.Ac);
        var dmgMod = derived.DamageMod;
        var diceCount = derived.DamageDice.Num * (crit ? 2 : 1);
        var dmgRoll = Tools.RollDice(derived.DamageDice.Sides, diceCount, dmgMod, rng);
        var damage = hit ? Math.Max(0, dmgRoll.Total) : 0;
        target.Hp = Math.Max(0, target.Hp - damage);
        target.Alive = target.Hp > 0;

        var modPart = dmgMod != 0 ? $" {(dmgMod >= 0 ? "+" : "")}{dmgMod}" : "";
        var blessPart = blessDie is not null ? $" +bless {blessDie.Total}" : "";
        return new PlayerAttackResult(
            hit,
            damage,
            roll.Total,
            roll.Rolls,
            dmgRoll.Total,
            $"{diceCount}d{derived.DamageDice.Sides}{modPart}{blessPart}",
            target.Id,
            target.Hp,
            !target.Alive,
            AllMonstersDown(combat),
            advantage,
            disadvantage,
            crit,
            derived.WeaponName,
            derived.DamageType);
    }

    public sealed record MonsterAttackResult(
        bool Hit,
        int Damage,
        int AttackRoll,
        /// <summary>d20 results behind the attack roll (two when advantage/disadvantage applies).</summary>
        int[] Rolls,
        int DamageRoll,
        string DmgBreakdown,
        /// <summary>Attacks against a dodging target roll with disadvantage (2d20, lowest).</summary>
        bool Disadvantage,
        bool Advantage,
        int CharacterHpAfter,
        bool Defeated,
        bool Crit);

    /// <summary>Note: does NOT mutate the character's HP — the session layer
    /// applies CharacterHpAfter (same as the TS original).</summary>
    public static MonsterAttackResult MonsterAttack(Character character, MonsterCombatant monster,
        bool dodging, MonsterCombatant? attacker = null, List<Condition>? defenderConditions = null,
        Random? rng = null)
    {
        rng ??= Random.Shared;
        var defender = new PlayerCombatant("player", character.Name,
            Tools.AbilityMod(character.Stats.Dex), new Initiative(0, 0, 0))
        {
            Conditions = defenderConditions ?? [],
        };
        var src = (Combatant)(attacker ?? monster);
        var adv = AttackAdvantage(src, defender, targetDodging: dodging, melee: true);
        // dodging folds into disadvantage via AttackAdvantage
        var roll = Tools.RollD20(monster.AttackBonus, adv.Advantage, adv.Disadvantage, rng);
        var paralyzed = HasCondition(defender, ConditionId.Paralyzed);
        var ac = DerivedStats.DeriveCombat(character).Ac;
        var crit = roll.Natural == 20 || (paralyzed && roll.Total >= ac);
        var hit = crit || (roll.Natural != 1 && roll.Total >= ac);
        var diceCount = monster.DamageDice.Num * (crit ? 2 : 1);
        var dmgRoll = Tools.RollDice(monster.DamageDice.Sides, diceCount, 0, rng);
        var damage = hit ? Math.Max(0, dmgRoll.Total) : 0;
        var characterHpAfter = Math.Max(0, character.Hp - damage);
        return new MonsterAttackResult(
            hit,
            damage,
            roll.Total,
            roll.Rolls,
            dmgRoll.Total,
            $"{diceCount}d{monster.DamageDice.Sides}",
            adv.Disadvantage,
            adv.Advantage,
            characterHpAfter,
            characterHpAfter <= 0,
            crit);
    }

    public static string MonsterHpBar(CombatState combat)
    {
        var living = LivingMonsters(combat);
        var parts = living.Select(m => $"{m.Name} HP {m.Hp}/{m.MaxHp} · AC {m.Ac}").ToList();
        return parts.Count > 0 ? string.Join(" · ", parts) : "no monsters left";
    }
}

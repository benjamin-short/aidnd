namespace Aidnd.Core;

/// <summary>
/// Port of the pure parts of src/server/character.ts (file I/O — load/save/
/// getOrCreateHero — lives in the U2 persistence layer).
/// </summary>
public static class CharacterFactory
{
    public static readonly Dictionary<string, ClassBase> ClassBase = new(StringComparer.Ordinal)
    {
        ["Fighter"] = new(12, 14, (1, 8), 3, "Fighter"),
        ["Rogue"] = new(9, 13, (1, 6), 3, "Rogue"),
        ["Mage"] = new(6, 12, (1, 6), 2, "Mage"),
        ["Cleric"] = new(10, 13, (1, 8), 2, "Cleric"),
    };

    public static readonly Dictionary<string, Dictionary<string, int>> RaceBase = new(StringComparer.Ordinal)
    {
        ["Human"] = [],
        ["Elf"] = new() { ["dex"] = 2, ["int"] = 1 },
        ["Dwarf"] = new() { ["con"] = 2, ["str"] = 1 },
        ["Orc"] = new() { ["str"] = 2, ["con"] = 1 },
        ["Mystic"] = new() { ["int"] = 2, ["wis"] = 1 },
    };

    /// <summary>Port of buildCharacter: fills defaults, auto-equips recognizable
    /// inventory gear, then refreshes sheet combat fields from gear.</summary>
    public static Character Build(CharacterInput? input = null, Random? rng = null)
    {
        input ??= new CharacterInput();
        var hp = input.Hp ?? 10;
        var level = input.Level ?? 1;
        var charClass = input.CharClass ?? "Fighter";

        var built = new Character
        {
            Id = input.Id,
            Appearance = input.Appearance is not null ? AppearanceRules.Normalize(input.Appearance) : null,
            Name = input.Name ?? "Unnamed",
            Race = input.Race ?? "Human",
            CharClass = charClass,
            Stats = MergeStats(input.Stats),
            Skills = input.Skills is null ? [] : new Dictionary<string, int>(input.Skills),
            Inventory = input.Inventory is null ? [] : [.. input.Inventory],
            Hp = hp,
            MaxHp = input.MaxHp ?? hp,
            Ac = input.Ac ?? 10,
            AttackBonus = input.AttackBonus ?? 0,
            DamageDice = input.DamageDice ?? (1, 6),
            OwnerId = input.OwnerId,
            CreatorName = input.CreatorName,
            CreatedAt = input.CreatedAt,
            Bio = input.Bio,
            Level = level,
            Xp = input.Xp ?? 0,
            Equipped = input.Equipped ?? DefaultEquipped(input),
            SpellSlots = input.SpellSlots ?? SpellSlotsFor(charClass, level),
            Gold = input.Gold ?? 25,
        };

        // Gear-driven stats: armor sets AC, weapons set attack/damage dice.
        var derived = DerivedStats.DeriveCombat(built);
        built.Ac = derived.Ac;
        built.AttackBonus = derived.AttackBonus;
        built.DamageDice = derived.DamageDice;
        return built;
    }

    private static AbilityScores MergeStats(AbilityScores? stats)
    {
        var merged = new AbilityScores();
        if (stats is null) return merged;
        merged.Str = stats.Str;
        merged.Dex = stats.Dex;
        merged.Con = stats.Con;
        merged.Int = stats.Int;
        merged.Wis = stats.Wis;
        merged.Cha = stats.Cha;
        return merged;
    }

    /// <summary>Auto-equip the first recognizable weapon/armor/shield in inventory
    /// (case-insensitive). Null when nothing recognizable is carried.</summary>
    public static EquippedGear? DefaultEquipped(CharacterInput input)
    {
        var inv = input.Inventory ?? [];
        string? Find(string name) => inv.Find(i => string.Equals(i, name, StringComparison.OrdinalIgnoreCase));
        var equipped = new EquippedGear
        {
            Weapon = Find("Longsword") ?? Find("Shortsword") ?? Find("Quarterstaff") ?? Find("Mace") ?? Find("Dagger") ?? Find("Handaxe"),
            Armor = Find("Chain Mail") ?? Find("Chain Shirt") ?? Find("Leather Armor"),
            Shield = Find("Shield"),
        };
        return equipped.Weapon is not null || equipped.Armor is not null || equipped.Shield is not null ? equipped : null;
    }

    /// <summary>Spell slots for a class at a level — 5e-ish, trimmed to levels 1-3.
    /// Null for non-casters.</summary>
    public static Dictionary<string, int>? SpellSlotsFor(string charClass, int level)
    {
        var lvl = Math.Max(1, Math.Min(5, level));
        var table = new Dictionary<string, int[][]>(StringComparer.OrdinalIgnoreCase)
        {
            // index 0 = level 1 slots, 1 = level 2, 2 = level 3
            ["mage"] = [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
            ["cleric"] = [[2, 3, 4, 4, 4], [0, 2, 3, 3, 3], [0, 0, 2, 3, 3]],
        };
        if (!table.TryGetValue(charClass, out var t)) return null;
        var output = new Dictionary<string, int>();
        for (var i = 0; i < 3; i++)
        {
            var n = t[i][lvl - 1];
            if (n > 0) output[(i + 1).ToString()] = n;
        }
        return output;
    }

    public static Character DefaultHero() => Build(new CharacterInput
    {
        Name = "Hero",
        Race = "Human",
        CharClass = "Fighter",
        Stats = new AbilityScores { Str = 15, Dex = 14, Con = 13, Int = 10, Wis = 12, Cha = 8 },
        Hp = 12,
        Ac = 14,
        AttackBonus = 3,
        DamageDice = (1, 8),
        Inventory = ["longsword", "shield", "traveler's pack"],
    });

    /// <summary>4d6 drop lowest, with injectable RNG.</summary>
    public static int Roll4d6DropLowest(Random? rng = null)
    {
        rng ??= Random.Shared;
        var rolls = new int[4];
        for (var i = 0; i < 4; i++) rolls[i] = 1 + rng.Next(6);
        Array.Sort(rolls);
        return rolls[1] + rolls[2] + rolls[3];
    }

    public static AbilityScores RollStats(string race = "Human", Random? rng = null)
    {
        RaceBase.TryGetValue(race, out var raceBonus);
        raceBonus ??= [];
        var output = new AbilityScores
        {
            Str = Roll4d6DropLowest(rng),
            Dex = Roll4d6DropLowest(rng),
            Con = Roll4d6DropLowest(rng),
            Int = Roll4d6DropLowest(rng),
            Wis = Roll4d6DropLowest(rng),
            Cha = Roll4d6DropLowest(rng),
        };
        // TS adds race bonuses only when truthy (non-zero)
        if (raceBonus.GetValueOrDefault("str") is > 0) output.Str += raceBonus["str"];
        if (raceBonus.GetValueOrDefault("dex") is > 0) output.Dex += raceBonus["dex"];
        if (raceBonus.GetValueOrDefault("con") is > 0) output.Con += raceBonus["con"];
        if (raceBonus.GetValueOrDefault("int") is > 0) output.Int += raceBonus["int"];
        if (raceBonus.GetValueOrDefault("wis") is > 0) output.Wis += raceBonus["wis"];
        if (raceBonus.GetValueOrDefault("cha") is > 0) output.Cha += raceBonus["cha"];
        return output;
    }

    /// <summary>Port of createCharacter: class base + CON-scaled HP + STR attack
    /// bonus + starting kit, merged over rolled (or given) stats before deriving.</summary>
    public static Character CreateCharacter(string name, string? race = null, string? charClass = null,
        AbilityScores? stats = null, Appearance? appearance = null, Random? rng = null)
    {
        race ??= "Human";
        charClass ??= "Fighter";
        var classDef = ClassBase.GetValueOrDefault(charClass) ?? ClassBase["Fighter"];
        // Merge partial stats over the defaults BEFORE deriving HP/attack bonus,
        // so { dex: 16 } doesn't poison con/str-derived numbers.
        var finalStats = stats is not null
            ? MergeStats(stats)
            : RollStats(race, rng);
        var conMod = Tools.AbilityMod(finalStats.Con);
        var maxHp = Math.Max(1, classDef.MaxHp + conMod * 2);
        var kits = new Dictionary<string, string[]>(StringComparer.Ordinal)
        {
            ["Fighter"] = ["Longsword", "Shield", "Chain Shirt", "Traveler's Pack"],
            ["Rogue"] = ["Shortsword", "Dagger", "Leather Armor", "Traveler's Pack"],
            ["Mage"] = ["Quarterstaff", "Traveler's Pack"],
            ["Cleric"] = ["Mace", "Shield", "Chain Shirt", "Traveler's Pack"],
        };
        return Build(new CharacterInput
        {
            Appearance = appearance,
            Name = name.Trim() is { Length: > 0 } trimmed ? trimmed : "Wanderer",
            Race = race,
            CharClass = charClass,
            Stats = finalStats,
            Hp = maxHp,
            Ac = classDef.Ac,
            AttackBonus = classDef.AttackBonus + Tools.AbilityMod(finalStats.Str),
            DamageDice = classDef.DamageDice,
            Inventory = (kits.GetValueOrDefault(charClass) ?? ["Traveler's Pack"]).ToList(),
        }, rng);
    }
}

public sealed record ClassBase(int MaxHp, int Ac, (int Num, int Sides) DamageDice, int AttackBonus, string Label);

namespace Aidnd.Core;

/// <summary>Port of the TS AbilityScores type. Mutable — tests and the
/// session layer tweak individual scores (e.g. a.stats.dex = 18).</summary>
public sealed class AbilityScores
{
    public int Str { get; set; } = 10;
    public int Dex { get; set; } = 10;
    public int Con { get; set; } = 10;
    public int Int { get; set; } = 10;
    public int Wis { get; set; } = 10;
    public int Cha { get; set; } = 10;

    /// <summary>Access by ability key ("str".."cha"); unknown keys read as 0.</summary>
    public int Get(string key) => key.ToLowerInvariant() switch
    {
        "str" => Str,
        "dex" => Dex,
        "con" => Con,
        "int" => Int,
        "wis" => Wis,
        "cha" => Cha,
        _ => 0,
    };
}

/// <summary>Equipped gear slots (item display names).</summary>
public sealed class EquippedGear
{
    public string? Weapon { get; set; }
    public string? Armor { get; set; }
    public string? Shield { get; set; }

    public bool AnySet => Weapon is not null || Armor is not null || Shield is not null;
}

/// <summary>Port of the TS Character type. Sheet-facing combat fields
/// (Ac, AttackBonus, DamageDice) are refreshed from gear by Derived.</summary>
public sealed class Character
{
    public string? Id { get; set; }
    public Appearance? Appearance { get; set; }
    public string Name { get; set; } = "Unnamed";
    public string Race { get; set; } = "Human";
    public string CharClass { get; set; } = "Fighter";
    public AbilityScores Stats { get; set; } = new();
    public Dictionary<string, int> Skills { get; set; } = new();
    public List<string> Inventory { get; set; } = [];
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Ac { get; set; }
    public int AttackBonus { get; set; }
    /// <summary>(numDice, sides) — e.g. (1, 8) for 1d8.</summary>
    public (int Num, int Sides) DamageDice { get; set; } = (1, 6);
    public string? OwnerId { get; set; }
    public string? CreatorName { get; set; }
    public long? CreatedAt { get; set; }
    public string? Bio { get; set; }
    public int Level { get; set; } = 1;
    public int Xp { get; set; }
    public EquippedGear? Equipped { get; set; }
    /// <summary>Spell slots remaining, keyed by level ("1".."3") — casters only.</summary>
    public Dictionary<string, int>? SpellSlots { get; set; }
    public int? Gold { get; set; }

    public Character Clone() => new()
    {
        Id = Id,
        Appearance = Appearance,
        Name = Name,
        Race = Race,
        CharClass = CharClass,
        Stats = new AbilityScores { Str = Stats.Str, Dex = Stats.Dex, Con = Stats.Con, Int = Stats.Int, Wis = Stats.Wis, Cha = Stats.Cha },
        Skills = new Dictionary<string, int>(Skills),
        Inventory = [.. Inventory],
        Hp = Hp,
        MaxHp = MaxHp,
        Ac = Ac,
        AttackBonus = AttackBonus,
        DamageDice = DamageDice,
        OwnerId = OwnerId,
        CreatorName = CreatorName,
        CreatedAt = CreatedAt,
        Bio = Bio,
        Level = Level,
        Xp = Xp,
        Equipped = Equipped is null ? null : new EquippedGear { Weapon = Equipped.Weapon, Armor = Equipped.Armor, Shield = Equipped.Shield },
        SpellSlots = SpellSlots is null ? null : new Dictionary<string, int>(SpellSlots),
        Gold = Gold,
    };
}

/// <summary>
/// Port of CharacterInput (canonical fields only — the snake_case aliases in
/// the TS original (max_hp, attack_bonus, damage_dice, char_class, class) are
/// a JSON-binding concern handled by the U2 persistence layer).
/// </summary>
public sealed class CharacterInput
{
    public string? Id { get; set; }
    public Appearance? Appearance { get; set; }
    public string? Name { get; set; }
    public string? Race { get; set; }
    public string? CharClass { get; set; }
    public AbilityScores? Stats { get; set; }
    public Dictionary<string, int>? Skills { get; set; }
    public List<string>? Inventory { get; set; }
    public int? Hp { get; set; }
    public int? MaxHp { get; set; }
    public int? Ac { get; set; }
    public int? AttackBonus { get; set; }
    public (int Num, int Sides)? DamageDice { get; set; }
    public string? OwnerId { get; set; }
    public string? CreatorName { get; set; }
    public long? CreatedAt { get; set; }
    public string? Bio { get; set; }
    public int? Level { get; set; }
    public int? Xp { get; set; }
    public EquippedGear? Equipped { get; set; }
    public Dictionary<string, int>? SpellSlots { get; set; }
    public int? Gold { get; set; }
}

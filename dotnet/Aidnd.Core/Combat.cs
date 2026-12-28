namespace Aidnd.Core;

/// <summary>Port of the combat model types from src/server/combat.ts.
/// Deliberately mutable (the TS engine mutates combatants in place).</summary>

public enum ConditionId { Prone, Grappled, Poisoned, Frightened, Paralyzed, Burning }

public sealed class Condition(ConditionId id, int rounds)
{
    public ConditionId Id { get; set; } = id;
    /// <summary>Rounds remaining; negative = until removed.</summary>
    public int Rounds { get; set; } = rounds;
}

public enum SurfaceKind { Oil, Fire }

/// <summary>Mutable: burning surfaces tick down and oil ignites in place (TS parity).</summary>
public sealed class Surface(string id, SurfaceKind kind, double x, double y, double r,
    /// <summary>Rounds until the surface burns out (fire only).</summary>
    int rounds)
{
    public string Id { get; set; } = id;
    public SurfaceKind Kind { get; set; } = kind;
    public double X { get; set; } = x;
    public double Y { get; set; } = y;
    public double R { get; set; } = r;
    public int Rounds { get; set; } = rounds;
}

public sealed record Vec2(double X, double Y);

/// <summary>One action per turn, BG3-style. EndTurn advances initiative.</summary>
public enum PlayerCombatAction
{
    Attack, Move, SkipOffline, SecondWind, Dash, Disengage, Dodge, EndTurn, Cast, Oil, UseItem,
}

public enum CombatantKind { Player, Monster }

public enum LastActionKind { Player, Monster }

public sealed record Initiative(int Roll, int Mod, int Total);

public abstract class Combatant(string id, CombatantKind kind, string name, int dexMod, Initiative initiative)
{
    public string Id { get; set; } = id;
    public CombatantKind Kind { get; } = kind;
    public string Name { get; set; } = name;
    public int DexMod { get; set; } = dexMod;
    public Initiative Initiative { get; set; } = initiative;
    public List<Condition>? Conditions { get; set; }
    /// <summary>Spell id being concentrated on, if any.</summary>
    public string? Concentrating { get; set; }
}

public sealed class PlayerCombatant : Combatant
{
    public PlayerCombatant(string id, string name, int dexMod, Initiative initiative)
        : base(id, CombatantKind.Player, name, dexMod, initiative) { }

    public string? UserId { get; set; }
    public Vec2? Pos { get; set; }
    public bool Dodging { get; set; }
    public bool WindUsed { get; set; }
    /// <summary>Bonus action spent this turn (Second Wind / item use).</summary>
    public bool BonusUsed { get; set; }
    /// <summary>Reaction spent this round (opportunity attack).</summary>
    public bool ReactionUsed { get; set; }
}

public sealed class MonsterCombatant : Combatant
{
    public MonsterCombatant(string id, string refId, string name, int dexMod, Initiative initiative)
        : base(id, CombatantKind.Monster, name, dexMod, initiative)
    {
        RefId = refId;
    }

    /// <summary>Monster data id (data/monsters/&lt;id&gt;.json).</summary>
    public string RefId { get; set; }
    public int Hp { get; set; }
    public int MaxHp { get; set; }
    public int Ac { get; set; }
    public int AttackBonus { get; set; }
    public (int Num, int Sides) DamageDice { get; set; }
    public string? DamageType { get; set; }
    public int? Xp { get; set; }
    /// <summary>
    /// Where it stands in the scene (world px); moves toward the player on its
    /// slot. Null for practice fights — a set piece with no reach checks.
    /// </summary>
    public Vec2? Pos { get; set; }
    /// <summary>The hotspot this monster came from (the encounter's origin).</summary>
    public string? HotspotId { get; set; }
    public bool Alive { get; set; } = true;
    public bool Reacted { get; set; }
}

/// <summary>Speed 30 ft at 10 world px per ft (see data/rules/combat.md).</summary>
public static class CombatScale
{
    public const int CombatSpeedFt = 30;
    public const int PxPerFt = 10;
    public const int MovementPerTurn = CombatSpeedFt * PxPerFt;
    /// <summary>Melee reach: 6 ft at playfield scale (60 world px).</summary>
    public const int MeleeReachFt = 6;
    public const int ReachPx = MeleeReachFt * PxPerFt;
    /// <summary>Session players within this many px of a fight join automatically.</summary>
    public const int JoinRadius = 300;
}

public sealed record CombatSource(string Scene, string HotspotId);

public sealed record BlessState(string By, int Rounds);

public sealed class MovementBudget(int used, int max)
{
    public int Used { get; set; } = used;
    public int Max { get; set; } = max;
}

/// <summary>Initiative order (combatant ids), highest total first, ties favoring
/// the player; rolled once at combat start. Cursor indexes whose slot is next;
/// the round advances when the cursor wraps.</summary>
public sealed class InitiativeTracker(List<string> order, int cursor)
{
    public List<string> Order { get; set; } = order;
    public int Cursor { get; set; } = cursor;
}

public sealed class CombatState
{
    public string? LastExchange { get; set; }
    public bool Active { get; set; }
    /// <summary>The player plus every monster in the encounter, in spawn order.</summary>
    public List<Combatant> Combatants { get; set; } = [];
    public int Round { get; set; } = 1;
    public LastActionKind? LastAction { get; set; }
    [System.Text.Json.Serialization.JsonPropertyName("initiative")]
    public InitiativeTracker? InitiativeOrder { get; set; }
    /// <summary>Dodge: attacks against the player have disadvantage until their next turn.</summary>
    public bool Dodging { get; set; }
    /// <summary>Disengage: movement doesn't provoke opportunity attacks this turn.</summary>
    public bool Disengaged { get; set; }
    /// <summary>The player's one action for this turn is spent.</summary>
    public bool ActionUsed { get; set; }
    public MovementBudget Movement { get; set; } = new(0, CombatScale.MovementPerTurn);
    /// <summary>World encounter this fight came from; null for practice fights.</summary>
    public CombatSource? Source { get; set; }
    public List<Surface> Surfaces { get; set; } = [];
    /// <summary>Bless: attack/save bonus dice for the party until concentration drops.</summary>
    public BlessState? Bless { get; set; }
}

public sealed record MonsterStats(
    string Name,
    int Hp,
    int? MaxHp,
    int Ac,
    int AttackBonus,
    (int Num, int Sides) DamageDice,
    /// <summary>DEX modifier for initiative rolls (from the monster file).</summary>
    int? DexMod = null,
    string? Notes = null,
    /// <summary>XP awarded per monster of this type when the fight is won.</summary>
    int? Xp = null,
    string? DamageType = null);

/// <summary>A monster to place into a fresh fight.</summary>
public sealed record MonsterSeed(string RefId, MonsterStats Stats, Vec2? Pos, string? HotspotId = null);

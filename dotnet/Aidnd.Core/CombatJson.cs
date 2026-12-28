using System.Text.Json;
using System.Text.Json.Serialization;

namespace Aidnd.Core;

/// <summary>
/// JSON contract for combat state: combatants carry a `kind` discriminator
/// ("player"/"monster") exactly like the TS Combatant union; the tracker
/// serializes under the `initiative` field name (see CombatState).
/// </summary>
public static class CombatJson
{
    public static CombatState? FromElement(JsonElement el)
    {
        if (el.ValueKind != JsonValueKind.Object) return null;
        var state = new CombatState
        {
            LastExchange = Str(el, "lastExchange"),
            Active = Bool(el, "active"),
            Round = Int(el, "round") ?? 1,
            Dodging = Bool(el, "dodging"),
            Disengaged = Bool(el, "disengaged"),
            ActionUsed = Bool(el, "actionUsed"),
        };
        if (el.TryGetProperty("lastAction", out var la) && la.ValueKind == JsonValueKind.String)
            state.LastAction = la.GetString() == "monster" ? LastActionKind.Monster : LastActionKind.Player;
        if (el.TryGetProperty("initiative", out var init) && init.ValueKind == JsonValueKind.Object)
        {
            var order = init.TryGetProperty("order", out var o) && o.ValueKind == JsonValueKind.Array
                ? o.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
                : [];
            state.InitiativeOrder = new InitiativeTracker(order, Int(init, "cursor") ?? 0);
        }
        if (el.TryGetProperty("movement", out var mv) && mv.ValueKind == JsonValueKind.Object)
            state.Movement = new MovementBudget(Int(mv, "used") ?? 0, Int(mv, "max") ?? CombatScale.MovementPerTurn);
        if (el.TryGetProperty("source", out var src) && src.ValueKind == JsonValueKind.Object)
            state.Source = new CombatSource(Str(src, "scene") ?? "", Str(src, "hotspotId") ?? "");
        if (el.TryGetProperty("bless", out var bless) && bless.ValueKind == JsonValueKind.Object)
            state.Bless = new BlessState(Str(bless, "by") ?? "", Int(bless, "rounds") ?? 0);
        if (el.TryGetProperty("surfaces", out var surfaces) && surfaces.ValueKind == JsonValueKind.Array)
        {
            foreach (var s in surfaces.EnumerateArray())
            {
                if (s.ValueKind != JsonValueKind.Object) continue;
                state.Surfaces.Add(new Surface(
                    Str(s, "id") ?? "",
                    Str(s, "kind") == "fire" ? SurfaceKind.Fire : SurfaceKind.Oil,
                    Dbl(s, "x") ?? 0, Dbl(s, "y") ?? 0, Dbl(s, "r") ?? 0,
                    Int(s, "rounds") ?? 0));
            }
        }
        if (el.TryGetProperty("combatants", out var list) && list.ValueKind == JsonValueKind.Array)
        {
            foreach (var c in list.EnumerateArray())
            {
                var combatant = CombatantFromElement(c);
                if (combatant is not null) state.Combatants.Add(combatant);
            }
        }
        return state;
    }

    public static Combatant? CombatantFromElement(JsonElement el)
    {
        if (el.ValueKind != JsonValueKind.Object) return null;
        var kind = Str(el, "kind");
        var id = Str(el, "id") ?? "";
        var name = Str(el, "name") ?? "";
        var dexMod = Int(el, "dexMod") ?? 0;
        var init = el.TryGetProperty("initiative", out var i) && i.ValueKind == JsonValueKind.Object
            ? new Initiative(Int(i, "roll") ?? 0, Int(i, "mod") ?? 0, Int(i, "total") ?? 0)
            : new Initiative(0, 0, 0);
        List<Condition>? conditions = null;
        if (el.TryGetProperty("conditions", out var conds) && conds.ValueKind == JsonValueKind.Array)
        {
            conditions = [];
            foreach (var c in conds.EnumerateArray())
            {
                if (c.ValueKind != JsonValueKind.Object) continue;
                var cid = ParseCondition(Str(c, "id"));
                if (cid.HasValue) conditions.Add(new Condition(cid.Value, Int(c, "rounds") ?? 0));
            }
        }
        string? concentrating = Str(el, "concentrating");
        Vec2? Pos() => el.TryGetProperty("pos", out var p) && p.ValueKind == JsonValueKind.Object
            ? new Vec2(Dbl(p, "x") ?? 0, Dbl(p, "y") ?? 0) : null;

        if (kind == "player")
        {
            return new PlayerCombatant(id, name, dexMod, init)
            {
                UserId = Str(el, "userId"),
                Pos = Pos(),
                Dodging = Bool(el, "dodging"),
                WindUsed = Bool(el, "windUsed"),
                BonusUsed = Bool(el, "bonusUsed"),
                ReactionUsed = Bool(el, "reactionUsed"),
                Conditions = conditions,
                Concentrating = concentrating,
            };
        }
        var monster = new MonsterCombatant(id, Str(el, "refId") ?? "", name, dexMod, init)
        {
            Hp = Int(el, "hp") ?? 0,
            MaxHp = Int(el, "maxHp") ?? 0,
            Ac = Int(el, "ac") ?? 0,
            AttackBonus = Int(el, "attackBonus") ?? 0,
            DamageType = Str(el, "damageType"),
            Pos = Pos(),
            HotspotId = Str(el, "hotspotId"),
            Alive = Bool(el, "alive"),
            Reacted = Bool(el, "reacted"),
            Conditions = conditions,
            Concentrating = concentrating,
        };
        if (el.TryGetProperty("damageDice", out var dd) && dd.ValueKind == JsonValueKind.Array)
        {
            var arr = dd.EnumerateArray().ToArray();
            if (arr.Length >= 2) monster.DamageDice = (arr[0].GetInt32(), arr[1].GetInt32());
        }
        if (el.TryGetProperty("xp", out var xp) && xp.ValueKind == JsonValueKind.Number && xp.TryGetInt32(out var x))
            monster.Xp = x;
        return monster;
    }

    public static ConditionId? ParseCondition(string? id) => id switch
    {
        "prone" => ConditionId.Prone,
        "grappled" => ConditionId.Grappled,
        "poisoned" => ConditionId.Poisoned,
        "frightened" => ConditionId.Frightened,
        "paralyzed" => ConditionId.Paralyzed,
        "burning" => ConditionId.Burning,
        _ => null,
    };

    public static void WriteCombatState(Utf8JsonWriter w, CombatState state)
    {
        w.WriteStartObject();
        if (state.LastExchange is not null) w.WriteString("lastExchange", state.LastExchange);
        w.WriteBoolean("active", state.Active);
        w.WritePropertyName("combatants");
        w.WriteStartArray();
        foreach (var c in state.Combatants) WriteCombatant(w, c);
        w.WriteEndArray();
        w.WriteNumber("round", state.Round);
        w.WriteString("lastAction", state.LastAction == LastActionKind.Monster ? "monster" : "player");
        w.WritePropertyName("initiative");
        if (state.InitiativeOrder is { } t)
        {
            w.WriteStartObject();
            w.WritePropertyName("order");
            w.WriteStartArray();
            foreach (var id in t.Order) w.WriteStringValue(id);
            w.WriteEndArray();
            w.WriteNumber("cursor", t.Cursor);
            w.WriteEndObject();
        }
        else
        {
            w.WriteNullValue();
        }
        w.WriteBoolean("dodging", state.Dodging);
        w.WriteBoolean("disengaged", state.Disengaged);
        w.WriteBoolean("actionUsed", state.ActionUsed);
        w.WriteStartObject("movement");
        w.WriteNumber("used", state.Movement.Used);
        w.WriteNumber("max", state.Movement.Max);
        w.WriteEndObject();
        if (state.Source is { } src)
        {
            w.WriteStartObject("source");
            w.WriteString("scene", src.Scene);
            w.WriteString("hotspotId", src.HotspotId);
            w.WriteEndObject();
        }
        w.WritePropertyName("surfaces");
        w.WriteStartArray();
        foreach (var s in state.Surfaces)
        {
            w.WriteStartObject();
            w.WriteString("id", s.Id);
            w.WriteString("kind", s.Kind == SurfaceKind.Fire ? "fire" : "oil");
            w.WriteNumber("x", s.X);
            w.WriteNumber("y", s.Y);
            w.WriteNumber("r", s.R);
            w.WriteNumber("rounds", s.Rounds);
            w.WriteEndObject();
        }
        w.WriteEndArray();
        if (state.Bless is { } bless)
        {
            w.WriteStartObject("bless");
            w.WriteString("by", bless.By);
            w.WriteNumber("rounds", bless.Rounds);
            w.WriteEndObject();
        }
        w.WriteEndObject();
    }

    public static void WriteCombatant(Utf8JsonWriter w, Combatant c)
    {
        w.WriteStartObject();
        w.WriteString("id", c.Id);
        w.WriteString("kind", c.Kind == CombatantKind.Player ? "player" : "monster");
        w.WriteString("name", c.Name);
        w.WriteNumber("dexMod", c.DexMod);
        w.WriteStartObject("initiative");
        w.WriteNumber("roll", c.Initiative.Roll);
        w.WriteNumber("mod", c.Initiative.Mod);
        w.WriteNumber("total", c.Initiative.Total);
        w.WriteEndObject();
        if (c is PlayerCombatant p)
        {
            if (p.UserId is not null) w.WriteString("userId", p.UserId);
            WriteVec(w, "pos", p.Pos);
            w.WriteBoolean("dodging", p.Dodging);
            if (p.WindUsed) w.WriteBoolean("windUsed", true);
            if (p.BonusUsed) w.WriteBoolean("bonusUsed", true);
            if (p.ReactionUsed) w.WriteBoolean("reactionUsed", true);
        }
        else if (c is MonsterCombatant m)
        {
            w.WriteString("refId", m.RefId);
            w.WriteNumber("hp", m.Hp);
            w.WriteNumber("maxHp", m.MaxHp);
            w.WriteNumber("ac", m.Ac);
            w.WriteNumber("attackBonus", m.AttackBonus);
            w.WritePropertyName("damageDice");
            w.WriteStartArray();
            w.WriteNumberValue(m.DamageDice.Num);
            w.WriteNumberValue(m.DamageDice.Sides);
            w.WriteEndArray();
            if (m.DamageType is not null) w.WriteString("damageType", m.DamageType);
            if (m.Xp is { } xp) w.WriteNumber("xp", xp);
            WriteVec(w, "pos", m.Pos);
            if (m.HotspotId is not null) w.WriteString("hotspotId", m.HotspotId);
            w.WriteBoolean("alive", m.Alive);
            if (m.Reacted) w.WriteBoolean("reacted", true);
        }
        if (c.Conditions is { Count: > 0 })
        {
            w.WritePropertyName("conditions");
            w.WriteStartArray();
            foreach (var cond in c.Conditions)
            {
                w.WriteStartObject();
                w.WriteString("id", cond.Id.ToString().ToLowerInvariant());
                w.WriteNumber("rounds", cond.Rounds);
                w.WriteEndObject();
            }
            w.WriteEndArray();
        }
        if (c.Concentrating is not null) w.WriteString("concentrating", c.Concentrating);
        w.WriteEndObject();
    }

    private static void WriteVec(Utf8JsonWriter w, string key, Vec2? v)
    {
        if (v is null) return;
        w.WriteStartObject(key);
        w.WriteNumber("x", v.X);
        w.WriteNumber("y", v.Y);
        w.WriteEndObject();
    }

    // -- JsonElement readers ------------------------------------------------

    internal static string? Str(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    internal static int? Int(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) ? n : null;

    internal static double? Dbl(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    /// <summary>Truthiness, as JS sees it (false/0/""/null/undefined/NaN are false).</summary>
    internal static bool Truthy(JsonElement el, string key)
    {
        if (!el.TryGetProperty(key, out var v)) return false;
        return v.ValueKind switch
        {
            JsonValueKind.False or JsonValueKind.Null or JsonValueKind.Undefined => false,
            JsonValueKind.String => v.GetString() is { Length: > 0 } s,
            JsonValueKind.Number => v.GetDouble() != 0,
            _ => true,
        };
    }

    internal static bool Bool(JsonElement el, string key) =>
        el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.True;
}
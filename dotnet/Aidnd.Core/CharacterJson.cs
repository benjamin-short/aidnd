using System.Text.Json;
using System.Text.Json.Serialization;

namespace Aidnd.Core;

/// <summary>
/// The frozen JSON contract (src/server/character.ts + persistence.ts):
/// characters serialize camelCase and omit nulls — the C# twin of
/// JSON.stringify(character, null, 2), whose undefined keys are dropped.
/// Reads accept the legacy snake_case aliases buildCharacter takes
/// (max_hp, attack_bonus, damage_dice, char_class, class).
/// </summary>
public static class JsonContract
{
    public static readonly JsonSerializerOptions Options = Create(indent: false);

    public static JsonSerializerOptions Create(bool indent) => new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = indent,
        Converters = { new CharacterJsonConverter() },
    };

    /// <summary>JSON.stringify(x, null, 2) — the format saves and rosters use.</summary>
    public static string WriteJson(object value) => JsonSerializer.Serialize(value, Create(indent: true));

    public static JsonDocument Parse(string raw) => JsonDocument.Parse(raw);
}

/// <summary>Reads a saved character through CharacterFactory.Build (which
/// applies the same defaults, alias handling and gear-derived refresh as the
/// TS buildCharacter); writes it in the exact TS field order.</summary>
public sealed class CharacterJsonConverter : JsonConverter<Character>
{
    public override Character Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        using var doc = JsonDocument.ParseValue(ref reader);
        return FromElement(doc.RootElement);
    }

    public static Character FromElement(JsonElement el)
    {
        if (el.ValueKind != JsonValueKind.Object) return CharacterFactory.Build(new CharacterInput());
        string? Str(string key) => el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        int? Num(string key) => el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) ? n : null;
        long? Long(string key) => el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var n) ? n : null;
        List<string>? StrList(string key) =>
            el.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Array
                ? v.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToList()
                : null;

        // Partial stats merge over the 10s: missing keys keep the default.
        AbilityScores? stats = null;
        if (el.TryGetProperty("stats", out var st) && st.ValueKind == JsonValueKind.Object)
        {
            stats = new AbilityScores
            {
                Str = StatOr(st, "str", 10), Dex = StatOr(st, "dex", 10), Con = StatOr(st, "con", 10),
                Int = StatOr(st, "int", 10), Wis = StatOr(st, "wis", 10), Cha = StatOr(st, "cha", 10),
            };
        }

        (int Num, int Sides)? dice = null;
        JsonElement diceEl = default;
        var hasDice = el.TryGetProperty("damageDice", out diceEl)
            || el.TryGetProperty("damage_dice", out diceEl);
        if (hasDice && diceEl.ValueKind == JsonValueKind.Array)
        {
            var arr = diceEl.EnumerateArray().ToArray();
            if (arr.Length >= 2 && arr[0].ValueKind == JsonValueKind.Number && arr[1].ValueKind == JsonValueKind.Number)
                dice = (arr[0].GetInt32(), arr[1].GetInt32());
        }

        EquippedGear? equipped = null;
        if (el.TryGetProperty("equipped", out var eq) && eq.ValueKind == JsonValueKind.Object)
        {
            equipped = new EquippedGear
            {
                Weapon = eq.TryGetProperty("weapon", out var w) && w.ValueKind == JsonValueKind.String ? w.GetString() : null,
                Armor = eq.TryGetProperty("armor", out var a) && a.ValueKind == JsonValueKind.String ? a.GetString() : null,
                Shield = eq.TryGetProperty("shield", out var s) && s.ValueKind == JsonValueKind.String ? s.GetString() : null,
            };
        }

        Dictionary<string, int>? slots = null;
        if (el.TryGetProperty("spellSlots", out var sl) && sl.ValueKind == JsonValueKind.Object)
        {
            slots = [];
            foreach (var p in sl.EnumerateObject())
            {
                if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out var n)) slots[p.Name] = n;
            }
        }

        Dictionary<string, int>? skills = null;
        if (el.TryGetProperty("skills", out var sk) && sk.ValueKind == JsonValueKind.Object)
        {
            skills = [];
            foreach (var p in sk.EnumerateObject())
            {
                if (p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt32(out var n)) skills[p.Name] = n;
            }
        }

        var input = new CharacterInput
        {
            Id = Str("id"),
            Appearance = el.TryGetProperty("appearance", out var ap) && ap.ValueKind == JsonValueKind.Object
                ? new Appearance
                {
                    Gender = ap.TryGetProperty("gender", out var g) && g.ValueKind == JsonValueKind.String ? g.GetString() : null,
                    Hair = ap.TryGetProperty("hair", out var h) && h.ValueKind == JsonValueKind.String ? h.GetString() : null,
                    Headwear = ap.TryGetProperty("headwear", out var hw) && hw.ValueKind == JsonValueKind.String ? hw.GetString() : null,
                    Beard = ap.TryGetProperty("beard", out var bd) && bd.ValueKind == JsonValueKind.String ? bd.GetString() : null,
                    Tunic = ap.TryGetProperty("tunic", out var tn) && tn.ValueKind == JsonValueKind.String ? tn.GetString() : null,
                    Trim = ap.TryGetProperty("trim", out var tr) && tr.ValueKind == JsonValueKind.String ? tr.GetString() : null,
                    HairColor = ap.TryGetProperty("hairColor", out var hc) && hc.ValueKind == JsonValueKind.String ? hc.GetString() : null,
                    HatColor = ap.TryGetProperty("hatColor", out var ht) && ht.ValueKind == JsonValueKind.String ? ht.GetString() : null,
                    Skin = ap.TryGetProperty("skin", out var sn) && sn.ValueKind == JsonValueKind.String ? sn.GetString() : null,
                    SpriteId = ap.TryGetProperty("spriteId", out var sp) && sp.ValueKind == JsonValueKind.String ? sp.GetString() : null,
                }
                : null,
            Name = Str("name"),
            Race = Str("race"),
            // charClass ?? char_class ?? class — TS alias order
            CharClass = Str("charClass") ?? Str("char_class") ?? Str("class"),
            Stats = stats,
            Skills = skills,
            Inventory = StrList("inventory"),
            Hp = Num("hp"),
            MaxHp = Num("maxHp") ?? Num("max_hp"),
            Ac = Num("ac"),
            AttackBonus = Num("attackBonus") ?? Num("attack_bonus"),
            DamageDice = dice,
            OwnerId = el.TryGetProperty("ownerId", out var ow) && ow.ValueKind == JsonValueKind.String ? ow.GetString() : null,
            CreatorName = Str("creatorName"),
            CreatedAt = Long("createdAt"),
            Bio = Str("bio"),
            Level = Num("level"),
            Xp = Num("xp"),
            Equipped = equipped,
            SpellSlots = slots,
            Gold = Num("gold"),
        };
        return CharacterFactory.Build(input);
    }

    private static int StatOr(JsonElement stats, string key, int fallback) =>
        stats.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) ? n : fallback;

    public override void Write(Utf8JsonWriter writer, Character value, JsonSerializerOptions options) =>
        WriteCharacter(writer, value);

    /// <summary>Standalone serialization helper (uses the shared contract options).</summary>
    public static string ToJson(Character value) => JsonSerializer.Serialize(value, JsonContract.Options);

    /// <summary>Standalone parsing helper.</summary>
    public static Character FromJson(string raw)
    {
        using var doc = JsonDocument.Parse(raw);
        return FromElement(doc.RootElement);
    }

    /// <summary>Static entry point so other writers (SavedSessionJson) can embed a sheet.</summary>
    public static void WriteCharacter(Utf8JsonWriter writer, Character value)
    {
        // TS field order; undefined keys (null here) are omitted, JSON.stringify-style.
        writer.WriteStartObject();
        if (value.Appearance is not null)
        {
            writer.WriteStartObject("appearance");
            WriteStr(writer, "gender", value.Appearance.Gender);
            WriteStr(writer, "hair", value.Appearance.Hair);
            WriteStr(writer, "headwear", value.Appearance.Headwear);
            WriteStr(writer, "beard", value.Appearance.Beard);
            WriteStr(writer, "tunic", value.Appearance.Tunic);
            WriteStr(writer, "trim", value.Appearance.Trim);
            WriteStr(writer, "hairColor", value.Appearance.HairColor);
            WriteStr(writer, "hatColor", value.Appearance.HatColor);
            WriteStr(writer, "skin", value.Appearance.Skin);
            WriteStr(writer, "spriteId", value.Appearance.SpriteId);
            writer.WriteEndObject();
        }
        WriteStr(writer, "id", value.Id);
        writer.WriteString("name", value.Name);
        writer.WriteString("race", value.Race);
        writer.WriteString("charClass", value.CharClass);
        writer.WriteStartObject("stats");
        writer.WriteNumber("str", value.Stats.Str);
        writer.WriteNumber("dex", value.Stats.Dex);
        writer.WriteNumber("con", value.Stats.Con);
        writer.WriteNumber("int", value.Stats.Int);
        writer.WriteNumber("wis", value.Stats.Wis);
        writer.WriteNumber("cha", value.Stats.Cha);
        writer.WriteEndObject();
        WriteIntDict(writer, "skills", value.Skills);
        writer.WritePropertyName("inventory");
        JsonSerializer.Serialize(writer, value.Inventory);
        writer.WriteNumber("hp", value.Hp);
        writer.WriteNumber("maxHp", value.MaxHp);
        writer.WriteNumber("ac", value.Ac);
        writer.WriteNumber("attackBonus", value.AttackBonus);
        writer.WritePropertyName("damageDice");
        writer.WriteStartArray();
        writer.WriteNumberValue(value.DamageDice.Num);
        writer.WriteNumberValue(value.DamageDice.Sides);
        writer.WriteEndArray();
        // TS buildCharacter always writes ownerId (null when unowned) — JSON.stringify keeps nulls.
        if (value.OwnerId is not null) writer.WriteString("ownerId", value.OwnerId);
        else writer.WriteNull("ownerId");
        WriteStr(writer, "creatorName", value.CreatorName);
        if (value.CreatedAt is { } createdAt) writer.WriteNumber("createdAt", createdAt);
        WriteStr(writer, "bio", value.Bio);
        writer.WriteNumber("level", value.Level);
        writer.WriteNumber("xp", value.Xp);
        if (value.Equipped is { AnySet: true } eq)
        {
            writer.WriteStartObject("equipped");
            WriteStr(writer, "weapon", eq.Weapon);
            WriteStr(writer, "armor", eq.Armor);
            WriteStr(writer, "shield", eq.Shield);
            writer.WriteEndObject();
        }
        // TS preserves an explicitly-empty spellSlots object ({} is truthy in JS);
        // only a missing/undefined key triggers the class default.
        if (value.SpellSlots is { } slots) WriteIntDict(writer, "spellSlots", slots);
        if (value.Gold is { } gold) writer.WriteNumber("gold", gold);
        writer.WriteEndObject();
    }

    private static void WriteStr(Utf8JsonWriter w, string key, string? value)
    {
        if (value is not null) w.WriteString(key, value);
    }

    private static void WriteIntDict(Utf8JsonWriter w, string key, Dictionary<string, int> dict)
    {
        w.WritePropertyName(key);
        w.WriteStartObject();
        foreach (var (k, v) in dict) w.WriteNumber(k, v);
        w.WriteEndObject();
    }
}
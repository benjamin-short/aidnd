using System.Text.Json;

namespace Aidnd.Core;

/// <summary>
/// Serializes a SavedSession in the exact save-file shape (camelCase, absent
/// keys for unset optionals — JSON.stringify semantics). Key order is not
/// contractual; semantic parity is.
/// </summary>
public static class SavedSessionJson
{
    public static string ToJson(SavedSession session)
    {
        using var stream = new MemoryStream();
        using (var w = new Utf8JsonWriter(stream, new JsonWriterOptions { Indented = true }))
        {
            Write(w, session);
        }
        return System.Text.Encoding.UTF8.GetString(stream.ToArray());
    }

    public static void Write(Utf8JsonWriter w, SavedSession s)
    {
        w.WriteStartObject();
        w.WriteString("id", s.Id);
        w.WriteString("name", s.Name);
        if (s.OwnerId is not null) w.WriteString("ownerId", s.OwnerId);
        w.WriteString("difficulty", s.Difficulty);
        w.WriteString("adventure", s.Adventure);
        w.WriteString("status", s.Status);
        WriteStrings(w, "players", s.Players);
        WriteStrings(w, "invited", s.Invited);

        w.WritePropertyName("characters");
        w.WriteStartObject();
        foreach (var (userId, sheet) in s.Characters)
        {
            w.WritePropertyName(userId);
            CharacterJsonConverter.WriteCharacter(w, sheet);
        }
        w.WriteEndObject();

        if (s.VisitedScenes is { Count: > 0 } visited)
        {
            w.WritePropertyName("visitedScenes");
            w.WriteStartObject();
            foreach (var (userId, scenes) in visited)
            {
                w.WritePropertyName(userId);
                WriteStringArray(w, scenes);
            }
            w.WriteEndObject();
        }
        if (s.NpcState is { Count: > 0 } npcState)
        {
            w.WritePropertyName("npcState");
            w.WriteStartObject();
            foreach (var (npcId, state) in npcState)
            {
                w.WritePropertyName(npcId);
                w.WriteStartObject();
                if (state.Inventory is not null)
                {
                    w.WritePropertyName("inventory");
                    WriteStringArray(w, state.Inventory);
                }
                w.WriteEndObject();
            }
            w.WriteEndObject();
        }
        if (s.Hidden is { } hidden)
        {
            w.WriteStartObject("hidden");
            w.WriteNumber("roll", hidden.Roll);
            w.WritePropertyName("seenBy");
            WriteStrings(w, null, hidden.SeenBy);
            w.WriteEndObject();
        }
        if (s.NpcTalks is { Count: > 0 } talks)
        {
            w.WritePropertyName("npcTalks");
            w.WriteStartObject();
            foreach (var (key, talk) in talks)
            {
                w.WritePropertyName(key);
                w.WriteStartObject();
                w.WriteString("npcId", talk.NpcId);
                w.WriteString("npcName", talk.NpcName);
                w.WriteString("userId", talk.UserId);
                w.WriteString("username", talk.Username);
                w.WritePropertyName("lines");
                w.WriteStartArray();
                foreach (var line in talk.Lines)
                {
                    w.WriteStartObject();
                    w.WriteString("speaker", line.Speaker);
                    w.WriteString("text", line.Text);
                    w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteNumber("startedAt", talk.StartedAt);
                w.WriteNumber("updatedAt", talk.UpdatedAt);
                w.WriteEndObject();
            }
            w.WriteEndObject();
        }

        if (s.Scene is not null) w.WriteString("scene", s.Scene);
        if (s.PlayerScenes is { Count: > 0 } playerScenes)
        {
            w.WritePropertyName("playerScenes");
            w.WriteStartObject();
            foreach (var (userId, scene) in playerScenes) w.WriteString(userId, scene);
            w.WriteEndObject();
        }
        if (s.ShareCode is not null) w.WriteString("shareCode", s.ShareCode);
        if (s.Solo is { } solo) w.WriteBoolean("solo", solo);
        if (s.Ready is not null)
        {
            w.WritePropertyName("ready");
            WriteStrings(w, null, s.Ready);
        }

        w.WritePropertyName("diceHistory");
        w.WriteStartArray();
        foreach (var d in s.DiceHistory)
        {
            w.WriteStartObject();
            w.WriteNumber("sides", d.Sides);
            w.WriteNumber("numDice", d.NumDice);
            w.WritePropertyName("rolls");
            w.WriteStartArray();
            foreach (var r in d.Rolls) w.WriteNumberValue(r);
            w.WriteEndArray();
            w.WriteNumber("modifier", d.Modifier);
            w.WriteNumber("total", d.Total);
            w.WriteString("label", d.Label);
            if (d.Timestamp != 0) w.WriteNumber("timestamp", d.Timestamp);
            w.WriteEndObject();
        }
        w.WriteEndArray();

        w.WriteNumber("createdAt", s.CreatedAt);
        w.WriteNumber("updatedAt", s.UpdatedAt);
        w.WritePropertyName("character");
        CharacterJsonConverter.WriteCharacter(w, s.Character);

        w.WritePropertyName("uiMessages");
        w.WriteStartArray();
        foreach (var m in s.UiMessages)
        {
            w.WriteStartObject();
            if (m.NarrationId is not null) w.WriteString("narrationId", m.NarrationId);
            w.WriteString("role", m.Role);
            w.WriteString("content", m.Content);
            if (m.Chip is not null) w.WriteString("chip", m.Chip);
            if (m.UserId is not null) w.WriteString("userId", m.UserId);
            if (m.Username is not null) w.WriteString("username", m.Username);
            w.WriteEndObject();
        }
        w.WriteEndArray();

        w.WritePropertyName("llmMessages");
        w.WriteStartArray();
        foreach (var m in s.LlmMessages)
        {
            w.WriteStartObject();
            w.WriteString("role", m.Role);
            w.WriteString("content", m.Content);
            w.WriteEndObject();
        }
        w.WriteEndArray();

        WriteStrings(w, "flags", s.Flags);

        if (s.Combat is not null)
        {
            w.WritePropertyName("combat");
            CombatJson.WriteCombatState(w, s.Combat);
        }
        w.WriteEndObject();
    }

    private static void WriteStrings(Utf8JsonWriter w, string? key, List<string> values)
    {
        if (key is not null) w.WritePropertyName(key);
        w.WriteStartArray();
        foreach (var v in values) w.WriteStringValue(v);
        w.WriteEndArray();
    }

    private static void WriteStringArray(Utf8JsonWriter w, List<string> values)
    {
        w.WriteStartArray();
        foreach (var v in values) w.WriteStringValue(v);
        w.WriteEndArray();
    }
}
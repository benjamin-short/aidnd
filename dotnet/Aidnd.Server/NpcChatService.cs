using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// Port of the talkToNpc round trip in src/server/npcChat.ts: a self-contained
/// LLM call (it never touches the DM session log) with per-conversation history
/// and the secret-bounded leak guard from Core's NpcChat.
/// </summary>
public sealed class NpcChatService(SessionServices services)
{
    public sealed record NpcChatResult(string Reply, string NpcId, string NpcName);

    /// <summary>Per-conversation NPC dialogue history, bounded so context cannot grow unbounded.</summary>
    private const int MaxTurns = 12;
    private readonly Dictionary<string, List<LlmMessage>> _histories = new(StringComparer.Ordinal);
    private readonly object _lock = new();

    public void ResetNpcHistory(string key)
    {
        lock (_lock) _histories.Remove(key);
    }

    /// <summary>
    /// Speak as an NPC in response to a player's line. Throws if the NPC cannot
    /// be resolved or the model returns nothing.
    /// </summary>
    public async Task<NpcChatResult> TalkToNpc(string npcId, string playerText,
        string? playerCharName = null, string? conversationKey = null)
    {
        var npc = services.Data.LoadNpc(npcId);
        if (npc is null) throw new KeyNotFoundException($"Unknown NPC: {npcId}");

        // Pull in the active mystery so the NPC stays consistent with the case
        // (knows/doesNotKnow already bound what they can say).
        var mystery = services.Data.LoadMystery("marsa-vanily");
        var caseLine = mystery is not null ? $"\n\nThe case in play: {mystery.Summary}" : "";

        var key = conversationKey is not null ? $"{npcId}:{conversationKey}" : npcId;
        List<LlmMessage> history;
        lock (_lock) history = _histories.TryGetValue(key, out var h) ? h : [];

        var messages = new List<LlmMessage>
        {
            new() { Role = "system", Content = NpcChat.SystemPrompt(npc, playerCharName) + caseLine },
        };
        messages.AddRange(history);
        messages.Add(new LlmMessage { Role = "user", Content = playerText });
        // Short, grounded replies: a capped length keeps small models from rambling or inventing lore.
        var reply = await services.Dm.SampleReply(messages, maxTokens: 200, temperature: 0.6);

        // Secret guard: if the reply names something the NPC must not know, replace
        // it with an in-character deflection rather than leaking the case secret.
        var leak = NpcChat.LeaksSecret(npc, reply);
        var safeReply = leak is not null
            ? "*They frown, the question sliding off them like rain off oiled cloth.* I don't rightly know about that. Best not to ask questions that carry."
            : reply;

        lock (_lock)
        {
            history.Add(new LlmMessage { Role = "user", Content = playerText });
            history.Add(new LlmMessage { Role = "assistant", Content = safeReply });
            if (history.Count > MaxTurns) history.RemoveRange(0, history.Count - MaxTurns);
            _histories[key] = history;
        }

        return new NpcChatResult(safeReply, npc.Id, npc.Name);
    }

    /// <summary>Public NPC list for the client (no knows/doesNotKnow/notes).</summary>
    public List<JsonObject> PublicNpcList()
    {
        var world = services.Data.LoadWorld();
        return [.. world.Npcs.Select(n => new JsonObject
        {
            ["id"] = n.Id,
            ["name"] = n.Name,
            ["type"] = n.Type,
            ["location"] = n.Location,
            ["disposition"] = n.Disposition,
        })];
    }
}
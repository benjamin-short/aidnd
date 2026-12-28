namespace Aidnd.Core;

/// <summary>
/// Port of the pure parts of src/server/npcChat.ts: the NPC identity model,
/// the in-character system prompt, and the secret leak guard. File loading
/// (loadNpc / mystery fallback) and the LLM round trip (talkToNpc) are U2.
/// </summary>

public sealed class NpcIdentity
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "Someone";
    public string Type { get; set; } = "npc";
    public string Location { get; set; } = "";
    public string Description { get; set; } = "";
    public string? Disposition { get; set; }
    /// <summary>Sense DC for sneak/steal attempts.</summary>
    public int PassivePerception { get; set; } = 10;
    /// <summary>What the NPC carries — trade and steal targets.</summary>
    public List<string> Inventory { get; set; } = [];
    /// <summary>Items this NPC will accept in a trade.</summary>
    public List<string> Wants { get; set; } = [];
    /// <summary>DM-only: things this NPC knows (player-safe projection drops these).</summary>
    public List<string> Knows { get; set; } = [];
    /// <summary>DM-only: things this NPC must not reveal.</summary>
    public List<string> DoesNotKnow { get; set; } = [];
    public string? Notes { get; set; }
}

public static class NpcChat
{
    /// <summary>
    /// Build the in-character system prompt for an NPC. Secrets are the only
    /// place DM-only fields appear here — deliberately: the prompt needs them
    /// to state what the NPC does NOT know.
    /// </summary>
    public static string SystemPrompt(NpcIdentity npc, string? playerCharName = null)
    {
        var knows = npc.Knows.Count > 0
            ? string.Join("\n", npc.Knows.Select(k => $"- {k}"))
            : "- (nothing particular)";
        var notKnow = npc.DoesNotKnow.Count > 0
            ? string.Join("\n", npc.DoesNotKnow.Select(k => $"- {k}"))
            : "- (none)";
        var lines = new List<string>
        {
            $"You are {npc.Name}, a {npc.Type} in the world of Odea, currently at {(npc.Location.Length > 0 ? npc.Location : "an unknown place")}.",
            $"In one line: {npc.Description}",
            $"Your manner: {StyleFor(npc.Disposition)}.",
            "",
            "STAY IN CHARACTER. You are the NPC, never the Dungeon Master. Do not narrate the scene, resolve dice, or control the player.",
            "Speak in first person, directly to the person in front of you, as if standing in the room with them. Open with what you SAY, not with scenery.",
            "Do not describe the weather, the room, or the setting unless asked. No stage-play narration beyond one tiny physical gesture.",
            "Keep it short — one to three sentences of spoken dialogue, optionally with one brief physical action in *asterisks* on its own line, written in third person present tense (for example *He sets the glass down.*), never first person.",
            "Answer what was actually asked, in character. Never invent new facts about named people, places, objects or events: if it is not in your knowledge below, say you do not know, or answer vaguely like a real person would.",
            "Plain text only: no headings, lists, bold, or other markdown.",
            "",
            "You KNOW these things and may mention them if the conversation turns there:",
            knows,
            "",
            "You DO NOT KNOW these, and you must not reveal, hint at, imply, or guess them. If asked, deflect, stay ignorant, or change the subject the way a real person would:",
            notKnow,
            "",
        };
        if (npc.Notes is { Length: > 0 }) lines.Add($"Your DM guidance (do not quote it): {npc.Notes}");
        if (playerCharName is { Length: > 0 }) lines.Add($"The person you are talking to is {playerCharName}.");
        return string.Join("\n", lines);
    }

    /// <summary>The canned in-character deflection used when a leak is caught.</summary>
    public const string DeflectionReply =
        "*They frown, the question sliding off them like rain off oiled cloth.* I don't rightly know about that. Best not to ask questions that carry.";

    /// <summary>
    /// Guard: an NPC must not reveal anything on its own doesNotKnow list. The
    /// model is instructed to deflect, but a determined prompt could still steer
    /// it; this is the belt-and-braces check. Returns the offending term if the
    /// reply leaks a secret the NPC is supposed to be ignorant of.
    /// </summary>
    public static string? LeaksSecret(NpcIdentity npc, string reply)
    {
        var lower = reply.ToLowerInvariant();
        foreach (var secret in npc.DoesNotKnow)
        {
            var term = secret.ToLowerInvariant();
            // TS: term.length >= 6 — short phrases produce false positives
            if (term.Length >= 6 && lower.Contains(term)) return secret;
        }
        return null;
    }

    private static string StyleFor(string? disposition) => disposition switch
    {
        "friendly" => "warm and open, but guarded about anything that could implicate them",
        "hostile" => "cold and clipped, not eager to talk",
        "suspicious" => "wary and evasive — answers with questions, measures the speaker",
        _ => "reserved and careful with words",
    };

    /// <summary>
    /// Build an identity from a mystery NPC fallback: unrevealed case secrets
    /// become doesNotKnow so the leak guard still protects them.
    /// </summary>
    public static NpcIdentity FromMysteryNpc(MysteryNpc npc, Mystery mystery) => new()
    {
        Id = npc.Id,
        Name = npc.Name.Length > 0 ? npc.Name : npc.Id,
        Type = npc.Role.Length > 0 ? npc.Role : "npc",
        Location = npc.Location,
        Description = npc.Description,
        Disposition = npc.Disposition.Length > 0 ? npc.Disposition : null,
        PassivePerception = 10,
        DoesNotKnow = mystery.Secrets.Where(s => !s.RevealToPlayer).Select(s => s.Description).ToList(),
    };
}
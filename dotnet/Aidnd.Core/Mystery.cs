namespace Aidnd.Core;

/// <summary>
/// Port of src/server/mystery.ts — the case model, DM context builder and
/// player-safe projection. File loading (loadMystery/listMysteries) is a U2
/// persistence concern; everything here is pure.
/// </summary>
public sealed class MysteryClue
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public string Location { get; set; } = "";
    public List<string> Tags { get; set; } = [];
}

public sealed class MysteryNpc
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Role { get; set; } = "";
    public string Location { get; set; } = "";
    public string Description { get; set; } = "";
    public string Disposition { get; set; } = "";
}

public sealed class MysterySecret
{
    public string Id { get; set; } = "";
    public string Description { get; set; } = "";
    public bool RevealToPlayer { get; set; }
}

public sealed class Mystery
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string Location { get; set; } = "";
    public string Status { get; set; } = "";
    public string Summary { get; set; } = "";
    public List<MysteryClue> Clues { get; set; } = [];
    public List<MysteryNpc> Npcs { get; set; } = [];
    public List<MysterySecret> Secrets { get; set; } = [];
}

public static class MysteryRules
{
    /// <summary>
    /// Build the DM context for a mystery. Known clues are shown to the player;
    /// unknown secrets are withheld from the player but the DM still needs to
    /// know the truth.
    /// </summary>
    public static string FormatMysteryContext(Mystery mystery, List<string> knownClueIds)
    {
        var knownSet = knownClueIds.ToHashSet(StringComparer.Ordinal);
        var known = mystery.Clues.Where(c => knownSet.Contains(c.Id)).ToList();
        var unknown = mystery.Clues.Where(c => !knownSet.Contains(c.Id)).ToList();

        var lines = new List<string>
        {
            $"Mystery: {mystery.Title}",
            $"Location: {mystery.Location}",
            $"Summary: {mystery.Summary}",
            "",
            "Known to the player:",
        };
        if (known.Count == 0)
        {
            lines.Add("  (no clues known yet)");
        }
        foreach (var c in known)
        {
            lines.Add($"  - {c.Name}: {c.Description}");
        }
        lines.Add("");
        lines.Add("Unknown clues — SECRETS. Do NOT reveal, narrate, hint, or describe these in your opening or any scene — not as dialogue, not as scene dressing, not as a feeling in the room — until the player discovers them. The player must discover these themselves:");
        foreach (var c in unknown)
        {
            lines.Add($"  - {c.Name}: {c.Description}");
        }
        lines.Add("");
        lines.Add("NPCs:");
        foreach (var n in mystery.Npcs)
        {
            lines.Add($"  - {n.Name} ({n.Role}, {n.Location}): {n.Description} [{n.Disposition}]");
        }
        lines.Add("");
        lines.Add("Secrets the DM knows — SECRETS. Do NOT contradict these, and never state or imply them to the player:");
        foreach (var s in mystery.Secrets)
        {
            lines.Add($"  - {s.Description}");
        }
        return string.Join("\n", lines);
    }

    /// <summary>Player-facing summary — only what the player has discovered.</summary>
    public static string FormatMysteryForPlayer(Mystery mystery, List<string> knownClueIds)
    {
        var knownSet = knownClueIds.ToHashSet(StringComparer.Ordinal);
        var known = mystery.Clues.Where(c => knownSet.Contains(c.Id)).ToList();
        var revealed = mystery.Secrets.Where(s => s.RevealToPlayer).ToList();
        var lines = new List<string>
        {
            $"Mystery: {mystery.Title}",
            $"Status: {mystery.Status}",
            $"Clues known: {known.Count}/{mystery.Clues.Count}",
        };
        lines.AddRange(known.Select(c => $"  - {c.Name}"));
        if (revealed.Count > 0)
        {
            lines.Add("");
            lines.Add("Known to you:");
            lines.AddRange(revealed.Select(s => $"  - {s.Description}"));
        }
        return string.Join("\n", lines);
    }
}

public sealed class PublicMysteryClue
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    public string Location { get; set; } = "";
    public bool Found { get; set; }
    /// <summary>Only present once the player has discovered the clue.</summary>
    public string? Description { get; set; }
    public List<string> Tags { get; set; } = [];
}

public sealed record PublicSecret(string Id, string Description);

public sealed class PublicMystery
{
    public string Id { get; set; } = "";
    public string Title { get; set; } = "";
    public string Location { get; set; } = "";
    public string Status { get; set; } = "";
    public string Summary { get; set; } = "";
    public List<PublicMysteryClue> Clues { get; set; } = [];
    public List<MysteryNpc> Npcs { get; set; } = [];
    /// <summary>Secrets the player is meant to know (revealToPlayer: true).</summary>
    public List<PublicSecret> Secrets { get; set; } = [];
}

public static class MysteryProjections
{
    /// <summary>
    /// Player-safe projection: no secrets marked revealToPlayer: false, and no
    /// clue descriptions (or tags) for undiscovered clues. The DM-side view
    /// (FormatMysteryContext) still receives everything.
    /// </summary>
    public static PublicMystery PublicMystery(Mystery mystery, List<string> knownClueIds)
    {
        var known = knownClueIds.ToHashSet(StringComparer.Ordinal);
        return new PublicMystery
        {
            Id = mystery.Id,
            Title = mystery.Title,
            Location = mystery.Location,
            Status = mystery.Status,
            Summary = mystery.Summary,
            Clues = mystery.Clues.Select(c => new PublicMysteryClue
            {
                Id = c.Id,
                Name = c.Name,
                Location = c.Location,
                Found = known.Contains(c.Id),
                Description = known.Contains(c.Id) ? c.Description : null,
                Tags = known.Contains(c.Id) ? [.. c.Tags] : [],
            }).ToList(),
            Npcs = mystery.Npcs.Select(n => new MysteryNpc
            {
                Id = n.Id,
                Name = n.Name,
                Role = n.Role,
                Location = n.Location,
                Description = n.Description,
                Disposition = n.Disposition,
            }).ToList(),
            Secrets = mystery.Secrets
                .Where(s => s.RevealToPlayer)
                .Select(s => new PublicSecret(s.Id, s.Description))
                .ToList(),
        };
    }
}

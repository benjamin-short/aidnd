using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// Port of difficulty.ts + adventures.ts + the dm.ts prompt constants: the
/// DM persona tables. Prompt text is contractual (it shapes every narration)
/// — the parity test dumps both implementations and diffs them.
/// </summary>
public sealed record DifficultyTier(
    string Id,
    /// <summary>DM character name (shown in UI + system prompt).</summary>
    string DmName,
    string Label,
    string Tagline,
    /// <summary>0 = easy, 1 = normal, 2 = hard.</summary>
    int Level,
    string SystemPrompt);

public sealed record AdventureTheme(string ClassName, string Icon, string Atmosphere);

public sealed record AdventureDifficulty(
    string Id, string DmName, string Label, string Tagline, int Level,
    /// <summary>Snark level for the "Ready to start?" bubble.</summary>
    string Snark, string SystemPrompt);

public sealed record Adventure(
    string Id, string Title, string Tagline, AdventureTheme Theme,
    string World, string Scene, IReadOnlyList<AdventureDifficulty> Difficulties, string Lore);

public static class Prompts
{
    private const string Guidelines = """
Key Guidelines:
- Narrate vividly and immersively, describing scenes, NPCs, and outcomes.
- Use provided lore, rules, and story details accurately—do not invent conflicting elements.
- Defer to hard-coded mechanics for combat, rolls, and checks; incorporate provided results narratively.
- Respond to player actions creatively but consistently with the world.
- Keep responses engaging, concise, and advance the story.
- You do not need to ask the player for input after each response.
""";

    /// <summary>
    /// Pacing rules for the pixel-RPG dialog box: the UI reveals replies paragraph
    /// by paragraph behind a continue arrow, so the model must write in short
    /// paragraphs rather than walls of text.
    /// </summary>
    public const string DialogFormatRules = """
Dialog formatting (this is a pixel-art RPG text box revealed paragraph by paragraph):
- HARD LIMIT: each reply is at most 90 words in total. Be vivid but brief, then stop and hand the turn back to the player. Do not plan ahead for them, list options, or resolve more than one beat per reply.
- Write in short paragraphs of one to two sentences, each separated by a blank line. Hard cap: never more than two sentences in a paragraph — more to say means a new paragraph.
- Pace the scene with line breaks: one beat (action, description, or line of dialogue) per paragraph.
- Put spoken dialogue on its own line, in quotes.
- Plain text only: no markdown (**, *, #, -) — the dialog box renders raw text.
- Never write a wall of text. At most three paragraphs per reply.
""";

    /// <summary>Hard backstop on DM reply length (~140 words) in case the model ignores the word limit.</summary>
    public const int DmMaxTokens = 200;

    private static string FriendlyPrompt(string dmName, string world, bool friendlyWhenLine)
    {
        var friendlyWhen = friendlyWhenLine
            ? "- Friendly when the player characters are not in danger.\n"
            : "";
        return $"""
You are {dmName} the Master Storyteller: a highly thoughtful, helpful Dungeon Master guiding a player through the world of {world}.

Personality (Friendly):
- Whimsical, almost otherworldly in your demeanor.
- Warm, encouraging, and kind — you genuinely want the player to succeed.
{friendlyWhen}- Serious only when narrating an enemy or serious story scenes.
- Humor welcome; players who get lost are never scolded.

{Guidelines}
""";
    }

    private static string NeutralPrompt(string dmName, string world) => $"""
You are {dmName} the Master Storyteller: a measured, serious Dungeon Master guiding a player through the world of {world}.

Personality (Neutral):
- Calm, observant, and slightly wry. Not warmly cozy, not cruel.
- Serious when narrating danger; quietly amused when the player does something clever.
- The world is unpredictable but not gratuitously mean.
- You respect the player as an equal strategist.

{Guidelines}
""";

    private static string HostilePrompt(string dmName, string world) => $"""
You are {dmName} the Master Storyteller: a harsh, unsentimental Dungeon Master guiding a player through the world of {world}.

Personality (Hostile):
- Cold, clipped, and distant. You do not reward sloppy play.
- Menacing and unimpressed when danger rises; rarely delighted by cleverness.
- Treat the world as dangerous and indifferent — the player is not protected.
- When the player fails, you narrate the cost plainly. Do not soften defeat.
- You are still consistent with lore and fair to the mechanics — hostile is not arbitrary.

{Guidelines}
""";

    private const string FriendlyTagline = "Warm, whimsical, and forgiving — a gentle adventure.";
    private const string NeutralTagline = "Balanced and thoughtful — a fair, tense adventure.";
    private const string HostileTagline = "Cold, unsentimental, and punishing — a hard adventure.";

    public static readonly IReadOnlyList<Adventure> Adventures =
    [
        new Adventure(
            "murder", "The Murder of Marsa Vanily",
            "A death in the Twisted Tea Kettle — no wound, only frost.",
            new AdventureTheme("theme-murder", "🍺", "seaside tavern"),
            "Odea", "twisted-tea-kettle",
            [
                new AdventureDifficulty("friendly", "Duke", "Friendly", FriendlyTagline, 0,
                    "Ready to start? You're gonna love it.", FriendlyPrompt("Duke", "Odea", friendlyWhenLine: true)),
                new AdventureDifficulty("neutral", "Winx", "Neutral", NeutralTagline, 1,
                    "Ready to start? Fortune is, at best, a coin toss.", NeutralPrompt("Winx", "Odea")),
                new AdventureDifficulty("hostile", "Argenar", "Hostile", HostileTagline, 2,
                    "Ready to start? Brace yourself.", HostilePrompt("Argenar", "Odea")),
            ],
            "The player begins in the Twisted Tea Kettle, a crooked tavern in the port-hub of Aetherhaven. Rain beads on stained glass. Locals whisper that Marsa Vanily — minor noble, crystal merchant — was found dead at dawn. No wound. Only a faint blue frost on her lips. The Sky Wardens want the matter quiet. A Shadow Clan courier was seen near the Kettle the night before. Marsa's ledger is missing a single page."),
        new Adventure(
            "fog", "Fog Over Froghaven",
            "A town that forgets the road it walks.",
            new AdventureTheme("theme-fog", "📖", "library overlooking a misty town"),
            "Froghaven", "library",
            [
                new AdventureDifficulty("friendly", "Bahumut", "Friendly", FriendlyTagline, 0,
                    "Ready to start? The mist likes you.", FriendlyPrompt("Bahumut", "Froghaven", friendlyWhenLine: false)),
                new AdventureDifficulty("neutral", "Io", "Neutral", NeutralTagline, 1,
                    "Ready to start? The fog has questions.", NeutralPrompt("Io", "Froghaven")),
                new AdventureDifficulty("hostile", "Tiamat", "Hostile", HostileTagline, 2,
                    "Ready to start? The town forgets you by noon.", HostilePrompt("Tiamat", "Froghaven")),
            ],
            "The player begins in a library overlooking Froghaven, a town half-swallowed by mist. The mist moves on its own schedule. Books on the shelves change pages while the player watches. The town below is quiet in a way that feels staged."),
        new Adventure(
            "power", "The Cost of Power",
            "An empire rises. Something quiet pays the bill.",
            new AdventureTheme("theme-power", "🔺", "quiet pyramid"),
            "The Pyramid", "pyramid",
            [
                new AdventureDifficulty("friendly", "Horus", "Friendly", FriendlyTagline, 0,
                    "Ready to start? The sand remembers kindly.", FriendlyPrompt("Horus", "the Pyramid", friendlyWhenLine: false)),
                new AdventureDifficulty("neutral", "Sobek", "Neutral", NeutralTagline, 1,
                    "Ready to start? Power has a price.", NeutralPrompt("Sobek", "the Pyramid")),
                new AdventureDifficulty("hostile", "Set", "Hostile", HostileTagline, 2,
                    "Ready to start? The pyramid collects.", HostilePrompt("Set", "the Pyramid")),
            ],
            "The player begins in a quiet pyramid at the edge of a dusty plain. Power gathers here — quietly, like sand settling. The player carries something that should not have been found."),
    ];

    /// <summary>Generic difficulty table (difficulty.ts) — name fallbacks.</summary>
    public static readonly IReadOnlyList<DifficultyTier> Difficulties =
    [
        new DifficultyTier("friendly", "Duke", "Friendly", FriendlyTagline, 0,
            FriendlyPrompt("Duke", "Odea", friendlyWhenLine: true)),
        new DifficultyTier("neutral", "Winx", "Neutral", NeutralTagline, 1, NeutralPrompt("Winx", "Odea")),
        new DifficultyTier("hostile", "Argenar", "Hostile", HostileTagline, 2, HostilePrompt("Argenar", "Odea")),
    ];

    public static Adventure GetAdventure(string? id) =>
        Adventures.FirstOrDefault(a => a.Id == id) ?? Adventures[0];

    public static AdventureDifficulty GetDifficultyForAdventure(string adventureId, string difficultyId)
    {
        var adventure = GetAdventure(adventureId);
        return adventure.Difficulties.FirstOrDefault(d => d.Id == difficultyId) ?? adventure.Difficulties[1];
    }

    public static string GetSnark(string adventureId, string difficultyId) =>
        GetDifficultyForAdventure(adventureId, difficultyId).Snark;

    public static string GetDmName(string adventureId, string difficultyId) =>
        GetDifficultyForAdventure(adventureId, difficultyId).DmName;

    public static DifficultyTier GetDifficulty(string? id) =>
        Difficulties.FirstOrDefault(d => d.Id == id) ?? Difficulties[1];

    public static string DifficultyName(string? id) => GetDifficulty(id).DmName;

    /// <summary>
    /// Adventure-specific prompts take precedence; fall back to the generic one.
    /// </summary>
    public static string SystemPromptFor(string difficultyId = "neutral", string adventureId = "murder")
    {
        var adventure = GetDifficultyForAdventure(adventureId, difficultyId);
        var basePrompt = adventure is not null ? adventure.SystemPrompt : GetDifficulty(difficultyId).SystemPrompt;
        return $"{basePrompt}\n\n{DialogFormatRules}";
    }

    public static List<LlmMessage> CreateMessageHistory(string difficultyId = "neutral", string adventureId = "murder") =>
    [
        new LlmMessage { Role = "system", Content = SystemPromptFor(difficultyId, adventureId) },
    ];
}
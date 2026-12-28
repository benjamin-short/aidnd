using System.Collections.Concurrent;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>SessionEngine part 2: narrator queue, lobby lifecycle, messages, actions.</summary>
public partial class SessionEngine
{
    // -- narrator queue (TS narratorQueues/revsions/liveText WeakMaps) ----------

    private readonly ConcurrentDictionary<SavedSession, SemaphoreSlim> _narratorLocks = new();
    private readonly ConditionalWeakTable<SavedSession, NarratorLive> _narratorState = new();

    private sealed class NarratorLive
    {
        public int Revision;
        public string LiveText = "";
    }

    private NarratorLive StateOf(SavedSession session) =>
        _narratorState.GetValue(session, _ => new NarratorLive());

    /// <summary>Polling payload: revision changes when narration lands or is revised.</summary>
    public object NarratorState(SavedSession session, string? seen = null)
    {
        var st = StateOf(session);
        var revision = $"{session.UiMessages.Count}:{st.Revision}";
        return new
        {
            revision,
            liveText = st.LiveText,
            messages = seen == revision ? null : session.UiMessages,
        };
    }

    /// <summary>The same state as a JSON object, for the /sprite spread.</summary>
    public JsonObject NarratorStateJson(SavedSession session, string? seen = null)
    {
        var st = StateOf(session);
        var revision = $"{session.UiMessages.Count}:{st.Revision}";
        var json = new JsonObject
        {
            ["revision"] = revision,
            ["liveText"] = st.LiveText,
        };
        // messages: undefined when already seen at this revision — JSON.stringify drops the key.
        if (seen != revision) json["messages"] = JsonSerializer.SerializeToNode(session.UiMessages, JsonContract.Options);
        return json;
    }

    /// <summary>
    /// One history per party. Serializing model calls prevents simultaneous
    /// prompts from replacing each other's context; the initiative engine
    /// never waits for it.
    /// </summary>
    protected async Task<string> AskNarrator(SavedSession session, string prompt, Action<string>? onChunk = null)
    {
        var gate = _narratorLocks.GetOrAdd(session, _ => new SemaphoreSlim(1, 1));
        await gate.WaitAsync();
        try
        {
            var st = StateOf(session);
            try
            {
                var result = onChunk is not null
                    ? await Services.Dm.StreamReply(session.LlmMessages, prompt, text =>
                    {
                        st.LiveText += text;
                        onChunk(text);
                    })
                    : await Services.Dm.GenerateResponse(session.LlmMessages, prompt);
                session.LlmMessages = result.Messages;
                return result.Reply;
            }
            finally
            {
                st.LiveText = "";
            }
        }
        catch
        {
            // Serialize behind failures too (the TS chain swallows into the next job).
            throw;
        }
        finally
        {
            gate.Release();
        }
    }

    // -- lobby lifecycle ---------------------------------------------------------

    public sealed class StartSessionOptions
    {
        public string? Difficulty { get; set; }
        public string? Adventure { get; set; }
        public string? Name { get; set; }
        public string? OwnerId { get; set; }
        public Character? Character { get; set; }
        public string? CharacterId { get; set; }
        /// <summary>Resume an existing save instead of starting fresh.</summary>
        public SavedSession? Resume { get; set; }
        /// <summary>"playing" = start the DM opening immediately; "lobby" = wait for players.</summary>
        public string? Status { get; set; }
        /// <summary>Hide this lobby from the public lobby list (solo game).</summary>
        public bool? Solo { get; set; }
    }

    public async Task<SavedSession> StartSession(StartSessionOptions opts)
    {
        if (opts.Resume is { } resume)
        {
            Remember(resume);
            return resume;
        }

        var difficulty = opts.Difficulty ?? "neutral";
        var adventure = opts.Adventure ?? "murder";
        var adventureDef = Prompts.GetAdventure(adventure);
        var ownerId = opts.OwnerId;
        // Characters travel with the player: load from the owner's roster by id
        var character = opts.Character;
        if (character is null && ownerId is not null && opts.CharacterId is not null)
        {
            character = Services.Saves.LoadRosterCharacter(ownerId, opts.CharacterId);
        }
        character ??= ownerId is not null
            ? Services.Saves.PlayerDefault(ownerId)
            : GetOrCreateHero();
        var lore = LoreRetrieval.RetrieveLore(Services.Config.DataDir, "story premise opening scene Marsa Vanily", 4);
        var loreBlock = LoreRetrieval.FormatLoreContext(lore);
        var themeScene = adventureDef.Scene;

        var locationBlock = LocationContext(themeScene);
        var openingPrompt = loreBlock.Length > 0
            ? $"{CharacterBlock(character, themeScene)}\n\n{locationBlock}\n\nBegin the adventure with this premise and lore:\n{loreBlock}\n\n{adventureDef.Lore}"
            : $"{CharacterBlock(character, themeScene)}\n\n{locationBlock}\n\nBegin the adventure by describing the starting scene. Use the world of {adventureDef.World}.\n\n{adventureDef.Lore}";

        var isLobby = opts.Status == "lobby";

        List<LlmMessage> messages;
        List<SavedMessage> uiMessages;
        if (isLobby)
        {
            // No oMLX call yet — session waits in the lobby for players
            messages = Prompts.CreateMessageHistory(difficulty, adventure);
            uiMessages = [];
        }
        else
        {
            var history = Prompts.CreateMessageHistory(difficulty, adventure);
            var (reply, m) = await Services.Dm.GenerateResponse(history, openingPrompt);
            messages = m;
            uiMessages = [new SavedMessage { Role = "assistant", Content = reply }];
        }

        var ownerKey = ownerId ?? "unowned";
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var session = new SavedSession
        {
            Id = Guid.NewGuid().ToString(),
            Name = !string.IsNullOrWhiteSpace(opts.Name) ? opts.Name.Trim() : $"{character.Name}'s Adventure",
            OwnerId = ownerId,
            Difficulty = difficulty,
            Adventure = adventure,
            Status = isLobby ? "lobby" : "playing",
            Players = ownerId is not null ? [ownerId] : [],
            Invited = [],
            Scene = themeScene,
            ShareCode = GenerateShareCode(),
            Solo = opts.Solo,
            Ready = [],
            DiceHistory = [],
            Characters = { [ownerKey] = character },
            CreatedAt = now,
            UpdatedAt = now,
            Character = character,
            LlmMessages = messages,
            UiMessages = uiMessages,
            Flags = [],
            Combat = null,
        };
        Remember(session);
        await Persist(session);
        return session;
    }

    /// <summary>hero.json: the anonymous single-player fallback roster.</summary>
    public Character GetOrCreateHero()
    {
        try
        {
            var file = Path.Combine(Services.Config.DataDir, "characters", "hero.json");
            return CharacterJsonConverter.FromJson(File.ReadAllText(file));
        }
        catch
        {
            var hero = CharacterFactory.DefaultHero();
            try
            {
                var dir = Path.Combine(Services.Config.DataDir, "characters");
                Directory.CreateDirectory(dir);
                File.WriteAllText(Path.Combine(dir, "hero.json"), JsonContract.WriteJson(hero));
            }
            catch { /* best effort */ }
            return hero;
        }
    }

    /// <summary>
    /// Toggle a player's ready state in a lobby. The adventure starts as soon as
    /// every joined player is ready — a solo lobby starts the moment its owner readies.
    /// </summary>
    public async Task<SavedSession> ToggleReady(string sessionId, string userId)
    {
        var session = Require(sessionId);
        if (session.Status != "lobby") throw new InvalidOperationException("Adventure has already started.");
        var ready = new HashSet<string>(session.Ready ?? []);
        if (!ready.Add(userId)) ready.Remove(userId);
        session.Ready = [.. ready];
        if (session.Players.Count > 0 && session.Players.All(p => ready.Contains(p)))
        {
            return await BeginSession(sessionId);
        }
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> BeginSession(string sessionId)
    {
        var session = Require(sessionId);
        if (session.Status != "lobby") throw new InvalidOperationException("Adventure already started.");

        var lore = LoreRetrieval.RetrieveLore(Services.Config.DataDir, "story premise opening scene Marsa Vanily", 4);
        var loreBlock = LoreRetrieval.FormatLoreContext(lore);
        var mysteryBlock = MysteryContext(session);
        var adventureLore = Prompts.GetAdventure(session.Adventure).Lore;
        var locationBlock = LocationContext(session.Scene);
        var characterBlock = CharacterBlock(CharacterFor(session, session.OwnerId), session.Scene);
        var openingPrompt = loreBlock.Length > 0
            ? $"{characterBlock}\n\n{locationBlock}\n\nBegin the adventure with this premise and lore:\n{loreBlock}\n\n{adventureLore}\n\n{mysteryBlock}"
            : $"{characterBlock}\n\n{locationBlock}\n\nBegin the adventure by describing the starting scene. Use the world of {Prompts.GetAdventure(session.Adventure).World}.\n\n{adventureLore}\n\n{mysteryBlock}";

        var reply = await AskNarrator(session, openingPrompt);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = reply });
        session.Status = "playing";
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> JoinLobby(string sessionId, string userId, Character? character = null, string? characterId = null)
    {
        var session = Require(sessionId);
        if (session.Status == "ended") throw new InvalidOperationException("Lobby has ended.");
        if (!session.Players.Contains(userId))
        {
            session.Players.Add(userId);
            session.Ready = [];
        }
        // Reconnecting cannot swap a combatant's sheet mid-fight.
        if (session.Combat?.Active == true && Heroes(session.Combat).Any(h => Owner(session, h) == userId)) return session;
        // Give the joiner their own sheet — loaded from their roster
        var resolved = character;
        if (characterId is not null) resolved = Services.Saves.LoadRosterCharacter(userId, characterId) ?? resolved;
        // Re-resolve on every join so the roster choice wins; fall back to an existing sheet
        session.Characters[userId] = resolved
            ?? (session.Characters.TryGetValue(userId, out var existing) ? existing : null)
            ?? Services.Saves.PlayerDefault(userId);
        session.Invited = [.. session.Invited.Where(id => id != userId)];
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> InviteToLobby(string sessionId, string userId)
    {
        var session = Require(sessionId);
        if (session.Status == "ended") throw new InvalidOperationException("Lobby has ended.");
        if (!session.Players.Contains(userId) && !session.Invited.Contains(userId))
        {
            session.Invited.Add(userId);
        }
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> EndLobby(string sessionId)
    {
        var session = Require(sessionId);
        session.Status = "ended";
        await Persist(session);
        return session;
    }

    protected SavedSession Require(string sessionId) =>
        _sessions.TryGetValue(sessionId, out var session)
            ? session
            : throw new InvalidOperationException("Session not found.");

    protected SavedSession RequireForAction(string sessionId) =>
        _sessions.TryGetValue(sessionId, out var session)
            ? session
            : throw new InvalidOperationException("Session not found. Start a new adventure.");

    // -- messages ----------------------------------------------------------------

    /// <summary>
    /// Assemble the DM prompt for a player line: character + party + lore +
    /// mystery + location context, with roll/combat advisories.
    /// </summary>
    private async Task<string> BuildPlayerPrompt(SavedSession session, string? actorUserId, string trimmed)
    {
        var actor = CharacterFor(session, actorUserId);
        var lower = trimmed.ToLowerInvariant();
        var augmented = $"{CharacterBlock(actor, SceneFor(session, actorUserId))}\n\n{PartyBlock(session, actorUserId)}\n\n{trimmed}";

        if (System.Text.RegularExpressions.Regex.IsMatch(lower, @"\broll\b|\bcheck\b|\bd20\b"))
        {
            var mod = Tools.AbilityMod(actor.Stats.Str);
            augmented += $"\n[Note: player asked for a roll/check — prefer the action buttons for real d20 mechanics. STR mod is {(mod >= 0 ? "+" : "")}{mod}.]";
        }

        if (session.Combat is not null && Participating(session, actorUserId))
        {
            augmented += $"\n[Combat is active: {CombatEngine.MonsterHpBar(session.Combat)}. Use Attack to resolve combat — do not invent combat outcomes in narration.]";
        }

        var lore = LoreRetrieval.RetrieveLore(Services.Config.DataDir, trimmed, 3);
        var loreBlock = LoreRetrieval.FormatLoreContext(lore);
        var mysteryBlock = MysteryContext(session);
        var locationBlock = LocationContext(SceneFor(session, actorUserId));
        if (loreBlock.Length > 0) augmented += $"\n\nRelevant Info:\n{loreBlock}";
        if (mysteryBlock.Length > 0) augmented += $"\n\n{mysteryBlock}";
        if (locationBlock.Length > 0) augmented += $"\n\n{locationBlock}";
        return augmented;
    }

    public async Task<SavedSession> SendPlayerMessage(string sessionId, string? actorUserId, string userInput)
    {
        var session = RequireForAction(sessionId);
        var trimmed = userInput.Trim();
        if (trimmed.Length == 0) throw new InvalidOperationException("Empty message.");

        var username = actorUserId is not null ? Services.Saves.GetUsername(actorUserId) : null;
        session.UiMessages.Add(new SavedMessage { Role = "user", Content = trimmed, UserId = actorUserId, Username = username });

        var augmented = await BuildPlayerPrompt(session, actorUserId, trimmed);
        var reply = await AskNarrator(session, augmented);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = reply, NarrationId = Guid.NewGuid().ToString() });
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> SendPlayerMessageStream(string sessionId, string? actorUserId, string userInput,
        Action<string> onChunk)
    {
        var session = RequireForAction(sessionId);
        var trimmed = userInput.Trim();
        if (trimmed.Length == 0) throw new InvalidOperationException("Empty message.");

        var username = actorUserId is not null ? Services.Saves.GetUsername(actorUserId) : null;
        session.UiMessages.Add(new SavedMessage { Role = "user", Content = trimmed, UserId = actorUserId, Username = username });

        var augmented = await BuildPlayerPrompt(session, actorUserId, trimmed);
        var reply = await AskNarrator(session, augmented, onChunk);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = reply, NarrationId = Guid.NewGuid().ToString() });
        await Persist(session);
        return session;
    }

    // -- simple actions ------------------------------------------------------------

    public async Task<SavedSession> PerformAction(string sessionId, string? actorUserId, string kind,
        string? skill = null, int? dc = null, int? amount = null, string? userText = null)
    {
        var session = RequireForAction(sessionId);
        var character = CharacterFor(session, actorUserId);
        if (Participating(session, actorUserId)) throw new InvalidOperationException("Use combat actions during combat.");
        ActionResult result;
        switch (kind)
        {
            case "attack":
                result = Tools.AttackAction(character, Services.Rng);
                break;
            case "check":
                result = Tools.SkillCheckAction(character, skill ?? "str", dc ?? 15, Services.Rng);
                break;
            case "damage":
                result = Tools.DamageAction(amount ?? 5);
                break;
            case "heal":
                result = Tools.HealAction(character, amount ?? 5);
                break;
            default:
                throw new InvalidOperationException($"Unknown action: {kind}");
        }
        return await NarrateAction(session, result, userText ?? result.Label, actorUserId);
    }

    private async Task<SavedSession> NarrateAction(SavedSession session, ActionResult actionResult,
        string userText, string? actorUserId)
    {
        var actor = CharacterFor(session, actorUserId);
        if (actionResult.HpDelta is { } delta && delta != 0)
        {
            actor.Hp = Math.Clamp(actor.Hp + delta, 0, actor.MaxHp); // applyHpDelta
            SetCharacter(session, actorUserId, actor);
        }

        var chip = Tools.FormatActionResult(actionResult);
        var actionLine = $"Action: {actionResult.Label}. {actionResult.Detail}";
        var lore = LoreRetrieval.RetrieveLore(Services.Config.DataDir, userText.Length > 0 ? userText : actionLine, 3);
        var loreBlock = LoreRetrieval.FormatLoreContext(lore);
        var mysteryBlock = MysteryContext(session);
        var charCtx = CharacterBlock(CharacterFor(session, actorUserId), SceneFor(session, actorUserId));

        var augmented = $"{charCtx}\n\n{actionLine}\n{chip}";
        if (loreBlock.Length > 0) augmented += $"\n\nRelevant Info:\n{loreBlock}";
        if (mysteryBlock.Length > 0) augmented += $"\n\n{mysteryBlock}";
        augmented += "\n\nNarrate the outcome vividly but concisely. Do not invent dice outcomes beyond the tool results.";

        var reply = await AskNarrator(session, augmented);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = reply, Chip = chip });
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> RollDiceAction(string sessionId, string? actorUserId, int sides, int numDice = 1, int modifier = 0)
    {
        var session = Require(sessionId);
        Dice.ValidateDiceType(sides);
        var result = Dice.RollWithLabel(sides, numDice, modifier, Services.Rng);
        session.DiceHistory = [.. session.DiceHistory, result];
        if (session.DiceHistory.Count > 20) session.DiceHistory = [.. session.DiceHistory[^20..]];

        var chip = $"{result.Label} = {result.Total} ({string.Join(", ", result.Rolls)}{(modifier != 0 ? $" + {modifier}" : "")})";
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = chip, Chip = chip });
        await Persist(session);
        return session;
    }

    public async Task<SavedSession> RestCharacter(string sessionId, string? actorUserId, string kind = "short")
    {
        var session = Require(sessionId);
        var actor = CharacterFor(session, actorUserId);
        if (Participating(session, actorUserId)) throw new InvalidOperationException("Cannot rest during combat.");
        if (kind == "long")
        {
            // Long rest: full heal, slots restored, most conditions cleared.
            actor.Hp = actor.MaxHp;
            actor.SpellSlots = Spells.MaxSlots(actor.CharClass, actor.Level);
            SetCharacter(session, actorUserId, actor);
            var chip = $"Long rest — fully restored ({actor.MaxHp}/{actor.MaxHp} HP, spell slots renewed)";
            session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = chip, Chip = chip });
            await Persist(session);
            return session;
        }
        // Short rest: heal a hit-die chunk (d8 + CON) and refresh one level-1 slot for casters.
        var conMod = Tools.AbilityMod(actor.Stats.Con);
        var healed = Math.Min(actor.MaxHp - actor.Hp, Math.Max(1, 4 + 1 + conMod));
        actor.Hp += healed;
        if (actor.SpellSlots is not null && actor.SpellSlots.ContainsKey("1"))
        {
            var max = Spells.MaxSlots(actor.CharClass, actor.Level).GetValueOrDefault("1", 0);
            actor.SpellSlots["1"] = Math.Min(max, actor.SpellSlots.GetValueOrDefault("1", 0) + 1);
        }
        SetCharacter(session, actorUserId, actor);
        var restChip = $"Short rest — +{healed} HP ({actor.Hp}/{actor.MaxHp})";
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = restChip, Chip = restChip });
        await Persist(session);
        return session;
    }

    /// <summary>Mark a clue discovered and narrate the discovery.</summary>
    public async Task<SavedSession> DiscoverClue(string sessionId, string? actorUserId, string clueId)
    {
        var session = Require(sessionId);

        var mystery = Services.Data.LoadMystery("marsa-vanily");
        if (mystery is null) throw new InvalidOperationException("Mystery not found.");
        var clue = mystery.Clues.Find(c => c.Id == clueId);
        if (clue is null) throw new InvalidOperationException($"Unknown clue: {clueId}");

        var flag = $"clue:{clue.Id}";
        if (!session.Flags.Contains(flag)) session.Flags.Add(flag);

        var known = session.Flags.Where(f => f.StartsWith("clue:")).Select(f => f[5..]).ToList();
        var actor = CharacterFor(session, actorUserId);
        var mysteryBlock = MysteryContext(session);
        var charCtx = CharacterBlock(actor, SceneFor(session, actorUserId));
        var lore = LoreRetrieval.RetrieveLore(Services.Config.DataDir, clue.Name, 2);
        var loreBlock = LoreRetrieval.FormatLoreContext(lore);

        var augmented = $"{charCtx}\n\nClue discovered: {clue.Name} — {clue.Description}\n\nThe player has now discovered {known.Count}/{mystery.Clues.Count} clues.\n{mysteryBlock}";
        if (loreBlock.Length > 0) augmented += $"\n\nRelevant Info:\n{loreBlock}";
        augmented += "\n\nNarrate the discovery vividly but concisely. Do not reveal secrets beyond what the player has discovered.";

        var reply = await AskNarrator(session, augmented);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = reply, Chip = $"Clue: {clue.Name}" });
        await Persist(session);
        return session;
    }
}
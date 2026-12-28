using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>SessionEngine part 3: NPCs, stealth, exploration, gear, travel, quests.</summary>
public partial class SessionEngine
{
    private static readonly string[] BrewerSeals = ["rain", "barley", "flame"];
    private const string Potion = "Health potion";

    /// <summary>A conversation older than this (no new exchange) is no longer "live".</summary>
    private const int NpcTalkTtlMs = 180_000;

    /// <summary>Live NPC conversations for the poll payload — dropped once they go stale.</summary>
    public Dictionary<string, NpcTalk> ActiveNpcTalks(SavedSession session)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var output = new Dictionary<string, NpcTalk>(StringComparer.Ordinal);
        if (session.NpcTalks is null) return output;
        foreach (var (id, talk) in session.NpcTalks)
        {
            if (now - talk.UpdatedAt < NpcTalkTtlMs) output[id] = talk;
        }
        return output;
    }

    /// <summary>Append one exchange to an NPC's live conversation (a new speaker starts a new record).</summary>
    public async Task RecordNpcTalk(string? sessionId, NpcTalkRecord talk)
    {
        var session = sessionId is not null && _sessions.TryGetValue(sessionId, out var s) ? s : null;
        if (session is null) return;
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        session.NpcTalks ??= new Dictionary<string, NpcTalk>(StringComparer.Ordinal);
        session.NpcTalks.TryGetValue(talk.NpcId, out var prev);
        var sameSpeaker = prev?.UserId == talk.UserId;
        var lines = sameSpeaker ? prev!.Lines : [];
        lines.Add(new NpcTalkLine { Speaker = "player", Text = talk.PlayerText });
        lines.Add(new NpcTalkLine { Speaker = "npc", Text = talk.Reply });
        if (lines.Count > 40) lines.RemoveRange(0, lines.Count - 40);
        session.NpcTalks[talk.NpcId] = new NpcTalk
        {
            NpcId = talk.NpcId,
            NpcName = talk.NpcName,
            UserId = talk.UserId,
            Username = talk.Username,
            Lines = lines,
            StartedAt = sameSpeaker ? prev!.StartedAt : now,
            UpdatedAt = now,
        };
        await Persist(session);
    }

    public sealed record NpcTalkRecord(string NpcId, string NpcName, string UserId, string Username, string PlayerText, string Reply);

    /// <summary>The speaker closed the dialog — the conversation is over for everyone listening.</summary>
    public async Task EndNpcTalk(string sessionId, string npcId)
    {
        if (!_sessions.TryGetValue(sessionId, out var session) || session.NpcTalks is null || !session.NpcTalks.ContainsKey(npcId)) return;
        session.NpcTalks.Remove(npcId);
        await Persist(session);
    }

    public sealed class NpcActionInput
    {
        public string NpcId { get; set; } = "";
        public string Action { get; set; } = "";
        public string? Item { get; set; }
        public string? Mode { get; set; }
    }

    /// <summary>
    /// Trade with or pickpocket an NPC. Deterministic — the engine resolves it
    /// and the result is written straight to the shared feed.
    /// </summary>
    public async Task<SavedSession> NpcAction(SavedSession session, string? uid, NpcActionInput input)
    {
        if (Participating(session, uid)) throw new InvalidOperationException("Finish the encounter first.");
        var actor = CharacterFor(session, uid);
        var world = Services.Data.LoadWorld();
        var npc = world.Npcs.Find(n => n.Id == input.NpcId);
        if (npc is null) throw new InvalidOperationException("Unknown NPC.");
        if (SceneFor(session, uid) != npc.Location) throw new InvalidOperationException($"You need to be where {npc.Name} is.");
        var dc = npc.PassivePerception;
        session.NpcState ??= new Dictionary<string, NpcStateOverride>(StringComparer.Ordinal);
        List<string> npcInv = session.NpcState.TryGetValue(npc.Id, out var overrideState) && overrideState.Inventory is not null
            ? [.. overrideState.Inventory]
            : [.. npc.Inventory];
        bool Unseen(string id) => session.Hidden is not null && !session.Hidden.SeenBy.Contains(id);
        string text;
        string chip;
        void SaveNpcInv() => session.NpcState[npc.Id] = new NpcStateOverride { Inventory = [.. npcInv] };

        if (input.Action == "steal")
        {
            // A pickpocket needs a steady hand AND close quarters.
            var scene = SceneFor(session, uid) ?? "";
            var layout = Services.Scenes.LoadSceneLayout(scene);
            var spot = layout?.Hotspots.Find(h => h.Kind == SceneHotspotKind.Npc && h.RefId == npc.Id);
            if (spot is not null)
            {
                var sprite = Services.Sprites.GetSpritePositions(session.Id, scene).Find(s => s.UserId == uid);
                if (sprite is null || Distance(sprite.X, sprite.Y, spot.X, spot.Y) > 90)
                    throw new InvalidOperationException($"Move closer to {npc.Name} to pickpocket.");
            }
            var item = input.Item ?? "";
            var index = npcInv.IndexOf(item);
            if (index < 0) throw new InvalidOperationException($"{npc.Name} isn't carrying a {item}.");
            var bonus = Unseen(npc.Id) ? 5 : 0;
            var roll = Tools.RollDice(20, 1, Tools.AbilityMod(actor.Stats.Dex) + bonus, Services.Rng);
            if (roll.Total >= dc)
            {
                npcInv.RemoveAt(index);
                SaveNpcInv();
                actor.Inventory.Add(item);
                chip = $"Pickpocket · {roll.Total} vs PP {dc}{(bonus > 0 ? " (+5 hidden)" : "")} · LIFTED";
                text = $"{actor.Name} lifts the {item} off {npc.Name} — clean as a whistle.";
            }
            else
            {
                // Spotted in the act: this NPC is wary from now on, but you are not unhidden.
                session.Hidden ??= new HiddenState { Roll = -1 };
                if (!session.Hidden.SeenBy.Contains(npc.Id)) session.Hidden.SeenBy.Add(npc.Id);
                chip = $"Pickpocket · {roll.Total} vs PP {dc} · CAUGHT";
                text = $"{npc.Name} catches {actor.Name}'s wrist. “Hands off.” The {item} stays put.";
            }
        }
        else if (input.Action == "trade")
        {
            var item = input.Item ?? "";
            var mode = input.Mode ?? "barter"; // "barter" (wants-based) | "sell" | "buy"
            if (mode == "buy")
            {
                var wanted = input.Item ?? "";
                var idx = npcInv.FindIndex(i => string.Equals(i, wanted, StringComparison.OrdinalIgnoreCase));
                if (idx < 0) throw new InvalidOperationException($"{npc.Name} isn't selling that.");
                var price = Items.ItemPrice(npcInv[idx]);
                if ((actor.Gold ?? 0) < price) throw new InvalidOperationException($"Not enough gold — {price} gp for {npcInv[idx]}.");
                npcInv.RemoveAt(idx);
                // TS reads npcInv[idx] AFTER the splice — the NEXT item shifts into the slot
                var bought = idx < npcInv.Count ? npcInv[idx] : wanted;
                SaveNpcInv();
                actor.Inventory.Add(bought);
                actor.Gold = (actor.Gold ?? 0) - price;
                chip = $"Bought {bought} for {price} gp";
                text = $"{actor.Name} counts out {price} gold. {npc.Name} slides the {wanted} across.";
            }
            else if (mode == "sell")
            {
                if (!actor.Inventory.Contains(item)) throw new InvalidOperationException($"{actor.Name} isn't carrying a {item}.");
                var price = Items.SellPrice(item);
                actor.Inventory.RemoveAt(actor.Inventory.IndexOf(item));
                actor.Gold = (actor.Gold ?? 0) + price;
                npcInv.Add(item);
                SaveNpcInv();
                chip = $"Sold {item} for {price} gp";
                text = $"{actor.Name} hands over the {item}. {npc.Name} pays {price} gold without haggling.";
            }
            else
            {
                if (!actor.Inventory.Contains(item)) throw new InvalidOperationException($"{actor.Name} isn't carrying a {item}.");
                if (!npc.Wants.Contains(item)) throw new InvalidOperationException($"{npc.Name} has no use for a {item}.");
                if (npcInv.Count == 0) throw new InvalidOperationException($"{npc.Name} has nothing left to trade.");
                var give = npcInv[0];
                actor.Inventory.RemoveAt(actor.Inventory.IndexOf(item));
                npcInv.RemoveAt(0);
                SaveNpcInv();
                actor.Inventory.Add(give);
                chip = $"Trade · {item} → {give}";
                text = $"{actor.Name} passes over the {item}. {npc.Name} slides a {give} across in return, no questions asked.";
            }
        }
        else
        {
            throw new InvalidOperationException("Unknown action.");
        }
        SetCharacter(session, uid, actor);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = text, Chip = chip });
        await Persist(session);
        return session;
    }

    /// <summary>Hide (or step back out). The stealth total is rolled once and beats NPC perception.</summary>
    public async Task<SavedSession> HideCharacter(SavedSession session, string? uid, bool hide)
    {
        var actor = CharacterFor(session, uid);
        if (!hide)
        {
            session.Hidden = null;
            await Persist(session);
            return session;
        }
        var roll = Tools.RollDice(20, 1, Tools.AbilityMod(actor.Stats.Dex), Services.Rng).Total;
        session.Hidden = new HiddenState { Roll = roll };
        session.UiMessages.Add(new SavedMessage
        {
            Role = "assistant",
            Content = $"{actor.Name} slips into the shadows, back against the wall, breathing slow.",
            Chip = $"Hide · {roll} to beat Perception",
        });
        await Persist(session);
        return session;
    }

    /// <summary>
    /// The local player walked into an NPC's view cone while hidden — perception
    /// rolls against the stored stealth total. Unseen checks stay silent, being
    /// spotted is public.
    /// </summary>
    public async Task NpcPerception(SavedSession session, string? uid, string npcId)
    {
        if (session.Hidden is null || session.Hidden.SeenBy.Contains(npcId)) return;
        var world = Services.Data.LoadWorld();
        var npc = world.Npcs.Find(n => n.Id == npcId);
        if (npc is null || SceneFor(session, uid) != npc.Location) return;
        var dc = npc.PassivePerception;
        var roll = session.Hidden.Roll;
        if (roll >= dc) return; // unseen — nothing to report
        var actor = CharacterFor(session, uid);
        session.Hidden = null;
        session.UiMessages.Add(new SavedMessage
        {
            Role = "assistant",
            Content = $"{npc.Name}{(npc.Type.Length > 0 ? $" the {npc.Type}" : "")} clocks {actor.Name} slipping along the wall. “I see you.”",
            Chip = $"Perception {dc} vs Hide {roll} · SPOTTED",
        });
        await Persist(session);
    }

    /// <summary>One shared vault per campaign. Flags are the truth; the LLM only narrates.</summary>
    public async Task<SavedSession> Explore(SavedSession session, string? uid, string id, Vec2? pos = null)
    {
        var cellar = id == "drink" ? null : Services.Scenes.LoadSceneLayout("kettle-cellar");
        if (Participating(session, uid)) throw new InvalidOperationException("Finish the encounter first.");
        var actor = CharacterFor(session, uid);
        var flags = session.Flags;
        bool Has(string key) => flags.Contains($"cellar:{key}");
        string text;
        string chip;
        if (id == "drink")
        {
            var index = actor.Inventory.IndexOf(Potion);
            if (index < 0 || actor.Hp >= actor.MaxHp) throw new InvalidOperationException("No potion needed or available.");
            var healed = Math.Min(actor.MaxHp - actor.Hp, Tools.RollDice(4, 2, 2, Services.Rng).Total);
            actor.Inventory.RemoveAt(index);
            actor.Hp += healed;
            chip = $"Health potion · 2d4+2 · +{healed} HP";
            text = $"{actor.Name} drinks the ruby cordial. Warmth returns to their fingers.";
        }
        else
        {
            var h = cellar?.Hotspots.Find(h => h.Kind == SceneHotspotKind.Sign && h.Id == id);
            if (h is null || SceneFor(session, uid) != "kettle-cellar" || pos is null)
                throw new InvalidOperationException("That is not here.");
            var trap = id.StartsWith("arrow-");
            if (Distance(pos.X, pos.Y, h.X, h.Y) > (h.Radius ?? 40) * (trap ? 1 : 1.6))
                throw new InvalidOperationException("Move closer.");
            if (id == "recipe")
            {
                if (!flags.Contains("cellar:recipe-read")) session.Flags = [.. flags, "cellar:recipe-read"];
                chip = "The brewer’s verse";
                text = "First let the clouds fill my kettle. Next pour in the golden harvest. Only then may the hearth wake.\nThree seals, one brew. A sour note starts the song again.";
            }
            else if (BrewerSeals.Contains(id))
            {
                if (Has("open")) throw new InvalidOperationException("The seals are already lit.");
                var count = BrewerSeals.Count(key => Has(key));
                if (BrewerSeals[count] != id)
                {
                    session.Flags = [.. flags.Where(flag => !BrewerSeals.Any(key => flag == $"cellar:{key}"))];
                    text = "A sour note rings out. All three seals go dark. Read the brewer’s verse and try again.";
                    chip = "Seals · 0/3";
                }
                else
                {
                    flags.Add($"cellar:{id}");
                    if (count == 2) flags.Add("cellar:open");
                    text = count == 2
                        ? "The last note hangs in the air. The iron gate rises, and a goblin scrambles to hide a brass key."
                        : $"The {id} seal glows. A clear note echoes through the cellar.";
                    chip = $"Seals · {count + 1}/3";
                }
            }
            else if (trap || id == "vault-chest")
            {
                if (Has(id)) throw new InvalidOperationException(trap ? "The tiles are spent." : "The chest is empty.");
                if (!trap && !(Has("open") && flags.Contains("slain:kettle-cellar:vault-guard")))
                    throw new InvalidOperationException("The vault is locked.");
                flags.Add($"cellar:{id}");
                var ability = trap ? "dex" : "con";
                var score = trap ? actor.Stats.Dex : actor.Stats.Con;
                var save = Tools.RollDice(20, 1, Tools.AbilityMod(score), Services.Rng).Total;
                var damage = save >= 12 ? 0 : Math.Min(actor.Hp, Tools.RollDice(4, 1, trap ? 0 : 1, Services.Rng).Total);
                actor.Hp -= damage;
                chip = $"{ability.ToUpperInvariant()} save {save} vs 12 · {(damage > 0 ? $"−{damage} HP" : "saved")}";
                if (trap)
                {
                    text = $"A tile sinks! A volley of spectral arrows {(damage > 0 ? $"clips {actor.Name}" : $"whistles past {actor.Name}")}. The red light fades.";
                }
                else
                {
                    actor.Inventory.Add(Potion);
                    actor.Inventory.Add(Potion);
                    actor.Inventory.Add(Potion);
                    chip += " · +3 health potions";
                    text = $"Poison sprays from the brass clasp! {actor.Name} {(damage > 0 ? "staggers back, coughing" : "holds their breath")}.\nThree ruby bottles lie in the velvet lining. Drink them from Menu → Items.";
                }
                if (actor.Hp == 0) text += "\nYou are down. Rest from Menu → Actions to recover.";
            }
            else
            {
                throw new InvalidOperationException("Nothing to use here.");
            }
        }
        SetCharacter(session, uid, actor);
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = text, Chip = chip });
        await Persist(session);
        return session;
    }

    public async Task UpdateAppearance(SavedSession session, string? uid, Appearance input)
    {
        var sheet = uid is not null && session.Characters.TryGetValue(uid, out var byUser) ? byUser : session.Character;
        if (sheet is null) throw new InvalidOperationException("No character for this player.");
        sheet.Appearance = AppearanceRules.Normalize(input);
        SetCharacter(session, uid, sheet);
        await Persist(session);
    }

    public async Task<SavedSession> SetScene(string sessionId, string? actorUserId, string sceneId)
    {
        var session = Require(sessionId);
        if (Participating(session, actorUserId)) throw new InvalidOperationException("Finish combat before travelling.");
        if (actorUserId is not null)
        {
            session.PlayerScenes ??= new Dictionary<string, string>(StringComparer.Ordinal);
            session.PlayerScenes[actorUserId] = sceneId;
            Services.Sprites.ClearSpritePosition(sessionId, actorUserId);
            // Remember the place for the map's fog of war.
            session.VisitedScenes ??= new Dictionary<string, List<string>>(StringComparer.Ordinal);
            var visited = session.VisitedScenes.TryGetValue(actorUserId, out var v) ? v : [];
            if (!visited.Contains(sceneId)) session.VisitedScenes[actorUserId] = [.. visited, sceneId];
        }
        else
        {
            session.Scene = sceneId;
        }
        var chip = $"Scene: {sceneId}";
        session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = chip, Chip = chip });
        await Persist(session);
        return session;
    }

    /// <summary>Equip or unequip a weapon/armor/shield by item name from the actor's inventory.</summary>
    public async Task<SavedSession> EquipItem(SavedSession session, string? actorUserId, string slot, string? item)
    {
        var actor = CharacterFor(session, actorUserId);
        var equipped = actor.Equipped is null
            ? new EquippedGear()
            : new EquippedGear { Weapon = actor.Equipped.Weapon, Armor = actor.Equipped.Armor, Shield = actor.Equipped.Shield };
        if (item is null)
        {
            switch (slot)
            {
                case "weapon": equipped.Weapon = null; break;
                case "armor": equipped.Armor = null; break;
                case "shield": equipped.Shield = null; break;
            }
        }
        else
        {
            var owned = actor.Inventory.Find(i => string.Equals(i, item, StringComparison.OrdinalIgnoreCase));
            if (owned is null) throw new InvalidOperationException($"{actor.Name} isn't carrying a {item}.");
            var def = Items.FindItem(owned);
            var expected = slot switch
            {
                "weapon" => ItemType.Weapon,
                "armor" => ItemType.Armor,
                "shield" => ItemType.Shield,
                _ => (ItemType?)null,
            };
            var ok = expected is not null && def?.Type == expected;
            if (!ok) throw new InvalidOperationException($"{owned} isn't {(slot == "weapon" ? "a weapon" : slot == "armor" ? "armor" : "a shield")}.");
            switch (slot)
            {
                case "weapon": equipped.Weapon = owned; break;
                case "armor": equipped.Armor = owned; break;
                case "shield": equipped.Shield = owned; break;
            }
        }
        actor.Equipped = equipped;
        // Recompute sheet-facing stats from gear
        var d = DerivedStats.DeriveCombat(actor);
        actor.Ac = d.Ac;
        actor.AttackBonus = d.AttackBonus;
        actor.DamageDice = d.DamageDice;
        SetCharacter(session, actorUserId, actor);
        await Persist(session);
        return session;
    }
}
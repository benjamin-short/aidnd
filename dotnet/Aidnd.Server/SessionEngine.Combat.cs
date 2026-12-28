using System.Runtime.CompilerServices;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>SessionEngine part 4: the BG3-style combat flow (startCombat, turn
/// resolution, monster slots, opportunity attacks, surfaces, spell casts).</summary>
public partial class SessionEngine
{
    // -- transient visual cues (TS effects WeakMap; never replayed from a save) --

    public sealed record Cue(string Actor, string Kind, Vec2? Target = null, int? Amount = null);

    private readonly ConditionalWeakTable<CombatState, List<(Cue Cue, long At)>> _effects = new();

    private void Animate(CombatState fight, string actor, string kind, Vec2? target = null, int? amount = null)
    {
        var list = _effects.GetValue(fight, _ => []);
        lock (list)
        {
            var kept = list.Count > 7 ? list[^7..].ToArray() : [.. list];
            list.Clear();
            list.AddRange(kept);
            list.Add((new Cue(actor, kind, target, amount), DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()));
        }
    }

    /// <summary>Cues younger than 650ms, with their age in ms.</summary>
    public List<object> RecentEffects(CombatState fight)
    {
        if (!_effects.TryGetValue(fight, out var list)) return [];
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        lock (list)
        {
            return
            [.. list
                .Where(x => now - x.At < 650)
                .Select(x => (object)new { actor = x.Cue.Actor, kind = x.Cue.Kind, target = x.Cue.Target, amount = x.Cue.Amount, age = now - x.At })];
        }
    }

    // -- turn-slot helpers --------------------------------------------------------

    private bool OfflineTurn(SavedSession session)
    {
        var fight = session.Combat;
        if (fight?.Active != true || fight.Source is null || fight.InitiativeOrder is null) return false;
        var (order, cursor) = (fight.InitiativeOrder.Order, fight.InitiativeOrder.Cursor);
        var actor = Heroes(fight).Find(h => h.Id == order[cursor]);
        return actor is not null && !Services.Sprites.GetSpritePositions(session.Id, fight.Source.Scene)
            .Any(p => p.UserId == Owner(session, actor));
    }

    public Task RecruitNearby(SavedSession session, bool opening = false)
    {
        var fight = session.Combat;
        bool isPlaying;
        lock (_flagsLock) isPlaying = _playingSlots.Contains(session);
        if (fight?.Active != true || fight.Source is null || isPlaying) return Task.CompletedTask;
        var changed = false;
        foreach (var point in Services.Sprites.GetSpritePositions(session.Id, fight.Source.Scene))
        {
            var id = point.UserId;
            if (!session.Characters.TryGetValue(id, out var sheet)) continue;
            if (SceneFor(session, id) != fight.Source.Scene ||
                !session.Players.Contains(id) ||
                sheet.Hp <= 0 ||
                Heroes(fight).Any(h => Owner(session, h) == id)) continue;
            if (!CombatEngine.LivingMonsters(fight).Any(m => m.Pos is not null && Distance(m.Pos.X, m.Pos.Y, point.X, point.Y) <= CombatScale.JoinRadius)) continue;
            CombatEngine.AddHero(fight, id, sheet, new Vec2(point.X, point.Y), opening, Services.Rng);
            changed = true;
        }
        if (changed && !opening) return Persist(session);
        return Task.CompletedTask;
    }

    /// <summary>Resolve automatic slots, stopping at the next conscious hero.</summary>
    private async Task Advance(SavedSession session, CombatState fight, List<string> chips, List<string> lines, bool opening = false)
    {
        lock (_flagsLock)
        {
            _resolving.Add(session);
            _playingSlots.Add(session);
        }
        try
        {
            await ResolveSlots(session, fight, chips, lines, opening);
        }
        finally
        {
            lock (_flagsLock)
            {
                _playingSlots.Remove(session);
                _resolving.Remove(session);
            }
        }
    }

    private async Task ResolveSlots(SavedSession session, CombatState fight, List<string> chips, List<string> lines, bool opening)
    {
        var init = fight.InitiativeOrder!;
        void Step()
        {
            init.Cursor = (init.Cursor + 1) % init.Order.Count;
            if (init.Cursor == 0)
            {
                fight.Round++;
                if (fight.Bless is not null)
                {
                    fight.Bless = fight.Bless with { Rounds = fight.Bless.Rounds - 1 };
                    if (fight.Bless.Rounds <= 0)
                    {
                        fight.Bless = null;
                        foreach (var c in fight.Combatants.OfType<PlayerCombatant>())
                            if (c.Concentrating == "bless") c.Concentrating = null;
                    }
                }
            }
        }
        if (!opening) Step();
        while (true)
        {
            var living = Heroes(fight).Where(h => CharacterFor(session, Owner(session, h) ?? "").Hp > 0).ToList();
            if (living.Count == 0)
            {
                fight.Active = false;
                lines.Add("The party is down.");
                return;
            }
            var c = fight.Combatants.Find(x => x.Id == init.Order[init.Cursor])!;
            if (c is PlayerCombatant player && living.Contains(player))
            {
                player.Dodging = fight.Dodging = fight.Disengaged = fight.ActionUsed = false;
                player.BonusUsed = false;
                player.ReactionUsed = false;
                fight.Movement = new MovementBudget(0, CombatScale.MovementPerTurn);
                foreach (var exp in CombatEngine.TickConditions(player)) chips.Add($"{player.Name} is no longer {exp.ToString().ToLowerInvariant()}.");
                var burn = BurnTick(fight, player.Pos);
                if (burn > 0)
                {
                    var uid = Owner(session, player);
                    if (uid is not null && session.Characters.TryGetValue(uid, out var sheet))
                    {
                        sheet.Hp = Math.Max(0, sheet.Hp - burn);
                        SetCharacter(session, uid, sheet);
                        chips.Add($"{sheet.Name} burns for {burn} fire damage.");
                    }
                }
                TickSurfaces(fight);
                return;
            }
            if (c is MonsterCombatant monster && monster.Alive)
            {
                monster.Reacted = false;
                foreach (var exp in CombatEngine.TickConditions(monster)) chips.Add($"{monster.Name} is no longer {exp.ToString().ToLowerInvariant()}.");
                var burn = BurnTick(fight, monster.Pos);
                if (burn > 0)
                {
                    monster.Hp = Math.Max(0, monster.Hp - burn);
                    chips.Add($"{monster.Name} burns for {burn} fire damage.");
                    if (monster.Hp <= 0)
                    {
                        monster.Alive = false;
                        chips.Add($"The {monster.Name} falls!");
                        if (CombatEngine.AllMonstersDown(fight))
                        {
                            fight.Active = false;
                            AwardCombatXpAndMark(session, fight, chips);
                            lines.Add("The last foe collapses.");
                            return;
                        }
                        Step();
                        continue;
                    }
                }
                if (CombatEngine.HasCondition(monster, ConditionId.Paralyzed))
                {
                    chips.Add($"{monster.Name} is paralyzed and cannot act.");
                    await Task.Delay(400);
                    Step();
                    continue;
                }
                if (CombatEngine.HasCondition(monster, ConditionId.Grappled))
                {
                    chips.Add($"{monster.Name} is held fast and cannot move.");
                }
                double Gap(PlayerCombatant h) => monster.Pos is not null && h.Pos is not null ? Distance(monster.Pos, h.Pos) : 0;
                var target = living.OrderBy(Gap).First();
                var uid = Owner(session, target);
                var start = monster.Pos;
                if (target.Pos is not null && !CombatEngine.HasCondition(monster, ConditionId.Grappled))
                    CloseDistance(fight, monster, target.Pos, lines);
                var stride = start is not null && monster.Pos is not null ? Distance(start, monster.Pos) : 0;
                fight.LastExchange = $"{monster.Name} → {target.Name} · {(int)Math.Round(stride / 10)} ft moved";
                // Keep this initiative card active long enough to see the approach and its own result.
                await Task.Delay(Math.Max(180, (int)(stride / 240 * 1000)));
                if (Gap(target) <= CombatScale.ReachPx)
                {
                    MonsterSlotStrike(session, uid, fight, CharacterFor(session, uid), monster, chips, lines);
                    fight.LastExchange = chips[^1];
                }
                else
                {
                    fight.LastExchange += " · out of reach";
                    chips.Add(fight.LastExchange);
                }
                await Task.Delay(550);
            }
            Step();
        }
    }

    private void CloseDistance(CombatState combat, MonsterCombatant monster, Vec2 playerPos, List<string> lines)
    {
        if (monster.Pos is not { } pos) return;
        var dx = playerPos.X - pos.X;
        var dy = playerPos.Y - pos.Y;
        var dist = Math.Sqrt(dx * dx + dy * dy);
        if (dist <= CombatScale.ReachPx) return;
        var stride = Math.Min(CombatScale.MovementPerTurn, dist - (CombatScale.ReachPx - 1));
        monster.Pos = new Vec2(pos.X + (dx / dist) * stride, pos.Y + (dy / dist) * stride);
        // Fan out around the target rather than stacking on a single pixel.
        var others = CombatEngine.LivingMonsters(combat).Where(m => m != monster).ToList();
        bool Clear(Vec2 point) => others.All(m => m.Pos is null || Distance(m.Pos, point) >= 38);
        if (!Clear(monster.Pos) && dist - stride <= CombatScale.ReachPx)
        {
            var angle = Math.Atan2(-dy, -dx);
            foreach (var offset in new[] { 1, -1, 2, -2, 3 })
            {
                var candidate = new Vec2(
                    playerPos.X + (CombatScale.ReachPx - 1) * Math.Cos(angle + offset),
                    playerPos.Y + (CombatScale.ReachPx - 1) * Math.Sin(angle + offset));
                var opposite = new Vec2(playerPos.X - dx, playerPos.Y - dy);
                if (Clear(candidate) && Distance(candidate, opposite) <= CombatScale.MovementPerTurn)
                {
                    monster.Pos = candidate;
                    break;
                }
            }
        }
        lines.Add($"The {monster.Name} closes the distance.");
    }

    private bool MonsterSlotStrike(SavedSession session, string? actorUserId, CombatState combat,
        Character actor, MonsterCombatant monster, List<string> chips, List<string> lines,
        string? chipLabel = null, string? line = null)
    {
        var heroC = Heroes(combat).Find(h => Owner(session, h) == actorUserId);
        var mResult = CombatEngine.MonsterAttack(actor, monster, heroC?.Dodging ?? false, monster,
            heroC?.Conditions ?? [], Services.Rng);
        Animate(combat, monster.Id, "dagger",
            Heroes(combat).Find(h => Owner(session, h) == actorUserId)?.Pos, mResult.Damage);
        actor.Hp = mResult.CharacterHpAfter;
        SetCharacter(session, actorUserId, actor);
        var heroC2 = Heroes(combat).Find(h => Owner(session, h) == actorUserId);
        if (heroC2?.Concentrating is not null && mResult.Damage > 0)
        {
            var dc = Math.Max(10, mResult.Damage / 2);
            var save = Tools.RollDice(20, 1, Tools.AbilityMod(actor.Stats.Con), Services.Rng).Total;
            if (save < dc)
            {
                var lost = heroC2.Concentrating;
                heroC2.Concentrating = null;
                if (lost == "bless") combat.Bless = null;
                chips.Add($"{actor.Name} loses concentration (CON save {save} vs DC {dc}).");
            }
        }
        combat.LastAction = LastActionKind.Monster;
        var advNote = mResult.Advantage ? " · advantage" : mResult.Disadvantage ? " · disadvantage" : "";
        chips.Add($"{monster.Name} vs {actor.Name} {chipLabel ?? "attacks"}: {(mResult.Hit ? (mResult.Crit ? "CRIT" : "HIT") : "MISS")}{advNote} · {mResult.AttackRoll} vs AC {DerivedStats.DeriveCombat(actor).Ac} · damage {mResult.Damage} ({mResult.DmgBreakdown})");
        lines.Add(line ?? $"The {monster.Name} seizes its opening.");
        return mResult.Defeated;
    }

    // -- surfaces ------------------------------------------------------------------

    /// <summary>Burning damage from standing in fire at the start of a turn.</summary>
    private int BurnTick(CombatState combat, Vec2? pos)
    {
        if (pos is null) return 0;
        var total = 0;
        foreach (var s in combat.Surfaces)
        {
            if (s.Kind != SurfaceKind.Fire) continue;
            if (Distance(s.X, s.Y, pos.X, pos.Y) <= s.R) total += Tools.RollDice(6, 1, 0, Services.Rng).Total;
        }
        return total;
    }

    /// <summary>Fire surfaces burn down over time.</summary>
    private static void TickSurfaces(CombatState combat)
    {
        if (combat.Surfaces.Count == 0) return;
        foreach (var s in combat.Surfaces)
        {
            if (s.Kind == SurfaceKind.Fire) s.Rounds -= 1;
        }
        combat.Surfaces = [.. combat.Surfaces.Where(s => s.Kind == SurfaceKind.Oil || s.Rounds > 0)];
    }

    /// <summary>Ignite any oil surface under/near a point (fire damage does this).</summary>
    private static void IgniteSurfaces(CombatState combat, Vec2? at, List<string> chips)
    {
        foreach (var s in combat.Surfaces)
        {
            if (s.Kind != SurfaceKind.Oil) continue;
            if (at is not null && Distance(s.X, s.Y, at.X, at.Y) > s.R + 20) continue;
            s.Kind = SurfaceKind.Fire;
            s.Rounds = 2;
            chips.Add("The oil ignites!");
        }
    }

    // -- XP bookkeeping ---------------------------------------------------------------

    private void AwardCombatXpAndMark(SavedSession session, CombatState combat, List<string> chips)
    {
        if (combat.Source is { } source)
        {
            var slainFlag = $"slain:{source.Scene}:{source.HotspotId}";
            if (!session.Flags.Contains(slainFlag)) session.Flags.Add(slainFlag);
            var questFlag = $"quest:felled:{source.HotspotId}";
            if (!session.Flags.Contains(questFlag)) session.Flags.Add(questFlag);
        }
        AwardCombatXp(session, combat, chips);
    }

    /// <summary>Award XP to every hero in the fight and level them up if they cross a threshold.</summary>
    private void AwardCombatXp(SavedSession session, CombatState combat, List<string> chips)
    {
        var xp = CombatEngine.CombatXp(combat);
        if (xp <= 0) return;
        foreach (var h in Heroes(combat))
        {
            var uid = Owner(session, h);
            if (uid is null || !session.Characters.TryGetValue(uid, out var sheet)) continue;
            var gained = Xp.AwardXp(sheet, xp); // con-scaled HP, slot refresh, xp/level update
            chips.Add($"+{xp} XP{(gained > 0 ? $" · {sheet.Name} reaches level {sheet.Level}!" : "")}");
        }
    }

    private async Task<SavedSession> WinCombat(SavedSession session, string? actorUserId, Character actor,
        CombatState combat, List<string> lines, List<string> chips, Func<string, Task<SavedSession>> finish)
    {
        combat.Active = false;
        AwardCombatXpAndMark(session, combat, chips);
        return await finish(string.Join(" ", lines));
    }

    // -- combat narration ----------------------------------------------------------------

    private async Task<SavedSession> NarrateCombat(SavedSession session, string chip, string narrative, string? actorUserId)
    {
        var actor = CharacterFor(session, actorUserId);
        // Publish the roll immediately, but open the dialog only once the prose is ready.
        var line = new SavedMessage
        {
            Role = "assistant",
            Content = $"{actor.Name} · {narrative}",
            Chip = chip,
            NarrationId = string.IsNullOrEmpty(Services.Config.OmlxApiKey) ? Guid.NewGuid().ToString() : null,
        };
        session.UiMessages.Add(line);
        if (session.Combat is not null) session.Combat.LastExchange = chip.Length > 0 ? chip : narrative;
        var prompt = $"{CharacterBlock(actor, SceneFor(session, actorUserId))}\n{narrative}\n{chip}\nNarrate this exchange briefly for the whole party. Name the actors. Do not invent rolls or damage.";
        await Persist(session);
        if (!string.IsNullOrEmpty(Services.Config.OmlxApiKey))
        {
            var id = session.Id;
            _ = Task.Run(async () =>
            {
                try
                {
                    var reply = await AskNarrator(session, prompt);
                    if (_sessions.GetValueOrDefault(id) != session) return;
                    line.Content = reply.Length > 0 ? reply : line.Content;
                    line.NarrationId = Guid.NewGuid().ToString();
                    StateOf(session).Revision++;
                    await Persist(session);
                }
                catch
                {
                    // Could not save combat narration — the chip line stands.
                }
            });
        }
        return session;
    }
}
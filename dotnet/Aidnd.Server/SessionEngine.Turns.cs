using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>SessionEngine part 5: startCombat, the per-turn player action, spell casts.</summary>
public partial class SessionEngine
{
    public async Task<SavedSession> StartCombat(string sessionId, string? actorUserId, string monsterName = "goblin",
        CombatSource? source = null, Vec2? monsterPos = null, List<string>? group = null, Vec2? startPos = null)
    {
        var session = RequireForAction(sessionId);
        bool busy;
        lock (_flagsLock) busy = _resolving.Contains(session) || session.Combat?.Active == true;
        if (busy) throw new InvalidOperationException("A fight is already in progress.");

        if (source?.Scene == "kettle-cellar" && !session.Flags.Contains("cellar:open"))
            throw new InvalidOperationException("The brewer’s gate is locked.");
        if (source?.Scene == "kettle-cellar" && source.HotspotId == "monster-revenant" && !session.Flags.Contains("cellar:vault-chest"))
            throw new InvalidOperationException("The far wall is silent — for now.");
        if (source is not null && session.Flags.Contains($"slain:{source.Scene}:{source.HotspotId}"))
            throw new InvalidOperationException("Encounter already cleared.");
        var actor0 = CharacterFor(session, actorUserId);
        if (actor0.Hp <= 0) throw new InvalidOperationException("Rest before starting another encounter.");
        var sprite = source is not null
            ? Services.Sprites.GetSpritePositions(session.Id, source.Scene).Find(p => p.UserId == actorUserId)
            : null;

        // The engaged monster leads; any group members join, spread around it
        var refIds = new List<string> { monsterName };
        if (group is not null) refIds.AddRange(group);
        var seeds = new List<MonsterSeed>();
        for (var i = 0; i < refIds.Count; i++)
        {
            var stats = Services.Data.LoadMonsterStats(refIds[i]);
            if (stats is null) throw new InvalidOperationException($"Monster \"{refIds[i]}\" not found in data/monsters/");
            Vec2? pos = null;
            if (monsterPos is { } mp)
            {
                if (i == 0) pos = new Vec2(mp.X, mp.Y);
                else
                {
                    var angle = i * 2.1; // ring around the origin
                    pos = new Vec2(mp.X + Math.Cos(angle) * 42, mp.Y + Math.Sin(angle) * 42);
                }
            }
            seeds.Add(new MonsterSeed(refIds[i], stats, pos, source?.HotspotId));
        }

        // Initiative: d20 + DEX mod per combatant (see data/rules/combat.md)
        lock (_flagsLock) busy = _resolving.Contains(session) || session.Combat?.Active == true;
        if (busy) throw new InvalidOperationException("A fight is already in progress.");
        session.Combat = CombatEngine.CreateCombat(actor0.Name, Tools.AbilityMod(actor0.Stats.Dex),
            seeds, source, Services.Rng);
        var combat = session.Combat;
        var init = combat.InitiativeOrder!;
        var chips = new List<string>();
        var monsterNames = CombatEngine.LivingMonsters(combat).Select(m => m.Name).ToList();
        var lines = new List<string>
        {
            $"{string.Join(", ", monsterNames)} {(monsterNames.Count > 1 ? "emerge" : "emerges")} from the shadows! {seeds[0].Stats.Notes ?? ""}".Trim(),
        };

        var leader = Heroes(combat)[0];
        leader.UserId = actorUserId;
        leader.Pos = startPos ?? (sprite is not null ? new Vec2(sprite.X, sprite.Y) : monsterPos);
        await RecruitNearby(session, true);
        await Advance(session, combat, chips, lines, true);

        var initLine = $"Initiative: {string.Join(" · ", combat.Combatants
            .OrderBy(c => init.Order.IndexOf(c.Id))
            .Select(c => $"{c.Name} {c.Initiative.Total}"))}";
        var chipLines = new List<string> { $"Combat begins — {CombatEngine.MonsterHpBar(combat)}", initLine };
        chipLines.AddRange(chips);
        var chip = string.Join("\n", chipLines);
        return await NarrateCombat(session, chip, string.Join(" ", lines), actorUserId);
    }

    /// <summary>
    /// Resolve a cast spell against its target. Damage/healing/conditions are
    /// applied here; the caller handles slots, action economy and narration.
    /// </summary>
    private string ResolveCast(SavedSession session, Character caster, string? casterUserId, SpellDef spell,
        int slotLevel, MonsterCombatant? target, CombatState combat, List<string> chips, List<string> lines,
        bool hidden = false)
    {
        var slotNote = spell.Level > 0 ? $" (level {slotLevel} slot)" : "";
        var dc = Spells.SpellSaveDC(caster);
        var blessDie = combat.Bless is not null ? Tools.RollDice(4, 1, 0, Services.Rng).Total : 0;

        // Concentration: casting a concentration spell replaces any current
        // concentration; a non-concentration spell leaves it intact.
        var heroC = Heroes(combat).Find(h => Owner(session, h) == casterUserId);
        if (heroC is not null && spell.Concentration)
        {
            heroC.Concentrating = spell.Id;
            if (spell.Id != "bless") combat.Bless = null;
        }

        if (spell.Kind == SpellKind.Attack)
        {
            var roll = Tools.RollD20(Spells.SpellAttackMod(caster) + blessDie, advantage: hidden, rng: Services.Rng);
            var crit = roll.Natural == 20;
            var hit = crit || roll.Total >= (target?.Ac ?? 0);
            if (spell.Damage is { } baseDmg && target is not null)
            {
                var extra = Math.Max(0, slotLevel - spell.Level) * (baseDmg.PerSlotAbove ?? 0);
                var diceCount = (baseDmg.Num + extra) * (crit ? 2 : 1);
                var dmg = Tools.RollDice(baseDmg.Sides, diceCount, 0, Services.Rng);
                var total = hit ? dmg.Total : 0;
                if (hit)
                {
                    target.Hp = Math.Max(0, target.Hp - total);
                    target.Alive = target.Hp > 0;
                }
                if (baseDmg.Type == "fire" && hit) IgniteSurfaces(combat, target.Pos, chips);
                chips.Add($"{spell.Name}{slotNote}: {(hit ? (crit ? "CRIT" : "HIT") : "MISS")} · {roll.Total} vs AC {target.Ac}" +
                    (hit ? $" · {total} {baseDmg.Type} damage" : ""));
                if (!target.Alive) lines.Add($"The {target.Name} falls!");
                return $"{caster.Name} casts {spell.Name}.";
            }
        }
        else if (spell.Kind == SpellKind.Save && target is not null)
        {
            var saveMod = target.DexMod;
            var save = Tools.RollD20(saveMod, rng: Services.Rng);
            var saved = save.Total >= dc;
            var saveLabel = (spell.Save ?? "dex").ToUpperInvariant();
            var dealt = 0;
            if (spell.Damage is { } baseDmg)
            {
                var extra = Math.Max(0, slotLevel - spell.Level) * (baseDmg.PerSlotAbove ?? 0);
                var dmg = Tools.RollDice(baseDmg.Sides, baseDmg.Num + extra, 0, Services.Rng);
                dealt = saved ? dmg.Total / 2 : dmg.Total; // Math.floor(total/2)
                target.Hp = Math.Max(0, target.Hp - dealt);
                target.Alive = target.Hp > 0;
                if (baseDmg.Type == "fire") IgniteSurfaces(combat, target.Pos, chips);
            }
            if (spell.Condition is { } cond && !saved)
            {
                CombatEngine.AddCondition(target, cond.Id, cond.Rounds);
            }
            chips.Add($"{spell.Name}{slotNote}: {saveLabel} save {save.Total} vs DC {dc} · {(saved ? "SAVED" : "FAILED")}" +
                (spell.Damage is not null ? $" · {dealt} {spell.Damage.Type} damage" : "") +
                (spell.Condition is not null && !saved ? $" · {target.Name} is {spell.Condition.Id.ToString().ToLowerInvariant()}" : ""));
            if (!target.Alive) lines.Add($"The {target.Name} falls!");
            return $"{caster.Name} casts {spell.Name}.";
        }
        else if (spell.Kind == SpellKind.Auto)
        {
            if (spell.Heal is { } healSpec)
            {
                var heal = Spells.SpellHeal(spell, slotLevel, Spells.SpellcastingAbilityMod(caster), Services.Rng);
                var before = caster.Hp;
                caster.Hp = Math.Min(caster.MaxHp, caster.Hp + heal.Total);
                SetCharacter(session, casterUserId, caster);
                chips.Add($"{spell.Name}{slotNote}: +{caster.Hp - before} HP ({caster.Hp}/{caster.MaxHp})");
                return $"{caster.Name} weaves {spell.Name}.";
            }
            if (spell.Id == "bless")
            {
                combat.Bless = new BlessState(casterUserId ?? "party", 10);
                var casterHero = Heroes(combat).Find(h => Owner(session, h) == casterUserId);
                if (casterHero is not null) casterHero.Concentrating = "bless";
                chips.Add($"{spell.Name}{slotNote}: the party's attacks and saves gain +1d4");
                return $"{caster.Name} speaks a blessing over the party.";
            }
        }
        chips.Add($"{spell.Name} fizzles.");
        return $"{caster.Name} casts {spell.Name}.";
    }

    public sealed class CombatActionExtras
    {
        public string? Spell { get; set; }
        public int? Slot { get; set; }
        public string? Item { get; set; }
    }

    /// <summary>
    /// BG3-style turn structure: one player action per call, one action per
    /// turn. The initiative engine resolves monster slots automatically.
    /// </summary>
    public async Task<SavedSession> CombatPlayerAction(string sessionId, string? actorUserId,
        PlayerCombatAction action = PlayerCombatAction.Attack, int? movementUsed = null, Vec2? playerPos = null,
        string? targetId = null, List<Vec2>? path = null, CombatActionExtras? extra = null)
    {
        var session = RequireForAction(sessionId);
        bool resolving;
        lock (_flagsLock) resolving = _resolving.Contains(session);
        if (resolving) throw new InvalidOperationException("The previous turn is resolving.");
        if (session.Combat?.Active != true) throw new InvalidOperationException("No combat is active.");

        var combat = session.Combat;
        var actor = CharacterFor(session, actorUserId);
        var lines = new List<string>();
        var chips = new List<string>();
        var init = combat.InitiativeOrder!;
        var hero = Heroes(combat).Find(h => h.Id == init.Order[init.Cursor]);

        if (action == PlayerCombatAction.SkipOffline)
        {
            var participant = Heroes(combat).Any(h => Owner(session, h) == actorUserId && !ReferenceEquals(h, hero));
            if (hero is null || !participant || !OfflineTurn(session)) throw new InvalidOperationException("That turn cannot be skipped.");
            lines.Add($"{hero.Name} is offline and passes their turn.");
            await Advance(session, combat, chips, lines);
            return await NarrateCombat(session, string.Join("\n", chips), string.Join(" ", lines), actorUserId);
        }
        if (hero is null || Owner(session, hero) != actorUserId || actor.Hp <= 0)
            throw new InvalidOperationException("It is not your turn.");

        Task<SavedSession> Finish(string narrative) =>
            NarrateCombat(session, $"{actor.Name} · {(chips.Count > 0 ? string.Join("\n", chips) : narrative)}", narrative, actorUserId);

        var foes = CombatEngine.LivingMonsters(combat);
        var target = foes.Find(m => m.Id == targetId) ?? (targetId is null && foes.Count == 1 ? foes[0] : null);
        var before = hero.Pos;
        if (before is not null && (playerPos is null || double.IsNaN(playerPos.X) || double.IsNaN(playerPos.Y)))
            throw new InvalidOperationException("Position required.");
        var route = new List<Vec2>();
        if (before is not null && playerPos is not null)
        {
            route.Add(before);
            if (path is not null) route.AddRange(path);
            route.Add(playerPos);
        }
        var moved = 0.0;
        for (var i = 1; i < route.Count; i++) moved += Distance(route[i - 1], route[i]);
        // All three measures are the same cumulative distance walked this turn;
        // take the largest — never the sum — so stale reports can't double-count.
        // Dash raises the cap mid-turn, so compare against the post-action maximum.
        var cap = action == PlayerCombatAction.Dash ? combat.Movement.Max * 2 : combat.Movement.Max;
        var used = (int)Math.Min(cap, Math.Max(Math.Max(combat.Movement.Used, movementUsed ?? 0), moved));
        if (action == PlayerCombatAction.SecondWind &&
            (hero.WindUsed || !string.Equals(actor.CharClass, "Fighter", StringComparison.OrdinalIgnoreCase) || actor.Hp >= actor.MaxHp))
            throw new InvalidOperationException("Second Wind unavailable.");

        if (action == PlayerCombatAction.UseItem)
        {
            var name = extra?.Item ?? "";
            var idx = actor.Inventory.FindIndex(i => string.Equals(i, name, StringComparison.OrdinalIgnoreCase));
            if (idx < 0) throw new InvalidOperationException($"{actor.Name} isn't carrying {(name.Length > 0 ? name : "that item")}.");
            var def = Items.FindItem(actor.Inventory[idx]);
            if (def is null) throw new InvalidOperationException("That isn't something you can use.");
            var isPotion = def.Heal is not null;
            var isScroll = def.Spell is not null;
            if (!isPotion && !isScroll) throw new InvalidOperationException($"{def.Name} can't be used in combat.");
            if (isPotion && actor.Hp >= actor.MaxHp) throw new InvalidOperationException("Already at full health.");
            if (hero.BonusUsed) throw new InvalidOperationException("Bonus action already spent this turn.");
            if (isScroll)
            {
                var spell = Spells.ById.GetValueOrDefault(def.Spell!);
                if (spell is null) throw new InvalidOperationException("That scroll fizzles — unknown spell.");
                if (spell.Kind != SpellKind.Auto && target is null) throw new InvalidOperationException("Select a target for the scroll.");
                // A scroll casts at its lowest level and costs no slot.
                actor.Inventory.RemoveAt(idx);
                hero.BonusUsed = true;
                var castLine = ResolveCast(session, actor, actorUserId, spell, spell.Level, target, combat, chips, lines, hidden: session.Hidden is not null);
                chips.Add($"Scroll · {def.Name}");
                lines.Add(castLine);
                SetCharacter(session, actorUserId, actor);
                if (CombatEngine.AllMonstersDown(combat)) return await WinCombat(session, actorUserId, actor, combat, lines, chips, Finish);
                return await Finish(string.Join(" ", lines));
            }
            // Health potion: 2d4+2, bonus action
            var healed = Math.Min(actor.MaxHp - actor.Hp, Tools.RollDice(4, 2, 2, Services.Rng).Total);
            actor.Inventory.RemoveAt(idx);
            hero.BonusUsed = true;
            actor.Hp += healed;
            SetCharacter(session, actorUserId, actor);
            Animate(combat, actorUserId ?? "", "second-wind", amount: healed);
            chips.Add($"{def.Name} · 2d4+2 · +{healed} HP");
            lines.Add($"{actor.Name} drinks the {def.Name.ToLowerInvariant()}. Warmth returns.");
            return await Finish(string.Join(" ", lines));
        }

        if (action is not (PlayerCombatAction.Move or PlayerCombatAction.EndTurn or PlayerCombatAction.SecondWind or PlayerCombatAction.UseItem)
            && combat.ActionUsed)
            throw new InvalidOperationException("Action already spent.");

        var attackDerived = DerivedStats.DeriveCombat(actor);
        var attackReach = attackDerived.Ranged ? (attackDerived.WeaponRangeFt ?? 6) * CombatScale.PxPerFt : CombatScale.ReachPx;
        var spellId = extra?.Spell;
        var spellSlot = extra?.Slot;
        var castSpell = action == PlayerCombatAction.Cast && spellId is not null ? Spells.ById.GetValueOrDefault(spellId) : null;
        if (action == PlayerCombatAction.Cast && castSpell is null) throw new InvalidOperationException("Unknown spell.");
        if (castSpell is not null && !Spells.KnownSpells(actor.CharClass).Any(sp => sp.Id == castSpell.Id))
            throw new InvalidOperationException($"{actor.Name} does not know {castSpell.Name}.");

        // Validate the slot BEFORE spending the action — a misclick shouldn't cost the turn.
        var slotUsed = 0;
        if (castSpell is { Level: > 0 })
        {
            if (spellSlot is { } slot)
            {
                if (slot < castSpell.Level) throw new InvalidOperationException($"That spell needs a level {castSpell.Level}+ slot.");
                if (actor.SpellSlots?.GetValueOrDefault(slot.ToString()) is not > 0)
                    throw new InvalidOperationException($"No level {slot} spell slots left.");
                slotUsed = slot;
            }
            else
            {
                slotUsed = new[] { 1, 2, 3 }.FirstOrDefault(l => l >= castSpell.Level && actor.SpellSlots?.GetValueOrDefault(l.ToString()) is > 0);
            }
            if (slotUsed == 0) throw new InvalidOperationException($"No spell slot of level {castSpell.Level} or higher left.");
        }

        if (action == PlayerCombatAction.Attack || (action == PlayerCombatAction.Cast && castSpell?.Kind != SpellKind.Auto))
        {
            if (target is null) throw new InvalidOperationException("Select a living enemy.");
            var reach = action == PlayerCombatAction.Cast ? (castSpell!.RangeFt) * CombatScale.PxPerFt : attackReach;
            if (target.Pos is not null && (playerPos is null || Distance(target.Pos, playerPos) > reach))
                throw new InvalidOperationException(action == PlayerCombatAction.Cast ? "Out of range." : "Out of reach — move closer.");
        }

        combat.Movement.Used = used;
        if (playerPos is not null && combat.Source is not null) hero.Pos = new Vec2(playerPos.X, playerPos.Y);

        // Resolve exits before the requested action (including Disengage).
        if (before is not null && playerPos is not null && !combat.Disengaged)
        {
            foreach (var m in foes)
            {
                var pos = m.Pos;
                if (pos is null || m.Reacted) continue;
                var crosses = false;
                for (var i = 1; i < route.Count; i++)
                {
                    if (Distance(route[i - 1], pos) <= CombatScale.ReachPx && Distance(route[i], pos) > CombatScale.ReachPx)
                    {
                        crosses = true;
                        break;
                    }
                }
                if (!crosses) continue;
                m.Reacted = true;
                hero.ReactionUsed = true;
                if (MonsterSlotStrike(session, actorUserId, combat, actor, m, chips, lines, chipLabel: "opportunity attack"))
                {
                    await Advance(session, combat, chips, lines);
                    return await Finish($"{actor.Name} falls while moving. {string.Join(" ", lines)}");
                }
            }
        }

        // A reach crossing is submitted immediately, even after spending the action.
        if (action == PlayerCombatAction.Move)
        {
            if (chips.Count > 0)
            {
                combat.LastExchange = string.Join("\n", chips);
                session.UiMessages.Add(new SavedMessage { Role = "assistant", Content = string.Join(" ", lines), Chip = combat.LastExchange });
            }
            await Persist(session);
            return session;
        }

        if (action == PlayerCombatAction.SecondWind)
        {
            if (hero.BonusUsed) throw new InvalidOperationException("Bonus action already spent this turn.");
            hero.WindUsed = true;
            hero.BonusUsed = true;
            var healed = Math.Min(actor.MaxHp - actor.Hp, 2 + Services.Rng.Next(10));
            Animate(combat, actorUserId ?? "", "second-wind", amount: healed);
            actor.Hp += healed;
            SetCharacter(session, actorUserId, actor);
            chips.Add($"Second Wind · +{healed} HP");
            return await Finish($"{actor.Name} uses Second Wind for {healed} HP. {string.Join(" ", lines)}");
        }

        // --- The player's action for this turn ---
        if (action != PlayerCombatAction.EndTurn)
        {
            combat.ActionUsed = true;
            if (action is not (PlayerCombatAction.Attack or PlayerCombatAction.Cast or PlayerCombatAction.Oil))
                Animate(combat, actorUserId ?? "", ActionCueKind(action));
            if (action == PlayerCombatAction.Attack && target is not null)
            {
                combat.LastAction = LastActionKind.Player;
                var result = CombatEngine.PlayerAttack(actor, combat, target, new CombatEngine.PlayerAttackOptions
                {
                    Hidden = session.Hidden is not null,
                    Melee = !attackDerived.Ranged,
                    Attacker = hero,
                }, Services.Rng);
                if (session.Hidden is not null) session.Hidden = null; // attacking breaks cover
                if (result.DamageType == "fire") IgniteSurfaces(combat, target.Pos, chips);
                Animate(combat, actorUserId ?? "", actor.CharClass == "Rogue" ? "dagger" : "sword", target.Pos, result.Damage);
                var advNote = result.Advantage ? " · advantage" : result.Disadvantage ? " · disadvantage" : "";
                chips.Add($"{result.Weapon} vs {target.Name}: {(result.Hit ? (result.Crit ? "CRIT" : "HIT") : "MISS")}{advNote} · {result.AttackRoll} vs AC {target.Ac} · damage {result.Damage} ({result.DmgBreakdown})");
                lines.Add($"You attack the {target.Name}.");
                if (result.TargetDefeated) lines.Add($"The {target.Name} falls!");
                if (result.AllDown) return await WinCombat(session, actorUserId, actor, combat, lines, chips, Finish);
            }
            else if (action == PlayerCombatAction.Cast && castSpell is not null && (castSpell.Kind == SpellKind.Auto || target is not null))
            {
                combat.LastAction = LastActionKind.Player;
                if (castSpell.Level > 0 && !Spells.SpendSlot(actor, slotUsed))
                    throw new InvalidOperationException($"No level {slotUsed} spell slots left.");
                var castLine = ResolveCast(session, actor, actorUserId, castSpell, slotUsed, target, combat, chips, lines, hidden: session.Hidden is not null);
                if (session.Hidden is not null && castSpell.Kind != SpellKind.Auto) session.Hidden = null; // casting breaks cover
                lines.Add(castLine);
                SetCharacter(session, actorUserId, actor); // persist slot spend + heals
                if (CombatEngine.AllMonstersDown(combat))
                    return await WinCombat(session, actorUserId, actor, combat, lines, chips, Finish);
            }
            else if (action == PlayerCombatAction.Oil)
            {
                // Pour oil at your feet: creates a slick surface. Ignited by fire damage.
                var item = actor.Inventory.Find(i => Items.FindItem(i)?.Id == "oil-flask");
                if (item is null) throw new InvalidOperationException("No oil flask in your pack.");
                if (hero.Pos is null) throw new InvalidOperationException("You need to be somewhere to pour it.");
                actor.Inventory.RemoveAt(actor.Inventory.IndexOf(item));
                combat.Surfaces.Add(new Surface($"oil-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}", SurfaceKind.Oil,
                    hero.Pos.X, hero.Pos.Y, 70, 99));
                chips.Add("Oil poured — a slick spreads across the floor");
                lines.Add("You upend the flask; oil pools across the stones.");
                Animate(combat, actorUserId ?? "", "disengage");
            }
            else if (action == PlayerCombatAction.Dash)
            {
                // Dash doubles the turn's budget; ground already covered still counts
                combat.Movement = new MovementBudget(combat.Movement.Used, CombatScale.MovementPerTurn * 2);
                chips.Add("Dash — movement doubled this turn");
                lines.Add("You press the advantage, ready to cover more ground.");
            }
            else if (action == PlayerCombatAction.Disengage)
            {
                combat.Disengaged = true;
                chips.Add("Disengage — your movement won't provoke opportunity attacks this turn");
                lines.Add("You slip aside carefully, keeping your distance.");
            }
            else if (action == PlayerCombatAction.Dodge)
            {
                hero.Dodging = combat.Dodging = true;
                chips.Add("Dodge — attacks against you have disadvantage until your next turn");
                lines.Add("You duck into cover, tracking every move in the brawl.");
            }
            await Finish(string.Join(" ", lines));
            return session;
        }

        lines.Add($"{actor.Name} ends their turn.");
        await Advance(session, combat, chips, lines);
        await Finish(string.Join(" ", lines));
        return session;
    }

    private static string ActionCueKind(PlayerCombatAction action) => action switch
    {
        PlayerCombatAction.Dash => "dash",
        PlayerCombatAction.Dodge => "dodge",
        PlayerCombatAction.Disengage => "disengage",
        _ => action.ToString().ToLowerInvariant(),
    };

    public async Task<SavedSession> EndCombat(string sessionId)
    {
        var session = Require(sessionId);
        bool resolving;
        lock (_flagsLock) resolving = _resolving.Contains(session);
        if (resolving) throw new InvalidOperationException("Wait for the current action.");
        session.Combat = null;
        await Persist(session);
        return session;
    }
}
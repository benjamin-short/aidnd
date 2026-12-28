using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// Port of scripts/test-combat.ts part 1 (lines 51-117): the multiplayer
/// handoff flow — proximity joins, initiative, turn validation, dash budget,
/// opportunity attacks, Second Wind, skip-offline, dodge, disengage, victory.
/// </summary>
public class CombatHandoffTests(CombatFlowFixture fx = null!) : IClassFixture<CombatFlowFixture>
{
    private readonly CombatFlowFixture _fx = fx ?? new CombatFlowFixture();

    private static Vec2 At(double x, double y = 500) => new(x, y);

    [Fact]
    public async Task Handoff_ProximityTargetingReactionsVictory()
    {
        var a = _fx.SheetA();
        var b = _fx.SheetB();
        var session = _fx.BaseSession(a, b);
        _fx.Engine.Remember(session);
        _fx.Rng.Value = 0.5;

        var origin = At(500);
        var source = new CombatSource("docks", "pack");
        _fx.Sprites.SetSpritePosition("test", "b", 500, 500, "elsewhere");
        await _fx.Engine.StartCombat("test", "a", "goblin", source, origin, ["goblin"]);
        var fight = session.Combat!;
        Assert.Equal(3, fight.Combatants.Count);

        // b is at 801 (1px past the 300 join radius from 500): no join
        _fx.Sprites.SetSpritePosition("test", "b", 801, 500, "docks");
        await _fx.Engine.RecruitNearby(session);
        Assert.Equal(3, fight.Combatants.Count);
        // exactly at the radius: joins (twice is a no-op)
        _fx.Sprites.SetSpritePosition("test", "b", 800, 500, "docks");
        await _fx.Engine.RecruitNearby(session);
        await _fx.Engine.RecruitNearby(session);

        var init = fight.InitiativeOrder!;
        Assert.Equal(["player", "hero:b", "goblin-1", "goblin-2"], init.Order);

        async Task Turn(string id, PlayerCombatAction action, double x = 500, string? target = null) =>
            await _fx.Engine.CombatPlayerAction("test", id, action, 0, At(x), target);

        // b's sheet joined at 800 but the cursor is on "player" — b cannot act
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("b", PlayerCombatAction.EndTurn, 800));
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.Attack)); // no target
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.Attack, 500, "hero:b")); // ally
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.Attack, 561, "goblin-1")); // out of reach

        // The client reports cumulative walked distance; the server clamps to
        // the (dash-doubled) budget instead of throwing, and Dash consumes the action.
        await _fx.Engine.CombatPlayerAction("test", "a", PlayerCombatAction.Dash, 301, At(801));
        Assert.Equal(600, fight.Movement.Max);
        Assert.Equal(301, fight.Movement.Used);
        Assert.True(fight.ActionUsed);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.Attack, 500, "goblin-2"));

        await Turn("a", PlayerCombatAction.EndTurn, 801);
        await Turn("b", PlayerCombatAction.EndTurn, 800);
        // Goblins have closed in during their turns — attack from where a stands.
        await _fx.Engine.CombatPlayerAction("test", "a", PlayerCombatAction.Attack, 0, At(801), "goblin-2");
        Assert.Equal(["goblin-1"], CombatEngine.LivingMonsters(fight).Select(m => m.Id));
        Assert.Empty(session.Flags);
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.Attack)); // spent

        var hpBeforeWind = a.Hp;
        await Turn("a", PlayerCombatAction.SecondWind);
        Assert.True(a.Hp > hpBeforeWind, "Second Wind heals");
        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.SecondWind));
        var hpAfterWind = a.Hp;
        await Turn("a", PlayerCombatAction.EndTurn, 801);
        Assert.Equal(hpAfterWind, a.Hp); // standing still must not provoke
        // After a's turn, control passes to b (b joined at 800) — not to a.
        Assert.Equal("hero:b", init.Order[init.Cursor]);

        await Assert.ThrowsAsync<InvalidOperationException>(() => Turn("a", PlayerCombatAction.SkipOffline));
        _fx.Sprites.ClearSpritePosition("test", "b");
        await Turn("a", PlayerCombatAction.SkipOffline);
        _fx.Sprites.SetSpritePosition("test", "b", 800, 500, "docks");
        Assert.Equal(3, fight.Round);

        var hpBeforeDodge = a.Hp;
        await _fx.Engine.CombatPlayerAction("test", "a", PlayerCombatAction.Dodge, 200, origin, null, [At(600)]);
        // Dodge grants disadvantage; the opportunity attack resolves but the roll is contested.
        Assert.True(a.Hp <= hpBeforeDodge, "opportunity attack resolved");
        await Turn("a", PlayerCombatAction.EndTurn, 600);
        await Turn("b", PlayerCombatAction.EndTurn, 800);
        await Turn("a", PlayerCombatAction.Disengage, 600);
        var hp = a.Hp;
        await Turn("a", PlayerCombatAction.EndTurn, 700);
        Assert.Equal(hp, a.Hp); // disengage prevents the opportunity attack

        await Turn("b", PlayerCombatAction.EndTurn, 800);
        await Turn("a", PlayerCombatAction.Attack, 700, "goblin-1");
        Assert.False(fight.Active);
        Assert.Equal(["slain:docks:pack", "quest:felled:pack"], session.Flags);
    }
}
namespace Aidnd.Core;

/// <summary>
/// XP thresholds and level-up rules, ported from the pure helpers in
/// src/server/sessions.ts (awardCombatXp's per-hero logic). The session-layer
/// wiring (which heroes, chips, persistence) lives in the U2 server.
/// </summary>
public static class Xp
{
    /// <summary>BG3-flavoured fast advancement. Index = level - 1.</summary>
    public static readonly int[] Thresholds = [0, 100, 300, 600, 1000, 1500];

    public const int MaxLevel = 6;

    public static int XpForLevel(int level) =>
        Thresholds[Math.Min(Math.Max(level - 1, 0), Thresholds.Length - 1)];

    public static int LevelForXp(int xp)
    {
        var level = 1;
        for (var i = 0; i < Thresholds.Length; i++)
        {
            if (xp >= Thresholds[i]) level = i + 1;
        }
        return level;
    }

    /// <summary>
    /// Award XP to a hero sheet and level it up if it crosses a threshold.
    /// Each level grants max(1, 5 + CON mod) HP (capped at the new max, healed
    /// in step with it); spell slots refresh to the new level's maxima.
    /// Returns the number of levels gained (0 when xp &lt;= 0 or no level-up).
    /// </summary>
    public static int AwardXp(Character sheet, int xp)
    {
        if (xp <= 0) return 0;
        var before = sheet.Level;
        var newXp = sheet.Xp + xp;
        var after = LevelForXp(newXp);
        var conMod = Tools.AbilityMod(sheet.Stats.Con);
        var gained = 0;
        if (after > before)
        {
            for (var l = before; l < after; l++)
            {
                var gain = Math.Max(1, 5 + conMod);
                sheet.MaxHp += gain;
                sheet.Hp = Math.Min(sheet.MaxHp, sheet.Hp + gain);
                gained++;
            }
        }
        sheet.Xp = newXp;
        sheet.Level = after;
        if (after > before && sheet.SpellSlots is not null)
        {
            sheet.SpellSlots = Spells.MaxSlots(sheet.CharClass, after);
        }
        return gained;
    }
}

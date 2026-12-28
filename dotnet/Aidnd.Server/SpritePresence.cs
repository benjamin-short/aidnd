namespace Aidnd.Server;

/// <summary>Port of src/server/spritePresence.ts — live sprite positions, in-memory.</summary>
public sealed class SpritePosition
{
    public string UserId { get; set; } = "";
    public double X { get; set; }
    public double Y { get; set; }
    /// <summary>Location (playfield) the sprite is standing in.</summary>
    public string Scene { get; set; } = "default";
    public long UpdatedAt { get; set; }
}

public sealed class SpritePresence
{
    private const int WindowMs = 5_000;

    private readonly Dictionary<string, Dictionary<string, SpritePosition>> _positions = new(StringComparer.Ordinal);
    private readonly Func<long> _now;

    /// <summary>now is injectable for tests; defaults to wall clock.</summary>
    public SpritePresence(Func<long>? now = null) => _now = now ?? (() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());

    public SpritePosition SetSpritePosition(string sessionId, string userId, double x, double y, string scene = "default")
    {
        if (!_positions.TryGetValue(sessionId, out var sessionMap))
            _positions[sessionId] = sessionMap = new Dictionary<string, SpritePosition>(StringComparer.Ordinal);
        var entry = new SpritePosition { UserId = userId, X = x, Y = y, Scene = scene, UpdatedAt = _now() };
        sessionMap[userId] = entry;
        return entry;
    }

    /// <summary>
    /// Sprites in a session. When scene is given only sprites standing in that
    /// location are returned; otherwise every live sprite is returned. Stale
    /// entries (older than 5s) are dropped.
    /// </summary>
    public List<SpritePosition> GetSpritePositions(string sessionId, string? scene = null)
    {
        if (!_positions.TryGetValue(sessionId, out var sessionMap)) return [];
        var cutoff = _now() - WindowMs;
        var outList = new List<SpritePosition>();
        foreach (var entry in sessionMap.Values)
        {
            if (entry.UpdatedAt < cutoff)
            {
                sessionMap.Remove(entry.UserId);
                continue;
            }
            if (scene is not null && entry.Scene != scene) continue;
            outList.Add(entry);
        }
        return outList;
    }

    public void ClearSpritePosition(string sessionId, string userId)
    {
        if (_positions.TryGetValue(sessionId, out var sessionMap)) sessionMap.Remove(userId);
    }

    public void ClearUserSprites(string userId)
    {
        foreach (var map in _positions.Values) map.Remove(userId);
    }
}
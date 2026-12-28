namespace Aidnd.Server;

/// <summary>Port of src/server/presence.ts: who is online right now.</summary>
public sealed class PresenceStore
{
    public sealed class PresenceEntry
    {
        public string UserId { get; set; } = "";
        public string Username { get; set; } = "";
        public long LastSeen { get; set; }
        public string? SessionId { get; set; }
    }

    private const long WindowMs = 30_000;
    private readonly Dictionary<string, PresenceEntry> _online = new(StringComparer.Ordinal);
    private readonly object _lock = new();
    private readonly Func<long>? _clock;

    public PresenceStore(Func<long>? clock = null) => _clock = clock;

    private long Now => _clock?.Invoke() ?? DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    public PresenceEntry Heartbeat(AuthStore.User user, string? sessionId = null)
    {
        lock (_lock)
        {
            var entry = new PresenceEntry
            {
                UserId = user.Id,
                Username = user.Username,
                LastSeen = Now,
                SessionId = sessionId ?? _online.GetValueOrDefault(user.Id)?.SessionId,
            };
            _online[user.Id] = entry;
            return entry;
        }
    }

    public void SetSession(string userId, string? sessionId)
    {
        lock (_lock)
        {
            if (_online.TryGetValue(userId, out var entry))
            {
                entry.SessionId = sessionId;
                entry.LastSeen = Now;
            }
        }
    }

    public List<PresenceEntry> GetOnline(long windowMs = WindowMs)
    {
        lock (_lock)
        {
            var cutoff = Now - windowMs;
            return _online.Values
                .Where(e => e.LastSeen >= cutoff)
                .OrderBy(e => e.Username, StringComparer.Ordinal)
                .ToList();
        }
    }

    public bool IsOnline(string userId, long windowMs = WindowMs)
    {
        lock (_lock)
        {
            return _online.TryGetValue(userId, out var entry) && entry.LastSeen >= Now - windowMs;
        }
    }
}
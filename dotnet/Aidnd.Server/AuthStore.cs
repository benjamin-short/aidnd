using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;
using Org.BouncyCastle.Crypto.Generators;

namespace Aidnd.Server;

/// <summary>Port of src/server/auth.ts: scrypt user files + bearer token sessions.</summary>
public sealed class AuthStore(AppConfig config)
{
    /// <summary>Salted scrypt user record — never return the hash to clients.</summary>
    public sealed class User
    {
        public string Id { get; set; } = "";
        public string Username { get; set; } = "";
        public long CreatedAt { get; set; }
        public string PasswordHash { get; set; } = "";
        public string Salt { get; set; } = "";
        /// <summary>Admins can build maps, scenes, and the NPC library.</summary>
        public bool Admin { get; set; }
    }

    /// <summary>Token hash → { userId, expires }. Persisted so restarts don't log everyone out.</summary>
    private sealed record StoredSession(string UserId, long Expires);

    private const long SessionTtlMs = 30 * 24 * 60 * 60 * 1000L;
    private readonly Dictionary<string, StoredSession> _sessions = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _sessionLock = new(1, 1);
    private Task? _sessionsLoaded;

    private static string HashToken(string token) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token))).ToLowerInvariant();

    private string UsersDir => Path.Combine(config.DataDir, "users");

    // No ".json" suffix: FindUserByUsername only reads *.json files in this dir.
    private string SessionsFile => Path.Combine(UsersDir, ".sessions");

    private Task LoadSessions()
    {
        lock (_sessions)
        {
            return _sessionsLoaded ??= LoadSessionsCore();
        }
    }

    private async Task LoadSessionsCore()
    {
        try
        {
            var raw = await File.ReadAllTextAsync(SessionsFile);
            var doc = JsonDocument.Parse(raw);
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var prop in doc.RootElement.EnumerateObject())
            {
                var v = prop.Value;
                if (v.TryGetProperty("userId", out var uid) && uid.ValueKind == JsonValueKind.String &&
                    v.TryGetProperty("expires", out var exp) && exp.TryGetInt64(out var expires) && expires > now)
                {
                    _sessions[prop.Name] = new StoredSession(uid.GetString()!, expires);
                }
            }
        }
        catch
        {
            // no file yet / unreadable: start empty
        }
    }

    private async Task SaveSessions()
    {
        try
        {
            Directory.CreateDirectory(UsersDir);
            var node = new JsonObject();
            foreach (var (hash, entry) in _sessions)
            {
                node[hash] = new JsonObject { ["userId"] = entry.UserId, ["expires"] = entry.Expires };
            }
            await File.WriteAllTextAsync(SessionsFile, node.ToJsonString());
        }
        catch (Exception ex)
        {
            Console.WriteLine($"could not persist sessions: {ex.Message}");
        }
    }

    private async Task<string> IssueToken(string userId)
    {
        await LoadSessions();
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();
        _sessions[HashToken(token)] = new StoredSession(userId, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + SessionTtlMs);
        await SaveSessions();
        return token;
    }

    private User? ReadUserFile(string id)
    {
        try
        {
            var file = Path.Combine(UsersDir, $"{id}.json");
            if (!File.Exists(file)) return null;
            var user = JsonSerializer.Deserialize<User>(File.ReadAllText(file), JsonContract.Options);
            return user is { Id.Length: > 0 } ? user : null;
        }
        catch
        {
            return null;
        }
    }

    private void WriteUserFile(User user)
    {
        Directory.CreateDirectory(UsersDir);
        // JSON.stringify(user, null, 2) parity — readable, diffable user files
        File.WriteAllText(Path.Combine(UsersDir, $"{user.Id}.json"),
            JsonSerializer.Serialize(user, new JsonSerializerOptions(JsonContract.Options) { WriteIndented = true }));
    }

    /// <summary>crypto.scryptSync(password, salt, 64) — Node's defaults (N=16384, r=8, p=1).</summary>
    public static string HashPassword(string password, string salt)
    {
        var output = Org.BouncyCastle.Crypto.Generators.SCrypt.Generate(
            Encoding.UTF8.GetBytes(password), Encoding.UTF8.GetBytes(salt), 16384, 8, 1, 64);
        return Convert.ToHexString(output).ToLowerInvariant();
    }

    public static JsonObject PublicUser(User user) => new()
    {
        ["id"] = user.Id,
        ["username"] = user.Username,
        ["createdAt"] = user.CreatedAt,
        ["admin"] = user.Admin,
    };

    /// <summary>Persist admin rights for usernames listed in ADMIN_USERS (idempotent).</summary>
    private User EnsureAdminFromEnv(User user)
    {
        if (config.AdminUsers.Count == 0) return user;
        if (config.AdminUsers.Contains(user.Username.ToLowerInvariant()) && !user.Admin)
        {
            user.Admin = true;
            WriteUserFile(user);
        }
        return user;
    }

    public User? GetUserById(string id)
    {
        var user = ReadUserFile(id);
        return user is null ? null : EnsureAdminFromEnv(user);
    }

    public User? FindUserByUsername(string username)
    {
        Directory.CreateDirectory(UsersDir);
        foreach (var entry in Directory.EnumerateFiles(UsersDir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
        {
            if (!entry.EndsWith(".json")) continue;
            var user = ReadUserFile(Path.GetFileNameWithoutExtension(entry));
            if (user is not null && string.Equals(user.Username, username, StringComparison.OrdinalIgnoreCase))
                return user;
        }
        return null;
    }

    public async Task<(User User, string Token)> RegisterUser(string username, string password)
    {
        var trimmedName = username.Trim();
        if (trimmedName.Length < 2) throw new InvalidOperationException("Username must be at least 2 characters.");
        if (password.Length < 4) throw new InvalidOperationException("Password must be at least 4 characters.");

        var existing = FindUserByUsername(trimmedName);
        if (existing is not null) throw new InvalidOperationException("Username already taken.");

        var salt = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        var user = new User
        {
            Id = Guid.NewGuid().ToString(),
            Username = trimmedName,
            CreatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            PasswordHash = HashPassword(password, salt),
            Salt = salt,
            Admin = config.AdminUsers.Contains(trimmedName.ToLowerInvariant()),
        };
        WriteUserFile(user);
        var token = await IssueToken(user.Id);
        return (user, token);
    }

    public async Task<(User User, string Token)> LoginUser(string username, string password)
    {
        var user = FindUserByUsername(username.Trim());
        if (user is null) throw new InvalidOperationException("Invalid username or password.");
        var candidate = HashPassword(password, user.Salt);
        if (!FixedTimeEqualsHex(candidate, user.PasswordHash))
            throw new InvalidOperationException("Invalid username or password.");
        var token = await IssueToken(user.Id);
        return (user, token);
    }

    /// <summary>crypto.timingSafeEqual over the hex-decoded digests.</summary>
    private static bool FixedTimeEqualsHex(string a, string b)
    {
        byte[]? ba = null, bb = null;
        try
        {
            ba = Convert.FromHexString(a);
            bb = Convert.FromHexString(b);
        }
        catch
        {
            return false;
        }
        return ba.Length == bb.Length && CryptographicOperations.FixedTimeEquals(ba, bb);
    }

    public async Task<User?> AuthenticateToken(string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        await LoadSessions();
        var hash = HashToken(token);
        if (!_sessions.TryGetValue(hash, out var entry)) return null;
        if (entry.Expires <= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
        {
            _sessions.Remove(hash);
            return null;
        }
        var user = ReadUserFile(entry.UserId);
        return user is null ? null : EnsureAdminFromEnv(user);
    }

    public async Task LogoutToken(string token)
    {
        await LoadSessions();
        _sessions.Remove(HashToken(token));
        await SaveSessions();
    }
}
using System.Security.Cryptography;
using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// Port of persistence.ts + characterStore.ts: save files, the current.txt
/// pointer, per-user rosters, and the user files (username lookup only —
/// auth hashing lands with the HTTP layer).
/// </summary>
public sealed class SaveStore(AppConfig config)
{
    private readonly AppConfig _config = config;

    private string SavesDir => Path.Combine(_config.DataDir, "saves");
    private string UsersDir => Path.Combine(_config.DataDir, "users");

    private string EnsureSavesDir()
    {
        Directory.CreateDirectory(SavesDir);
        return SavesDir;
    }

    // -- persistence.ts --------------------------------------------------------

    /// <summary>saveSession: write the save (updatedAt refreshed) + move the current pointer.</summary>
    public string SaveSession(SavedSession session)
    {
        var dir = EnsureSavesDir();
        session.UpdatedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var file = Path.Combine(dir, $"{session.Id}.json");
        File.WriteAllText(file, SavedSessionJson.ToJson(session));
        File.WriteAllText(Path.Combine(dir, "current.txt"), session.Id);
        return file;
    }

    /// <summary>loadSession: normalize + roster repair; null when unreadable.</summary>
    public SavedSession? LoadSession(string id)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(SavesDir, $"{id}.json")));
            return SavedSession.FromElement(doc.RootElement, PlayerDefault);
        }
        catch
        {
            return null;
        }
    }

    public sealed record SessionListing(string Id, string Name, long CreatedAt, long UpdatedAt, string? OwnerId, string Difficulty);

    public List<SessionListing> ListSessions(string? ownerId = null)
    {
        var dir = EnsureSavesDir();
        var outList = new List<SessionListing>();
        foreach (var entry in Directory.EnumerateFiles(dir, "*.json").OrderBy(Path.GetFileName, StringComparer.Ordinal))
        {
            var session = LoadSession(Path.GetFileNameWithoutExtension(entry));
            if (session is null) continue;
            if (ownerId is not null && session.OwnerId is not null && session.OwnerId != ownerId) continue;
            outList.Add(new SessionListing(session.Id, session.Name, session.CreatedAt, session.UpdatedAt, session.OwnerId, session.Difficulty));
        }
        return [.. outList.OrderByDescending(s => s.UpdatedAt)];
    }

    public SavedSession? LoadCurrentSession()
    {
        try
        {
            var id = File.ReadAllText(Path.Combine(EnsureSavesDir(), "current.txt")).Trim();
            return id.Length == 0 ? null : LoadSession(id);
        }
        catch
        {
            return null;
        }
    }

    public bool DeleteSession(string id)
    {
        var file = Path.Combine(SavesDir, $"{id}.json");
        if (!File.Exists(file)) return false; // TS: fs.unlink throws ENOENT
        try
        {
            File.Delete(file);
            try
            {
                var currentPath = Path.Combine(SavesDir, "current.txt");
                if (File.ReadAllText(currentPath).Trim() == id) File.WriteAllText(currentPath, "");
            }
            catch
            {
                // ignore
            }
            return true;
        }
        catch
        {
            return false;
        }
    }

    // -- characterStore.ts -----------------------------------------------------

    private string RosterDir(string userId) => Path.Combine(UsersDir, userId, "characters");

    private static string Slug(string name)
    {
        var slug = System.Text.RegularExpressions.Regex.Replace(name.ToLowerInvariant(), "[^a-z0-9]+", "-")
            .Trim('-');
        return slug.Length == 0 ? "character" : slug;
    }

    /// <summary>saveCharacterToRoster: stamp id/owner/creator/createdAt, write slug-id file.</summary>
    public Character SaveCharacterToRoster(string userId, Character character, string? creatorName = null)
    {
        var dir = RosterDir(userId);
        Directory.CreateDirectory(dir);
        character.Id ??= Guid.NewGuid().ToString();
        character.OwnerId = userId;
        character.CreatorName ??= creatorName;
        character.CreatedAt ??= DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var file = Path.Combine(dir, $"{Slug(character.Name)}-{character.Id[..8]}.json");
        File.WriteAllText(file, JsonContract.WriteJson(character));
        return character;
    }

    /// <summary>listRoster: built sheets sorted by createdAt ascending.</summary>
    public List<Character> ListRoster(string userId)
    {
        var outList = new List<Character>();
        try
        {
            foreach (var entry in Directory.EnumerateFiles(RosterDir(userId), "*.json").OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                try
                {
                    outList.Add(CharacterJsonConverter.FromJson(File.ReadAllText(entry)));
                }
                catch
                {
                    // skip malformed
                }
            }
        }
        catch
        {
            // missing dir: empty
        }
        return [.. outList.OrderBy(c => c.CreatedAt ?? 0)];
    }

    public Character? LoadRosterCharacter(string userId, string characterId) =>
        ListRoster(userId).Find(c => c.Id == characterId);

    public Character UpdateRosterCharacter(Character character)
    {
        if (character.OwnerId is null) return character;
        // TS writes fresh in both branches (found or not) — same here.
        return SaveCharacterToRoster(character.OwnerId, character);
    }

    /// <summary>
    /// playerDefault: signed-in players never inherit the shared hero.json from
    /// a different player — latest roster character, else a fresh default hero
    /// named after the account.
    /// </summary>
    public Character PlayerDefault(string userId)
    {
        var latest = ListRoster(userId).LastOrDefault();
        if (latest is not null) return latest;
        var name = GetUsername(userId) ?? "Adventurer";
        var hero = CharacterFactory.DefaultHero();
        hero.Name = name;
        hero.OwnerId = userId;
        hero.Id = Guid.NewGuid().ToString();
        return hero;
    }

    // -- auth.ts (username lookup only) ----------------------------------------

    public string? GetUsername(string userId)
    {
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(UsersDir, $"{userId}.json")));
            return doc.RootElement.TryGetProperty("username", out var u) && u.ValueKind == JsonValueKind.String
                ? u.GetString() : null;
        }
        catch
        {
            return null;
        }
    }
}
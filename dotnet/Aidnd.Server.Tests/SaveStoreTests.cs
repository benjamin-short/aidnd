using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>SaveStore/roster tests over a temp fixture root — never touches the real data/.</summary>
public class SaveStoreTests : IDisposable
{
    private readonly string _root;
    private readonly SaveStore _store;

    public SaveStoreTests()
    {
        _root = Path.Combine(Path.GetTempPath(), $"aidnd-savestore-{Guid.NewGuid():N}");
        Directory.CreateDirectory(Path.Combine(_root, "data", "saves"));
        _store = new SaveStore(new AppConfig(_root));
    }

    public void Dispose()
    {
        try { Directory.Delete(_root, recursive: true); } catch { /* best effort */ }
    }

    [Fact]
    public void SaveAndLoadSession_RoundTripsAndMovesThePointer()
    {
        var session = new SavedSession
        {
            Id = "test-1",
            Name = "Test Quest",
            OwnerId = "u1",
            Status = "playing",
            Players = ["u1"],
            Scene = "twisted-tea-kettle",
            Character = CharacterFactory.DefaultHero(),
            UiMessages = [new SavedMessage { Role = "assistant", Content = "You enter the tavern." }],
        };
        session.Characters["u1"] = session.Character;
        session.CreatedAt = 1;

        _store.SaveSession(session);
        Assert.True(File.Exists(Path.Combine(_root, "data", "saves", "test-1.json")));
        Assert.Equal("test-1", File.ReadAllText(Path.Combine(_root, "data", "saves", "current.txt")));
        Assert.True(session.UpdatedAt > 1); // saveSession refreshes updatedAt

        var loaded = _store.LoadSession("test-1");
        Assert.NotNull(loaded);
        Assert.Equal("Test Quest", loaded!.Name);
        Assert.Equal(session.UiMessages[0].Content, loaded.UiMessages[0].Content);
        Assert.Equal("twisted-tea-kettle", loaded.Scene); // scene is a location id
        var current = _store.LoadCurrentSession();
        Assert.Equal("test-1", current?.Id);
    }

    [Fact]
    public void ListSessions_SortsByUpdatedAtDescending()
    {
        // saveSession refreshes updatedAt to now (TS parity), so write fixtures
        // directly to control the timestamps.
        foreach (var (id, updated) in new[] { ("a", 100L), ("b", 300L), ("c", 200L) })
        {
            var session = new SavedSession { Id = id, Name = id, CreatedAt = 0, UpdatedAt = updated };
            session.Character = CharacterFactory.DefaultHero();
            File.WriteAllText(Path.Combine(_root, "data", "saves", $"{id}.json"), SavedSessionJson.ToJson(session));
        }
        var listed = _store.ListSessions();
        Assert.Equal(["b", "c", "a"], listed.Select(s => s.Id).ToList());
    }

    [Fact]
    public void DeleteSession_ClearsThePointerWhenItMatches()
    {
        _store.SaveSession(new SavedSession { Id = "doomed", Name = "x" });
        Assert.True(_store.DeleteSession("doomed"));
        Assert.Equal("", File.ReadAllText(Path.Combine(_root, "data", "saves", "current.txt")));
        Assert.False(_store.DeleteSession("doomed")); // already gone
    }

    [Fact]
    public void Roster_SaveListDefault_SlugFilenames()
    {
        var sheet = CharacterFactory.CreateCharacter("  Rob  the Bold!  ", "Human", "Fighter");
        var saved = _store.SaveCharacterToRoster("u9", sheet, "rob");
        Assert.Equal("u9", saved.OwnerId);
        Assert.NotNull(saved.Id);
        Assert.NotNull(saved.CreatedAt);
        var file = Path.Combine(_root, "data", "users", "u9", "characters", $"{saved.Name.ToLowerInvariant().Replace("rob  the bold!", "rob-the-bold")}-{saved.Id[..8]}.json");
        Assert.True(File.Exists(file));

        var roster = _store.ListRoster("u9");
        Assert.Single(roster);
        Assert.Equal("Rob  the Bold!", roster[0].Name);

        var fresh = _store.ListRoster("nobody");
        Assert.Empty(fresh);
    }

    [Fact]
    public void PlayerDefault_UsesUsernameFromUserFile_WhenNoRoster()
    {
        Directory.CreateDirectory(Path.Combine(_root, "data", "users"));
        File.WriteAllText(Path.Combine(_root, "data", "users", "u7.json"),
            """{ "id": "u7", "username": "Jimmy 2 Shoes", "createdAt": 1, "passwordHash": "x", "salt": "y" }""");
        var hero = _store.PlayerDefault("u7");
        Assert.Equal("Jimmy 2 Shoes", hero.Name);
        Assert.Equal("u7", hero.OwnerId);
        Assert.NotNull(hero.Id);

        var anonymous = _store.PlayerDefault("ghost");
        Assert.Equal("Adventurer", anonymous.Name);
    }

    [Fact]
    public void PlayerDefault_PrefersLatestRosterCharacter()
    {
        var old = CharacterFactory.DefaultHero();
        old.Name = "Old Guard"; old.CreatedAt = 100;
        _store.SaveCharacterToRoster("u8", old);
        var newer = CharacterFactory.DefaultHero();
        newer.Name = "New Guard"; newer.CreatedAt = 200;
        _store.SaveCharacterToRoster("u8", newer);
        var latest = _store.PlayerDefault("u8");
        Assert.Equal("New Guard", latest.Name);
    }
}
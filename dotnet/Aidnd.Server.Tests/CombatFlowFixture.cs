using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// Shared fixture: a temp data dir seeded with the real monsters/npcs/scenes
/// (the test-combat.ts setup), an engine with a pin-switchable RNG, and the
/// two test characters "a" and "b".
/// </summary>
public sealed class CombatFlowFixture : IDisposable
{
    public string Root { get; }
    public AppConfig Config { get; }
    public DataStore Data { get; }
    public SaveStore Saves { get; }
    public SceneStore Scenes { get; }
    public SpritePresence Sprites { get; }
    public MutableRandom Rng { get; }
    public SessionEngine Engine { get; }

    public CombatFlowFixture()
    {
        Root = Path.Combine(Path.GetTempPath(), $"aidnd-combat-{Guid.NewGuid():N}");
        Directory.CreateDirectory(Path.Combine(Root, "data"));
        var repoData = RepoDataDir();
        foreach (var sub in new[] { "monsters", "npcs", "scenes" })
        {
            CopyDir(Path.Combine(repoData, sub), Path.Combine(Root, "data", sub));
        }
        Config = new AppConfig(Root, "");
        Data = new DataStore(Config);
        Saves = new SaveStore(Config);
        Scenes = new SceneStore(Config);
        Sprites = new SpritePresence();
        Rng = new MutableRandom(0.5);
        var dm = new DmClient(Config);
        Engine = new SessionEngine(new SessionServices(Config, Data, Saves, Scenes, dm, Sprites, Rng));
    }

    public static string RepoDataDir()
    {
        var dir = AppContext.BaseDirectory;
        while (dir is not null && !Directory.Exists(Path.Combine(dir, "data")))
            dir = Directory.GetParent(dir)?.FullName;
        return Path.Combine(dir!, "data");
    }

    private static void CopyDir(string source, string target)
    {
        if (!Directory.Exists(source)) return;
        Directory.CreateDirectory(target);
        foreach (var file in Directory.EnumerateFiles(source))
        {
            File.Copy(file, Path.Combine(target, Path.GetFileName(file)));
        }
    }

    /// <summary>Character "a": the legacy test-combat sheet (atk +20, 1d20 damage, dex 18).</summary>
    public Character SheetA()
    {
        var a = CharacterFactory.Build(new CharacterInput
        {
            Name = "A", CharClass = "Fighter", Hp = 50, MaxHp = 60,
            AttackBonus = 20, DamageDice = (1, 20),
        });
        a.Stats.Dex = 18;
        return a;
    }

    /// <summary>Character "b": plain default sheet (dex 16).</summary>
    public Character SheetB()
    {
        var b = CharacterFactory.Build(new CharacterInput { Name = "B", Hp = 50 });
        b.Stats.Dex = 16;
        return b;
    }

    /// <summary>The base in-memory session (the TS `session` literal).</summary>
    public SavedSession BaseSession(Character a, Character b, string id = "test") => new()
    {
        Id = id,
        OwnerId = "a",
        Name = "Combat",
        Difficulty = "neutral",
        Adventure = "murder",
        Status = "playing",
        Players = ["a", "b"],
        Invited = [],
        Scene = "docks",
        Characters = { ["a"] = a, ["b"] = b },
        Character = a,
        DiceHistory = [],
        UiMessages = [],
        LlmMessages = [],
        Flags = [],
    };

    public void Dispose()
    {
        try { Directory.Delete(Root, recursive: true); } catch { /* best effort */ }
    }
}
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>The store bundle the session engine runs on (DI-friendly record).</summary>
public sealed class SessionServices(AppConfig config, DataStore data, SaveStore saves, SceneStore scenes,
    DmClient dm, SpritePresence sprites, Random? rng = null)
{
    public AppConfig Config { get; } = config;
    public DataStore Data { get; } = data;
    public SaveStore Saves { get; } = saves;
    public SceneStore Scenes { get; } = scenes;
    public DmClient Dm { get; } = dm;
    public SpritePresence Sprites { get; } = sprites;
    /// <summary>Injectable RNG (tests pin values like the TS suite pins Math.random).</summary>
    public Random Rng { get; } = rng ?? Random.Shared;
}
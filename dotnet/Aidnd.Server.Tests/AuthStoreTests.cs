using Aidnd.Server;

namespace Aidnd.Server.Tests;

/// <summary>Port-level checks of the auth flow: register, login, duplicate, bad password.</summary>
public class AuthStoreTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), $"aidnd-auth-{Guid.NewGuid():N}");

    public void Dispose()
    {
        try { Directory.Delete(_root, recursive: true); } catch { /* best effort */ }
    }

    private AppConfig Config() => new(_root);

    [Fact]
    public async Task RegisterLoginAuthenticate_Flow()
    {
        var auth = new AuthStore(Config());
        var (user, token) = await auth.RegisterUser("  Ada  ", "hunter2");
        Assert.Equal("Ada", user.Username);
        Assert.Equal(128, user.PasswordHash.Length); // 64 bytes hex

        // Whitespace-trimmed duplicate is rejected (findUserByUsername is case-insensitive)
        await Assert.ThrowsAsync<InvalidOperationException>(() => auth.RegisterUser("ada", "other"));
        await Assert.ThrowsAsync<InvalidOperationException>(() => auth.RegisterUser("x", "pw")); // too short
        await Assert.ThrowsAsync<InvalidOperationException>(() => auth.RegisterUser("yy", "1")); // too short

        var (loggedIn, token2) = await auth.LoginUser("  ada ", "hunter2");
        Assert.Equal(user.Id, loggedIn.Id);
        Assert.NotEqual(token, token2);

        await Assert.ThrowsAsync<InvalidOperationException>(() => auth.LoginUser("ada", "wrong"));
        await Assert.ThrowsAsync<InvalidOperationException>(() => auth.LoginUser("nobody", "hunter2"));

        var authenticated = await auth.AuthenticateToken(token);
        Assert.Equal(user.Id, authenticated!.Id);
        Assert.Null(await auth.AuthenticateToken("deadbeef"));
        Assert.Null(await auth.AuthenticateToken(null));

        // The token survives a fresh store over the same data dir (users/.sessions persists)
        var restarted = new AuthStore(Config());
        var afterRestart = await restarted.AuthenticateToken(token);
        Assert.Equal(user.Id, afterRestart!.Id);

        await restarted.LogoutToken(token);
        Assert.Null((await new AuthStore(Config()).AuthenticateToken(token)));

        // The user file on disk matches the Node schema (camelCase, hex hash)
        var file = Path.Combine(_root, "data", "users", $"{user.Id}.json");
        var json = await File.ReadAllTextAsync(file);
        Assert.Contains("\"username\": \"Ada\"", json);
        Assert.Contains("\"salt\":", json);
        Assert.Contains("\"passwordHash\":", json);
        // The sessions file has no .json suffix (FindUserByUsername skips it)
        Assert.True(File.Exists(Path.Combine(_root, "data", "users", ".sessions")));
    }

    [Fact]
    public async Task FindUserByUsername_CaseInsensitiveAndMissing()
    {
        var auth = new AuthStore(Config());
        await auth.RegisterUser("Bea", "pw12");
        Assert.Equal("Bea", auth.FindUserByUsername("bEA")!.Username);
        Assert.Null(auth.FindUserByUsername("carol"));
    }
}
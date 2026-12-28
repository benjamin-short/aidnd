using System.Net;
using System.Text;
using System.Text.Json;
using Aidnd.Core;

namespace Aidnd.Server.Tests;

/// <summary>
/// Stubs the OpenAI chat-completions endpoint the way test-combat.ts stubs
/// getClient(): records each request's message contents and holds the first
/// completion open until the test releases it.
/// </summary>
file sealed class StubDmHandler : HttpMessageHandler
{
    public readonly List<string[]> Histories = [];
    public readonly object Gate = new();
    public TaskCompletionSource Released { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var body = await request.Content!.ReadAsStringAsync(ct);
        using var doc = JsonDocument.Parse(body);
        var contents = doc.RootElement.GetProperty("messages").EnumerateArray()
            .Select(m => m.GetProperty("content").GetString() ?? "").ToArray();
        int n;
        lock (Gate)
        {
            Histories.Add(contents);
            n = Histories.Count;
        }
        await Released.Task;
        var json = $$"""{"choices":[{"message":{"content":"Party reply {{n}}"},"finish_reason":"stop"}]}""";
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
    }
}

/// <summary>
/// Port of scripts/test-combat.ts part 5 (lines 172-216): the narrator queue
/// (combat narration publishes immediately, prose lands behind it), revision
/// polling state, message history chaining, and sprite presence staleness.
/// </summary>
public class NarratorStubTests
{
    [Fact]
    public async Task NarratorQueue_RevisionPolling_Presence()
    {
        using var fx = new CombatFlowFixture();
        var handler = new StubDmHandler();
        var config = new AppConfig(fx.Root, "test"); // narrator active
        var presence = new SpritePresence();
        var engine = new SessionEngine(new SessionServices(config, fx.Data, fx.Saves, fx.Scenes,
            new DmClient(config, handler), presence, fx.Rng));

        var a = fx.SheetA();
        var b = fx.SheetB();
        var session = fx.BaseSession(a, b);
        engine.Remember(session);
        fx.Rng.Value = 0.5;

        var opening = session.UiMessages.Count;
        await engine.StartCombat("test", "a"); // default goblin, no source
        await engine.CombatPlayerAction("test", "a", PlayerCombatAction.SecondWind, 0, new Vec2(500, 500));

        // The opening narration is held open; the second-wind narration queues behind it.
        // (Task.Run scheduling — poll rather than assume the microtask already ran.)
        var deadline1 = DateTime.UtcNow.AddSeconds(5);
        while (handler.Histories.Count < 1 && DateTime.UtcNow < deadline1) await Task.Delay(25);
        Assert.Equal(1, handler.Histories.Count);

        var snapshot = engine.PublicSession(session);
        Assert.False(snapshot["combat"]!["resolving"]!.GetValue<bool>());
        var effects = snapshot["combat"]!["effects"]!.AsArray();
        Assert.Equal("second-wind", effects[^1]!["kind"]!.GetValue<string>());

        var state = engine.NarratorState(session);
        var revision = (string)state.GetType().GetProperty("revision")!.GetValue(state)!;
        // Seen-at-this-revision polls get no message payload.
        var seen = engine.NarratorState(session, revision);
        Assert.Null(seen.GetType().GetProperty("messages")!.GetValue(seen));

        handler.Released.SetResult();
        // Let the queued narrator jobs drain before the player message.
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (handler.Histories.Count < 2 && DateTime.UtcNow < deadline) await Task.Delay(50);
        Assert.Equal(2, handler.Histories.Count);

        await engine.SendPlayerMessage("test", "b", "How is the party doing?");
        Assert.Contains("Party reply 1", handler.Histories[1]); // history chains
        Assert.Contains("Party reply 2", handler.Histories[2]);
        var finalState = engine.NarratorState(session, revision);
        var messages = finalState.GetType().GetProperty("messages")!.GetValue(finalState) as List<SavedMessage>;
        Assert.NotNull(messages);
        Assert.Equal("Party reply 1", messages![opening].Content); // combat prose revised the chip line
        Assert.Equal("Party reply 3", session.UiMessages[^1].Content);

        // Sprite presence: cross-session clears and the 5s staleness window.
        presence.SetSpritePosition("test", "a", 500, 500, "docks");
        presence.SetSpritePosition("test", "b", 500, 500, "docks");
        presence.ClearUserSprites("b");
        Assert.Equal(["a"], presence.GetSpritePositions("test").Select(s => s.UserId));
        var stale = presence.SetSpritePosition("test", "b", 500, 500, "docks");
        stale.UpdatedAt -= 5100;
        Assert.Equal(["a"], presence.GetSpritePositions("test").Select(s => s.UserId));
    }
}
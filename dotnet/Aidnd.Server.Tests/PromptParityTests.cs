using System.Text.Json;
using Aidnd.Core;
using Aidnd.Server;

namespace Aidnd.Server.Tests;

/// <summary>
/// Byte-parity guard for the prompt tables: the gated AIDND_DUMP_PROMPTS dump
/// is diffed against the TS originals (dump-prompts-ts.mts) in CI-less local
/// runs — prompt text is contractual. Also unit-tests the pure dm.ts helpers.
/// </summary>
public class PromptParityTests
{
    [Fact]
    public void DumpPrompts_WhenEnvSet()
    {
        var dump = Environment.GetEnvironmentVariable("AIDND_DUMP_PROMPTS");
        if (dump is null) return;
        var payload = new
        {
            dialogFormatRules = Prompts.DialogFormatRules,
            difficulties = Prompts.Difficulties.Select(d => new
            {
                id = d.Id, dmName = d.DmName, label = d.Label, tagline = d.Tagline, level = d.Level,
                systemPrompt = d.SystemPrompt,
            }),
            adventures = Prompts.Adventures.Select(a => new
            {
                id = a.Id, title = a.Title, tagline = a.Tagline, world = a.World, scene = a.Scene, lore = a.Lore,
                theme = new { className = a.Theme.ClassName, icon = a.Theme.Icon, atmosphere = a.Theme.Atmosphere },
                difficulties = a.Difficulties.Select(d => new
                {
                    id = d.Id, dmName = d.DmName, label = d.Label, tagline = d.Tagline, level = d.Level, snark = d.Snark,
                    systemPrompt = d.SystemPrompt,
                    systemPromptFor = Prompts.SystemPromptFor(d.Id, a.Id),
                }),
            }),
        };
        File.WriteAllText(dump, JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = true }));
    }

    [Fact]
    public void TrimToSentence_CutsDanglingFragments()
    {
        Assert.Equal("The rain stops.", DmClient.TrimToSentence("The rain stops. The tavern goes qui"));
        // match covers <40% of the text: the whole (trimmed) text survives
        Assert.Equal("Hi. the rest is a long dangling fragment indeed yes",
            DmClient.TrimToSentence("Hi. the rest is a long dangling fragment indeed yes"));
        Assert.Equal("No punctuation at all here", DmClient.TrimToSentence("No punctuation at all here"));
    }

    [Fact]
    public void WithLengthReminder_AppendsToTheLastUserMessage()
    {
        var messages = new List<LlmMessage>
        {
            new() { Role = "system", Content = "S" },
            new() { Role = "user", Content = "U1" },
            new() { Role = "assistant", Content = "A1" },
            new() { Role = "user", Content = "U2" },
        };
        var result = DmClient.WithLengthReminder(messages);
        Assert.Equal("U1", result[1].Content);
        Assert.EndsWith("let the player act.]", result[^1].Content);
        Assert.Equal("U2", result[^1].Content[..2]);
    }

    [Fact]
    public void PromptWindow_PassesShortHistoriesUntouched()
    {
        var messages = new List<LlmMessage>
        {
            new() { Role = "system", Content = new string('x', 500) },
            new() { Role = "user", Content = "hello" },
        };
        Assert.Same(messages, DmClient.PromptWindow(messages));
    }

    [Fact]
    public void PromptWindow_ClipsLongHistories_KeepingBothEnds()
    {
        var messages = new List<LlmMessage>
        {
            new() { Role = "system", Content = new string('s', 40_000) },
        };
        for (var i = 0; i < 40; i++)
        {
            messages.Add(new LlmMessage { Role = "user", Content = $"user line {i} " + new string('u', 500) });
            messages.Add(new LlmMessage { Role = "assistant", Content = $"reply {i} " + new string('a', 500) });
        }
        messages.Add(new LlmMessage { Role = "user", Content = "the latest line" });

        var window = DmClient.PromptWindow(messages);
        Assert.Equal("system", window[0].Role);
        Assert.Equal("the latest line", window[^1].Content); // the player's input survives
        Assert.Contains("[…]", window[0].Content); // the system prompt got clipped
        Assert.True(window.Count < messages.Count);
        // total fits the 30k budget
        Assert.True(window.Sum(m => System.Text.Encoding.UTF8.GetByteCount(m.Content) + 32) <= 30_000 - 1024 - 200);
    }

    [Fact]
    public void SystemPromptFor_AppendsDialogRules()
    {
        var prompt = Prompts.SystemPromptFor("neutral", "murder");
        Assert.StartsWith("You are Winx the Master Storyteller", prompt);
        Assert.EndsWith(Prompts.DialogFormatRules, prompt);
        Assert.Contains("HARD LIMIT: each reply is at most 90 words", prompt);
        // unknown adventure falls back to murder; unknown difficulty to neutral
        Assert.Equal(prompt, Prompts.SystemPromptFor("bogus", "nonexistent"));
    }
}
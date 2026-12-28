using System.Text.Json;

namespace Aidnd.Core.Tests;

/// <summary>
/// Parity tests for sceneLayout.ts — mirroring the layout section of
/// test-projections.ts (whitelist projection, smuggle-then-drop, clue-text
/// guard) with synthetic data. JSON parsing ports with U2 persistence.
/// </summary>
public class SceneLayoutTests
{
    private const string Secret = "the killer is the courier";

    private static SceneLayout Tavern() => new()
    {
        Id = "twisted-tea-kettle",
        Name = "The Twisted Tea Kettle",
        Size = new SceneSize { Width = 960, Height = 640 },
        Viewport = new SceneSize { Width = 800, Height = 520 },
        Spawn = new SceneSize { Width = 400, Height = 260 },
        Dm = new SceneSize { Width = 0, Height = 0 },
        Light = 0.8,
        Floor = new SceneFloor { Color = "#5b4636", Pattern = "planks" },
        Walls = [new SceneWall { X = 0, Y = 0, W = 960, H = 20, Color = "#2b2320" }],
        Props =
        [
            new SceneProp { Id = "bar", Kind = ScenePropKind.Bar, X = 480, Y = 120, W = 300, H = 60 },
            new SceneProp { Id = "rug", Kind = ScenePropKind.Rug, X = 400, Y = 300, W = 200, H = 150 },
            new SceneProp { Id = "table-1", Kind = ScenePropKind.Table, X = 300, Y = 350, W = 90, H = 90, Solid = false },
        ],
        Hotspots =
        [
            new SceneHotspot
            {
                Id = "innkeeper", Kind = SceneHotspotKind.Npc, RefId = "innkeeper",
                X = 480, Y = 160, Radius = 44, Facing = 0,
                Label = "The innkeep", Prompt = "Speak with Rhea",
            },
            new SceneHotspot { Id = "clue-frost", Kind = SceneHotspotKind.Clue, RefId = "frost", X = 700, Y = 200, Label = "A cold draft" },
            new SceneHotspot
            {
                Id = "pack", Kind = SceneHotspotKind.Monster, RefId = "goblin",
                Group = ["goblin-scout"], X = 200, Y = 500, Label = "A shadow moves",
            },
        ],
        Exits = [new SceneExit { Id = "exit-market", To = "market", X = 940, Y = 300, W = 24, H = 80, Label = "Market Square" }],
    };

    [Fact]
    public void PublicSceneLayout_KeepsIdentityAndGeometry()
    {
        var pub = SceneLayoutProjections.PublicSceneLayout(Tavern());
        Assert.Equal("twisted-tea-kettle", pub.Id);
        Assert.Equal("The Twisted Tea Kettle", pub.Name);
        Assert.Equal(960, pub.Size.Width);
        Assert.Equal(0.8, pub.Light);
        Assert.Equal("#5b4636", pub.Floor.Color);
        Assert.Equal("planks", pub.Floor.Pattern);
        // single hotspot field round-trips
        var innkeeper = pub.Hotspots[0];
        Assert.Equal("innkeeper", innkeeper.RefId);
        Assert.Equal(0, innkeeper.Facing);
        Assert.Equal(44, innkeeper.Radius);
    }

    [Fact]
    public void PublicSceneLayout_SerializedFormHasNoDmFields()
    {
        // The C# twin of the TS smuggle test: the projection builds brand-new
        // whitelist objects, so extra fields cannot survive; prove it at runtime.
        var pub = SceneLayoutProjections.PublicSceneLayout(Tavern());
        var json = JsonSerializer.Serialize(pub);
        Assert.DoesNotContain(Secret, json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("dmNote", json, StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("\"notes\"", json, StringComparison.OrdinalIgnoreCase);
        // rule content the client does need passes through untouched
        Assert.Contains("Speak with Rhea", json);
    }

    [Fact]
    public void PublicSceneLayout_DropsEmptyGroups()
    {
        var layout = Tavern();
        layout.Hotspots[1].Group = []; // clue hotspot with an empty group
        var pub = SceneLayoutProjections.PublicSceneLayout(layout);
        Assert.Null(pub.Hotspots[1].Group); // TS: h.group?.length ? group : {}
        Assert.Equal(["goblin-scout"], pub.Hotspots[2].Group); // monster group survives
    }

    [Fact]
    public void ClueHotspotText_NeverQuotesCaseText()
    {
        // test-projections.ts: forbidden = clue + secret descriptions; no
        // hotspot label/prompt may contain any of them.
        var mystery = new Mystery
        {
            Clues = [new MysteryClue { Id = "frost", Description = "Frost magic killed her" }],
            Secrets = [new MysterySecret { Description = Secret }],
        };
        var forbidden = mystery.Clues.Select(c => c.Description)
            .Concat(mystery.Secrets.Select(s => s.Description)).ToList();

        var pub = SceneLayoutProjections.PublicSceneLayout(Tavern());
        foreach (var h in pub.Hotspots)
        {
            foreach (var text in new[] { h.Label, h.Prompt })
            {
                if (text is null) continue;
                Assert.All(forbidden, f => Assert.DoesNotContain(f, text));
            }
        }
    }

    [Fact]
    public void SolidDefaults_RugWalkableEverythingElseBlocks()
    {
        var layout = Tavern();
        var props = SceneLayoutProjections.PublicSceneLayout(layout).Props;
        Assert.True(props[0].EffectiveSolid); // bar blocks
        Assert.False(props[1].EffectiveSolid); // rug does not
        Assert.False(props[2].EffectiveSolid); // explicit solid:false wins
    }
}

/// <summary>Parity tests for the pure parts of npcChat.ts (test-projections.ts
/// NPC section): prompt content and the belt-and-braces leak guard.</summary>
public class NpcChatTests
{
    private static NpcIdentity Innkeeper() => new()
    {
        Id = "innkeeper", Name = "Rhea", Type = "innkeep", Location = "twisted-tea-kettle",
        Description = "The innkeep. Saw everything.", Disposition = "friendly",
        Knows = ["the courier came at night"],
        DoesNotKnow = ["the ledger page names the Sky Warden captain"],
        Notes = "DM note: deflect about the frost.",
    };

    [Fact]
    public void SystemPrompt_BoundsKnowledgeBothWays()
    {
        var prompt = NpcChat.SystemPrompt(Innkeeper(), "Hero");
        Assert.Contains("You are Rhea, a innkeep in the world of Odea", prompt);
        Assert.Contains("- the courier came at night", prompt); // knows list present
        Assert.Contains("- the ledger page names the Sky Warden captain", prompt); // doesNotKnow list present
        Assert.Contains("STAY IN CHARACTER", prompt);
        Assert.Contains("You DO NOT KNOW these", prompt);
        Assert.Contains("Your DM guidance (do not quote it): DM note: deflect about the frost.", prompt);
        Assert.Contains("The person you are talking to is Hero.", prompt);
        Assert.Contains("warm and open", prompt); // friendly style
    }

    [Fact]
    public void SystemPrompt_EmptyListsAndUnknownLocation()
    {
        var npc = new NpcIdentity { Id = "x", Name = "X", Type = "t", Location = "", Description = "d" };
        var prompt = NpcChat.SystemPrompt(npc);
        Assert.Contains("an unknown place", prompt);
        Assert.Contains("- (nothing particular)", prompt);
        Assert.Contains("- (none)", prompt);
        Assert.DoesNotContain("DM guidance", prompt);
        Assert.DoesNotContain("talking to", prompt);
        Assert.Contains("reserved and careful with words", prompt); // default style
    }

    [Fact]
    public void LeaksSecret_FlagsForbiddenTerm_CaseInsensitive()
    {
        var npc = Innkeeper();
        // test-projections.ts: "Tell me about <secret>" must be flagged
        var leak = NpcChat.LeaksSecret(npc, $"Tell me about THE LEDGER PAGE NAMES the sky warden captain.");
        Assert.Equal(npc.DoesNotKnow[0], leak);
    }

    [Fact]
    public void LeaksSecret_CleanReplyPasses()
    {
        Assert.Null(NpcChat.LeaksSecret(Innkeeper(), "The night was quiet and the ale was good."));
    }

    [Fact]
    public void LeaksSecret_ShortTermsNeverMatch()
    {
        // term.length >= 6 guard: a short phrase is skipped to avoid noise
        var npc = new NpcIdentity { DoesNotKnow = ["frost"] };
        Assert.Null(NpcChat.LeaksSecret(npc, "There is frost on the window."));
        npc.DoesNotKnow = ["frostbite"]; // 9 chars → matches
        Assert.NotNull(NpcChat.LeaksSecret(npc, "Watch out for frostbite out there."));
    }

    [Fact]
    public void DeflectionReply_StaysInCharacter()
    {
        Assert.Contains("I don't rightly know", NpcChat.DeflectionReply);
    }

    [Fact]
    public void FromMysteryNpc_FoldsUnrevealedSecretsIntoDoesNotKnow()
    {
        var mystery = new Mystery
        {
            Id = "m", Title = "T", Status = "active", Location = "l", Summary = "s",
            Npcs = [new MysteryNpc { Id = "rhea", Name = "Rhea", Role = "innkeep", Location = "kettle", Description = "Saw everything.", Disposition = "friendly" }],
            Secrets =
            [
                new MysterySecret { Id = "a", Description = "the courier is the killer", RevealToPlayer = false },
                new MysterySecret { Id = "b", Description = "public fact", RevealToPlayer = true },
            ],
        };
        var identity = NpcChat.FromMysteryNpc(mystery.Npcs[0], mystery);
        Assert.Equal("rhea", identity.Id);
        Assert.Equal("Rhea", identity.Name);
        Assert.Equal("innkeep", identity.Type);
        // only the unrevealed secret becomes a forbidden term
        Assert.Equal(["the courier is the killer"], identity.DoesNotKnow);
        Assert.Empty(identity.Knows);
        Assert.Equal(10, identity.PassivePerception);
    }
}
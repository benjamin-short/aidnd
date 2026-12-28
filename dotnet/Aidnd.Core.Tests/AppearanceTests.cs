namespace Aidnd.Core.Tests;

/// <summary>Parity tests for appearance.ts normalization — including the
/// outfit case test-combat.ts feeds through updateAppearance.</summary>
public class AppearanceTests
{
    [Fact]
    public void Normalize_FillsDefaultsAndKeepsValidValues()
    {
        // test-combat.ts: appearance({ hair: "Braids", headwear: "Circlet", tunic: "#392070" })
        var result = AppearanceRules.Normalize(new Appearance
        {
            Hair = "Braids",
            Headwear = "Circlet",
            Tunic = "#392070",
        });
        Assert.Equal("Nonbinary", result.Gender); // first option
        Assert.Equal("Braids", result.Hair);
        Assert.Equal("Circlet", result.Headwear);
        Assert.Equal("None", result.Beard);
        Assert.Equal("#392070", result.Tunic);
        Assert.Equal(AppearanceRules.DefaultTrim, result.Trim);
        Assert.Equal(AppearanceRules.DefaultHairColor, result.HairColor);
        Assert.Equal(AppearanceRules.DefaultHatColor, result.HatColor);
        Assert.Null(result.Skin);
        Assert.Null(result.SpriteId);
    }

    [Fact]
    public void Normalize_InvalidValueFallsBackToFirst()
    {
        var result = AppearanceRules.Normalize(new Appearance { Hair = "Mohawk", Gender = "Other" });
        Assert.Equal("Sweep", result.Hair);
        Assert.Equal("Nonbinary", result.Gender);
    }

    [Fact]
    public void Normalize_ColorsMustBeHexSix()
    {
        var result = AppearanceRules.Normalize(new Appearance { Tunic = "#GGG", Trim = "#abcdef" });
        Assert.Equal(AppearanceRules.DefaultTunic, result.Tunic);
        Assert.Equal("#abcdef", result.Trim);
    }

    [Fact]
    public void Normalize_SpriteIdValidatedAndLowercased()
    {
        Assert.Equal("hero-1", AppearanceRules.Normalize(new Appearance { SpriteId = " Hero-1 " }).SpriteId);
        Assert.Null(AppearanceRules.Normalize(new Appearance { SpriteId = "has spaces" }).SpriteId);
        Assert.Null(AppearanceRules.Normalize(new Appearance { SpriteId = "emoji🎨" }).SpriteId);
    }

    [Fact]
    public void Normalize_NullInputGivesFullDefault()
    {
        var result = AppearanceRules.Normalize();
        Assert.Equal("Nonbinary", result.Gender);
        Assert.Equal("Sweep", result.Hair);
        Assert.Equal("None", result.Headwear);
        Assert.Equal("None", result.Beard);
    }
}

using System.Text.RegularExpressions;

namespace Aidnd.Core;

/// <summary>
/// Port of src/server/appearance.ts — shared by the character creator, save
/// loader and sprite compositor. Normalizes a partial look into a full one.
/// </summary>
public partial class AppearanceRules
{
    public static readonly string[] Genders = ["Nonbinary", "Woman", "Man"];
    public static readonly string[] Hairs = ["Sweep", "Braids", "Curls", "Crest", "Bald"];
    public static readonly string[] Headwears = ["None", "Feather cap", "Wizard", "Circlet", "Hood"];
    public static readonly string[] Beards = ["None", "Short", "Braided"];

    public const string DefaultTunic = "#338b92";
    public const string DefaultTrim = "#efb953";
    public const string DefaultHairColor = "#713f30";
    public const string DefaultHatColor = "#604687";

    [GeneratedRegex("^#[a-f0-9]{6}$", RegexOptions.IgnoreCase)]
    private static partial Regex ColorPattern();

    [GeneratedRegex("^[a-z0-9-]+$", RegexOptions.IgnoreCase)]
    private static partial Regex SpriteIdPattern();

    private static string? Color(string? value) =>
        value is not null && ColorPattern().IsMatch(value) ? value : null;

    /// <summary>Normalize a partial appearance; invalid/missing values fall back to defaults.</summary>
    public static Appearance Normalize(Appearance? input = null)
    {
        input ??= new Appearance();
        static string Pick(string[] options, string? value) =>
            Array.Find(options, o => o == value) ?? options[0];

        var spriteId = input.SpriteId is not null && SpriteIdPattern().IsMatch(input.SpriteId.Trim())
            ? input.SpriteId.Trim().ToLowerInvariant()
            : null;

        return new Appearance
        {
            Gender = Pick(Genders, input.Gender),
            Hair = Pick(Hairs, input.Hair),
            Headwear = Pick(Headwears, input.Headwear),
            Beard = Pick(Beards, input.Beard),
            Tunic = Color(input.Tunic) ?? DefaultTunic,
            Trim = Color(input.Trim) ?? DefaultTrim,
            HairColor = Color(input.HairColor) ?? DefaultHairColor,
            HatColor = Color(input.HatColor) ?? DefaultHatColor,
            Skin = Color(input.Skin),
            SpriteId = spriteId,
        };
    }
}

/// <summary>Mutable look model (U2 JSON binding sets these before Normalize).</summary>
public sealed class Appearance
{
    public string? Gender { get; set; }
    public string? Hair { get; set; }
    public string? Headwear { get; set; }
    public string? Beard { get; set; }
    public string? Tunic { get; set; }
    public string? Trim { get; set; }
    public string? HairColor { get; set; }
    public string? HatColor { get; set; }
    public string? Skin { get; set; }
    public string? SpriteId { get; set; }
}

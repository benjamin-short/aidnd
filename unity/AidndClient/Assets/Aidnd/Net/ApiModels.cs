using System.Collections.Generic;
using Newtonsoft.Json;

namespace Aidnd.Client.Net
{
    /// <summary>Mirrors the /api/* JSON shapes from src/web/clientApi.ts. The
    /// server is the source of truth; these are read-mostly projections.</summary>

    public class Vec2
    {
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
    }

    public class Size2
    {
        [JsonProperty("width")] public float Width;
        [JsonProperty("height")] public float Height;
    }

    public class AbilityScores
    {
        [JsonProperty("str")] public int Str;
        [JsonProperty("dex")] public int Dex;
        [JsonProperty("con")] public int Con;
        [JsonProperty("int")] public int Int;
        [JsonProperty("wis")] public int Wis;
        [JsonProperty("cha")] public int Cha;
    }

    public class CharacterView
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("race")] public string Race;
        [JsonProperty("charClass")] public string CharClass;
        [JsonProperty("stats")] public AbilityScores Stats;
        [JsonProperty("hp")] public int Hp;
        [JsonProperty("maxHp")] public int MaxHp;
        [JsonProperty("ac")] public int Ac;
        [JsonProperty("attackBonus")] public int AttackBonus;
        [JsonProperty("damageDice")] public int[] DamageDice;
        [JsonProperty("level")] public int Level;
        [JsonProperty("xp")] public int Xp;
        [JsonProperty("gold")] public int Gold;
        [JsonProperty("ownerId")] public string OwnerId;
    }

    public class UiMessage
    {
        [JsonProperty("narrationId")] public string NarrationId;
        [JsonProperty("role")] public string Role;
        [JsonProperty("content")] public string Content;
        [JsonProperty("chip")] public string Chip;
        [JsonProperty("userId")] public string UserId;
        [JsonProperty("username")] public string Username;
    }

    public class DiceResult
    {
        [JsonProperty("sides")] public int Sides;
        [JsonProperty("numDice")] public int NumDice;
        [JsonProperty("rolls")] public int[] Rolls;
        [JsonProperty("modifier")] public int Modifier;
        [JsonProperty("total")] public int Total;
        [JsonProperty("label")] public string Label;
        [JsonProperty("timestamp")] public long Timestamp;
    }

    public class QuestStep
    {
        [JsonProperty("label")] public string Label;
        [JsonProperty("done")] public bool Done;
    }

    public class Quest
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("title")] public string Title;
        [JsonProperty("detail")] public string Detail;
        [JsonProperty("status")] public string Status;
        [JsonProperty("steps")] public List<QuestStep> Steps;
    }

    public class NpcTalkLine
    {
        [JsonProperty("speaker")] public string Speaker;
        [JsonProperty("text")] public string Text;
    }

    public class NpcTalk
    {
        [JsonProperty("npcId")] public string NpcId;
        [JsonProperty("npcName")] public string NpcName;
        [JsonProperty("userId")] public string UserId;
        [JsonProperty("username")] public string Username;
        [JsonProperty("lines")] public List<NpcTalkLine> Lines;
        [JsonProperty("startedAt")] public long StartedAt;
        [JsonProperty("updatedAt")] public long UpdatedAt;
    }

    public class DifficultyView
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("dmName")] public string DmName;
        [JsonProperty("label")] public string Label;
        [JsonProperty("tagline")] public string Tagline;
        [JsonProperty("level")] public int Level;
    }

    public class AdventureView
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("tagline")] public string Tagline;
        [JsonProperty("location")] public string Location;
        [JsonProperty("description")] public string Description;
        // Adventure catalog fields (adventures.ts) — the world builder uses
        // world/scene to map maps and locations to adventures.
        [JsonProperty("title")] public string Title;
        [JsonProperty("world")] public string World;
        [JsonProperty("scene")] public string Scene;
    }
}
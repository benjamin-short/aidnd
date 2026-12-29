using System.Collections.Generic;
using Newtonsoft.Json;

namespace Aidnd.Client.Net
{
    public class SceneWall
    {
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("w")] public float W;
        [JsonProperty("h")] public float H;
    }

    public class SceneProp
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("kind")] public string Kind;
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("w")] public float? W;
        [JsonProperty("h")] public float? H;
        [JsonProperty("r")] public float? R;
        [JsonProperty("color")] public string Color;
        [JsonProperty("solid")] public bool? Solid;
        [JsonProperty("height")] public float? Height;
        [JsonProperty("label")] public string Label;
    }

    public class SceneHotspot
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("kind")] public string Kind;
        [JsonProperty("refId")] public string RefId;
        [JsonProperty("facing")] public int Facing;
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("radius")] public float? Radius;
        [JsonProperty("label")] public string Label;
        [JsonProperty("prompt")] public string Prompt;

        [JsonIgnore] public float HotspotRadius => Radius ?? 40f;
    }

    public class SceneExit
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("to")] public string To;
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("w")] public float W;
        [JsonProperty("h")] public float H;
        [JsonProperty("label")] public string Label;
    }

    public class SceneFloor
    {
        [JsonProperty("color")] public string Color;
        [JsonProperty("pattern")] public string Pattern;
    }

    public class SceneLayout
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("size")] public Size2 Size;
        [JsonProperty("viewport")] public Size2 Viewport;
        [JsonProperty("spawn")] public Vec2 Spawn;
        [JsonProperty("dm")] public Vec2 Dm;
        [JsonProperty("light")] public float? Light;
        [JsonProperty("floor")] public SceneFloor Floor;
        [JsonProperty("walls")] public List<SceneWall> Walls;
        [JsonProperty("props")] public List<SceneProp> Props;
        [JsonProperty("hotspots")] public List<SceneHotspot> Hotspots;
        [JsonProperty("exits")] public List<SceneExit> Exits;
    }

    /// <summary>Sprite-presence entry from the /sprite poll.</summary>
    public class SpriteEntry
    {
        [JsonProperty("userId")] public string UserId;
        [JsonProperty("username")] public string Username;
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("facing")] public int Facing;
        [JsonProperty("moving")] public bool Moving;
        [JsonProperty("scene")] public string Scene;
    }

    /// <summary>The /api/session/{id}/sprite poll — the client's main sync
    /// channel: world state plus every live player's position.</summary>
    public class PartyDot
    {
        [JsonProperty("userId")] public string UserId;
        [JsonProperty("name")] public string Name;
        [JsonProperty("scene")] public string Scene;
        [JsonProperty("nx")] public float Nx;
        [JsonProperty("ny")] public float Ny;
    }

    public class SpritePollPayload
    {
        [JsonProperty("scene")] public string Scene;
        [JsonProperty("sprites")] public List<SpriteEntry> Sprites;
        [JsonProperty("party")] public List<PartyDot> Party;
        [JsonProperty("hidden")] public bool Hidden;
        [JsonProperty("combat")] public CombatStateView Combat;
        [JsonProperty("slainSpots")] public List<string> SlainSpots;
        [JsonProperty("quests")] public List<Quest> Quests;
        [JsonProperty("character")] public CharacterView Character;
        [JsonProperty("npcTalks")] public Dictionary<string, NpcTalk> NpcTalks;
        [JsonProperty("messages")] public List<UiMessage> Messages;
        [JsonProperty("liveText")] public string LiveText;
        [JsonProperty("revision")] public string Revision;
    }

    public class NpcTalkReply
    {
        [JsonProperty("reply")] public string Reply;
        [JsonProperty("npcId")] public string NpcId;
        [JsonProperty("npcName")] public string NpcName;
    }
}
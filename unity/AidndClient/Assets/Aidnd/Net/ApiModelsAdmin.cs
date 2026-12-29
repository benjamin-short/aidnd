using System.Collections.Generic;
using Aidnd.Client.Net;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace Aidnd.Client
{
    // --- GET /api/admin/world (loadWorld projection — src/server/world.ts) ---

    public class AdminWorld
    {
        [JsonProperty("maps")] public List<AdminMap> Maps;
        [JsonProperty("npcs")] public List<AdminNpc> Npcs;
        [JsonProperty("items")] public List<AdminItem> Items;
        [JsonProperty("rules")] public JToken Rules;
    }

    public class AdminMap
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("type")] public string Type;
        [JsonProperty("adventure")] public string Adventure;
        [JsonProperty("description")] public string Description;
        [JsonProperty("hub")] public string Hub;
        [JsonProperty("locations")] public List<AdminLocation> Locations;
        [JsonProperty("scenes")] public List<AdminScene> Scenes;
    }

    public class AdminLocation
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("type")] public string Type;
        [JsonProperty("hub")] public bool Hub;
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("w")] public float? W;
        [JsonProperty("h")] public float? H;
        [JsonProperty("stackWith")] public string StackWith;
        [JsonProperty("level")] public int? Level;
        [JsonProperty("description")] public string Description;
        [JsonProperty("notes")] public string Notes;
        [JsonProperty("links")] public List<string> Links;
    }

    public class AdminScene
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("location")] public string Location;
        [JsonProperty("name")] public string Name;
        [JsonProperty("type")] public string Type;
        [JsonProperty("description")] public string Description;
        [JsonProperty("importance")] public string Importance;
        [JsonProperty("order")] public int Order;
    }

    public class AdminNpc
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("type")] public string Type;
        [JsonProperty("adventure")] public string Adventure;
        [JsonProperty("location")] public string Location;
        [JsonProperty("description")] public string Description;
        [JsonProperty("disposition")] public string Disposition;
        [JsonProperty("passivePerception")] public int PassivePerception;
        [JsonProperty("inventory")] public List<string> Inventory;
        [JsonProperty("wants")] public List<string> Wants;
        [JsonProperty("knows")] public List<string> Knows;
        [JsonProperty("doesNotKnow")] public List<string> DoesNotKnow;
        [JsonProperty("notes")] public string Notes;
    }

    public class AdminItem
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("type")] public string Type;
        [JsonProperty("location")] public string Location;
        [JsonProperty("description")] public string Description;
        [JsonProperty("notes")] public string Notes;
    }

    // --- monster library (MonsterRow — src/server/libraries.ts) ---

    public class AdminMonster
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("hp")] public int Hp;
        [JsonProperty("ac")] public int Ac;
        [JsonProperty("attackBonus")] public int AttackBonus;
        [JsonProperty("damageDice")] public List<int> DamageDice;
        [JsonProperty("dexMod")] public int DexMod;
        [JsonProperty("xp")] public int Xp;
        [JsonProperty("damageType")] public string DamageType;
        [JsonProperty("notes")] public string Notes;
    }

    public class AdminMonstersResponse
    {
        [JsonProperty("monsters")] public List<AdminMonster> Monsters;
    }

    // --- clue library (ClueRow lives inside mystery files) ---

    public class AdminClue
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("description")] public string Description;
        [JsonProperty("location")] public string Location;
        [JsonProperty("tags")] public List<string> Tags;
        [JsonProperty("mysteryId")] public string MysteryId;
        [JsonProperty("mysteryTitle")] public string MysteryTitle;
    }

    public class AdminMystery
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("title")] public string Title;
    }

    public class AdminCluesResponse
    {
        [JsonProperty("clues")] public List<AdminClue> Clues;
        [JsonProperty("mysteries")] public List<AdminMystery> Mysteries;
    }

    // --- response wrappers ---

    public class AdminOk
    {
        [JsonProperty("ok")] public bool Ok;
    }

    public class AdminMapResult
    {
        [JsonProperty("ok")] public bool Ok;
        [JsonProperty("map")] public AdminMap Map;
    }

    public class AdminNpcResult
    {
        [JsonProperty("ok")] public bool Ok;
        [JsonProperty("npc")] public AdminNpc Npc;
    }

    public class AdminMonsterResult
    {
        [JsonProperty("ok")] public bool Ok;
        [JsonProperty("monster")] public AdminMonster Monster;
    }

    public class AdminClueResult
    {
        [JsonProperty("ok")] public bool Ok;
        [JsonProperty("clue")] public AdminClue Clue;
    }

    /// <summary>GET/PUT /api/admin/scenes/:id and placement replies. The
    /// layout is null on GET when the scene file does not exist yet.</summary>
    public class AdminSceneResult
    {
        [JsonProperty("ok")] public bool Ok;
        [JsonProperty("layout")] public SceneLayout Layout;
        [JsonProperty("hotspot")] public SceneHotspot Hotspot;
    }

    /// <summary>POST /api/admin/placement input (PlacementInput — libraries.ts).</summary>
    public class AdminPlacementInput
    {
        [JsonProperty("roomId")] public string RoomId;
        [JsonProperty("kind")] public string Kind;
        [JsonProperty("refId")] public string RefId;
        [JsonProperty("label")] public string Label;
        [JsonProperty("prompt")] public string Prompt;
        [JsonProperty("x")] public float? X;
        [JsonProperty("y")] public float? Y;
    }
}
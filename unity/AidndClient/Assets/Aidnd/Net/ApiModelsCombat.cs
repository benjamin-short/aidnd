using System.Collections.Generic;
using Newtonsoft.Json;

namespace Aidnd.Client.Net
{
    public class Initiative
    {
        [JsonProperty("roll")] public int Roll;
        [JsonProperty("mod")] public int Mod;
        [JsonProperty("total")] public int Total;
    }

    public class Condition
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("rounds")] public int Rounds;
    }

    public class Surface
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("kind")] public string Kind;
        [JsonProperty("x")] public float X;
        [JsonProperty("y")] public float Y;
        [JsonProperty("r")] public float R;
        [JsonProperty("rounds")] public int Rounds;
    }

    public class CombatEffect
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("age")] public int Age;
        [JsonProperty("actor")] public string Actor;
        [JsonProperty("kind")] public string Kind;
        [JsonProperty("target")] public Vec2 Target;
        [JsonProperty("amount")] public int? Amount;
    }

    /// <summary>Union of PlayerCombatant | MonsterCombatant — one class with
    /// the union of fields; `Kind` ("player" | "monster") discriminates.</summary>
    public class CombatantView
    {
        [JsonProperty("kind")] public string Kind;
        [JsonProperty("id")] public string Id;
        [JsonProperty("userId")] public string UserId;
        [JsonProperty("name")] public string Name;
        [JsonProperty("race")] public string Race;
        [JsonProperty("refId")] public string RefId;
        [JsonProperty("hp")] public int Hp;
        [JsonProperty("maxHp")] public int MaxHp;
        [JsonProperty("ac")] public int Ac;
        [JsonProperty("attackBonus")] public int AttackBonus;
        [JsonProperty("damageDice")] public int[] DamageDice;
        [JsonProperty("pos")] public Vec2 Pos;
        [JsonProperty("alive")] public bool Alive = true;
        [JsonProperty("hotspotId")] public string HotspotId;
        [JsonProperty("initiative")] public Initiative Initiative;
        [JsonProperty("conditions")] public List<Condition> Conditions;
        [JsonProperty("concentrating")] public string Concentrating;
        [JsonProperty("dodging")] public bool Dodging;
        [JsonProperty("windUsed")] public bool WindUsed;
        [JsonProperty("reacted")] public bool Reacted;

        [JsonIgnore] public bool IsMonster => Kind == "monster";
    }

    public class MovementBudget
    {
        [JsonProperty("used")] public int Used;
        [JsonProperty("max")] public int Max;
    }

    public class CombatSource
    {
        [JsonProperty("scene")] public string Scene;
        [JsonProperty("hotspotId")] public string HotspotId;
    }

    public class InitiativeOrder
    {
        [JsonProperty("order")] public List<string> Order;
        [JsonProperty("cursor")] public int Cursor;
    }

    public class Bless
    {
        [JsonProperty("by")] public string By;
        [JsonProperty("rounds")] public int Rounds;
    }

    public class CombatStateView
    {
        [JsonProperty("active")] public bool Active;
        [JsonProperty("combatants")] public List<CombatantView> Combatants;
        [JsonProperty("round")] public int Round;
        [JsonProperty("initiative")] public InitiativeOrder Initiative;
        [JsonProperty("effects")] public List<CombatEffect> Effects;
        [JsonProperty("lastExchange")] public string LastExchange;
        [JsonProperty("resolving")] public bool Resolving;
        [JsonProperty("offlineTurn")] public bool OfflineTurn;
        [JsonProperty("dodging")] public bool Dodging;
        [JsonProperty("disengaged")] public bool Disengaged;
        [JsonProperty("actionUsed")] public bool ActionUsed;
        [JsonProperty("movement")] public MovementBudget Movement;
        [JsonProperty("source")] public CombatSource Source;
        [JsonProperty("surfaces")] public List<Surface> Surfaces;
        [JsonProperty("bless")] public Bless Bless;
    }

    public class SessionPayload
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("adventure")] public string Adventure;
        [JsonProperty("scene")] public string Scene;
        [JsonProperty("status")] public string Status;
        [JsonProperty("ownerId")] public string OwnerId;
        [JsonProperty("difficulty")] public string Difficulty;
        [JsonProperty("dmName")] public string DmName;
        [JsonProperty("players")] public List<string> Players;
        [JsonProperty("invited")] public List<string> Invited;
        [JsonProperty("solo")] public bool Solo;
        [JsonProperty("shareCode")] public string ShareCode;
        [JsonProperty("ready")] public List<string> Ready;
        [JsonProperty("createdAt")] public long CreatedAt;
        [JsonProperty("updatedAt")] public long UpdatedAt;
        [JsonProperty("character")] public CharacterView Character;
        [JsonProperty("characters")] public Dictionary<string, CharacterView> Characters;
        [JsonProperty("playerScenes")] public Dictionary<string, string> PlayerScenes;
        [JsonProperty("messages")] public List<UiMessage> Messages;
        [JsonProperty("diceHistory")] public List<DiceResult> DiceHistory;
        [JsonProperty("flags")] public List<string> Flags;
        [JsonProperty("knownClues")] public List<string> KnownClues;
        [JsonProperty("quests")] public List<Quest> Quests;
        [JsonProperty("slainSpots")] public List<string> SlainSpots;
        [JsonProperty("npcTalks")] public Dictionary<string, NpcTalk> NpcTalks;
        [JsonProperty("hidden")] public bool Hidden;
        [JsonProperty("combat")] public CombatStateView Combat;
        [JsonProperty("model")] public string Model;
        [JsonProperty("resumed")] public bool Resumed;
    }

    public class SessionSummary
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("createdAt")] public long CreatedAt;
        [JsonProperty("updatedAt")] public long UpdatedAt;
        [JsonProperty("ownerId")] public string OwnerId;
        [JsonProperty("difficulty")] public string Difficulty;
    }

    public class UserView
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("username")] public string Username;
        [JsonProperty("createdAt")] public long CreatedAt;
        [JsonProperty("admin")] public bool Admin;
    }

    /// <summary>An open (non-solo) lobby from GET /api/lobbies.</summary>
    public class LobbySummary
    {
        [JsonProperty("id")] public string Id;
        [JsonProperty("name")] public string Name;
        [JsonProperty("difficulty")] public string Difficulty;
        [JsonProperty("adventure")] public string Adventure;
        [JsonProperty("dmName")] public string DmName;
        [JsonProperty("ownerId")] public string OwnerId;
        [JsonProperty("players")] public List<string> Players;
        [JsonProperty("invited")] public List<string> Invited;
        [JsonProperty("createdAt")] public long CreatedAt;
        [JsonProperty("shareCode")] public string ShareCode;
        [JsonProperty("characterName")] public string CharacterName;
        [JsonProperty("isMine")] public bool IsMine;
        [JsonProperty("invitedToMe")] public bool InvitedToMe;
        [JsonProperty("alreadyJoined")] public bool AlreadyJoined;
    }
}
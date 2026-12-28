using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// The HTTP service bundle: everything index.ts wires together. Program.cs
/// builds these once and hands them to <c>MapAidndApi</c>.
/// </summary>
public sealed class ApiHub(SessionServices services, AuthStore auth, PresenceStore presence,
    SpriteCatalog spriteCatalog, NpcChatService npcChat)
{
    public SessionServices Services { get; } = services;
    public SessionEngine Engine { get; } = new(services);
    public AuthStore Auth { get; } = auth;
    public PresenceStore Presence { get; } = presence;
    public SpriteCatalog Sprites { get; } = spriteCatalog;
    public NpcChatService NpcChat { get; } = npcChat;
}

public static partial class WebApi
{
    /// <summary>hono cors origin allowlist for /api/*.</summary>
    private static readonly string[] CorsOrigins =
    [
        "http://127.0.0.1:5173", "http://localhost:5173",
        "https://dnd.dungeonsofparadisia.com", "http://dnd.dungeonsofparadisia.com",
    ];

    internal static string? BearerToken(HttpContext c)
    {
        var authHeader = c.Request.Headers.Authorization.ToString();
        if (string.IsNullOrEmpty(authHeader)) return null;
        var match = BearerRe().Match(authHeader);
        return match.Success ? match.Groups[1].Value : null;
    }

    [GeneratedRegex(@"^Bearer\s+(.+)$", RegexOptions.IgnoreCase)]
    private static partial Regex BearerRe();

    /// <summary>isPlayer: unowned sessions are open to anyone; else owner or joined player.</summary>
    private static bool IsPlayer(SavedSession session, string? userId)
    {
        if (string.IsNullOrEmpty(userId)) return string.IsNullOrEmpty(session.OwnerId);
        if (session.OwnerId == userId) return true;
        return session.Players.Contains(userId);
    }

    public static void MapAidndApi(this WebApplication app, ApiHub hub)
    {
        // --- cors for /api/* (hono cors parity: allowlisted origins only) ---
        app.Use(async (ctx, next) =>
        {
            if (ctx.Request.Path.StartsWithSegments("/api"))
            {
                var origin = ctx.Request.Headers.Origin.ToString();
                if (origin.Length > 0 && CorsOrigins.Contains(origin))
                {
                    ctx.Response.Headers["Access-Control-Allow-Origin"] = origin;
                    ctx.Response.Headers["Vary"] = "Origin";
                    ctx.Response.Headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
                    ctx.Response.Headers["Access-Control-Allow-Methods"] = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";
                }
                if (HttpMethods.IsOptions(ctx.Request.Method) && ctx.Response.Headers.ContainsKey("Access-Control-Allow-Origin"))
                {
                    ctx.Response.StatusCode = StatusCodes.Status204NoContent;
                    return;
                }
            }
            await next();
        });

        MapCatalogEndpoints(app, hub);
        MapAuthEndpoints(app, hub);
        MapCharacterEndpoints(app, hub);
        MapLobbyEndpoints(app, hub);
        MapSessionEndpoints(app, hub);
        MapCombatEndpoints(app, hub);
        MapTalkEndpoints(app, hub);
        app.MapAdminEndpoints(hub);
    }

    /// <summary>{ ...publicSession(session), model } — the standard session response.</summary>
    private static JsonObject SessionJson(ApiHub hub, SavedSession session)
    {
        var json = hub.Engine.PublicSession(session);
        json["model"] = hub.Services.Config.OmlxModel;
        return json;
    }

    internal static IResult Error(string message, int status) =>
        Results.Json(new JsonObject { ["error"] = message }, statusCode: status);

    internal static async Task<JsonObject> ReadBody(HttpContext c)
    {
        try
        {
            using var doc = await JsonDocument.ParseAsync(c.Request.Body);
            return doc.RootElement.Clone().Deserialize<JsonObject>() ?? [];
        }
        catch
        {
            return []; // c.req.json().catch(() => ({}))
        }
    }

    private static string? StringProp(JsonObject body, string name) =>
        body[name] is JsonValue v && v.TryGetValue(out string? s) ? s : null;

    private static double? NumberProp(JsonObject body, string name) =>
        body[name] is JsonValue v && v.TryGetValue(out double d) && !double.IsNaN(d) && !double.IsInfinity(d) ? d : null;

    private static Vec2? VecProp(JsonObject body, string name) =>
        body[name] is JsonObject o && NumberProp(o, "x") is { } x && NumberProp(o, "y") is { } y
            ? new Vec2(x, y) : null;

    // --- health ---

    private static void MapCatalogEndpoints(WebApplication app, ApiHub hub)
    {
        app.MapGet("/api/health", () => Results.Json(new JsonObject
        {
            ["ok"] = true,
            ["model"] = hub.Services.Config.OmlxModel,
            ["baseUrl"] = hub.Services.Config.OmlxBaseUrl,
            ["hasApiKey"] = hub.Services.Config.OmlxApiKey.Length > 0,
        }));

        app.MapGet("/api/adventures", () => Results.Json(new JsonObject
        {
            ["adventures"] = JsonSerializer.SerializeToNode(Prompts.Adventures.Select(a => new JsonObject
            {
                ["id"] = a.Id,
                ["title"] = a.Title,
                ["tagline"] = a.Tagline,
                ["world"] = a.World,
                ["scene"] = a.Scene,
                ["theme"] = JsonSerializer.SerializeToNode(a.Theme, JsonContract.Options),
                ["difficulties"] = JsonSerializer.SerializeToNode(a.Difficulties.Select(d => new JsonObject
                {
                    ["id"] = d.Id,
                    ["dmName"] = d.DmName,
                    ["label"] = d.Label,
                    ["tagline"] = d.Tagline,
                    ["level"] = d.Level,
                    ["snark"] = d.Snark,
                })),
            }), JsonContract.Options),
        }));

        app.MapGet("/api/difficulties", (string? adventure) =>
        {
            var def = Prompts.GetAdventure(adventure ?? "murder");
            return Results.Json(new JsonObject
            {
                ["difficulties"] = JsonSerializer.SerializeToNode(def.Difficulties.Select(d => new JsonObject
                {
                    ["id"] = d.Id,
                    ["dmName"] = d.DmName,
                    ["label"] = d.Label,
                    ["tagline"] = d.Tagline,
                    ["level"] = d.Level,
                    ["snark"] = d.Snark,
                }), JsonContract.Options),
            });
        });

        // --- static catalogs (TS-shaped: dice arrays, omitted nulls) ---
        app.MapGet("/api/spells", (string? @class) =>
        {
            var cls = (@class ?? "").ToLowerInvariant();
            var list = Spells.Catalog.Where(s => cls.Length == 0 || s.Classes.Contains(cls)).ToList();
            return Results.Json(new JsonObject { ["spells"] = SpellArray(list) });
        });

        app.MapGet("/api/items", () => Results.Json(new JsonObject { ["items"] = ItemArray(Items.Catalog) }));

        app.MapGet("/api/sprites/catalog", () => Results.Json(hub.Sprites.CatalogJson()));

        // --- mysteries ---
        app.MapGet("/api/mysteries", () => Results.Json(new JsonObject
        {
            ["mysteries"] = JsonSerializer.SerializeToNode(
                hub.Services.Data.ListMysteries().Select(m => new JsonObject
                {
                    ["id"] = m.Id, ["title"] = m.Title, ["status"] = m.Status,
                }), JsonContract.Options),
        }));

        app.MapGet("/api/mysteries/{id}", async (HttpContext c, string id) =>
        {
            var mystery = hub.Services.Data.LoadMystery(id);
            if (mystery is null) return Error("Mystery not found", 404);
            var user = await OptionalUser(hub, c);
            var sessionId = c.Request.Query["session"].ToString();
            SavedSession? session = null;
            if (sessionId.Length > 0)
            {
                session = await hub.Engine.LoadOrRemember(sessionId);
                if (session is null) return Error("Session not found", 404);
                if (!IsPlayer(session, user?.Id)) return Error("Not a player in this session", 403);
            }
            var known = (session?.Flags ?? [])
                .Where(f => f.StartsWith("clue:")).Select(f => f[5..]).ToList();
            return Results.Json(new JsonObject
            {
                ["mystery"] = JsonSerializer.SerializeToNode(MysteryProjections.PublicMystery(mystery, known), JsonContract.Options),
                ["knownClues"] = JsonSerializer.SerializeToNode(known),
                ["playerView"] = MysteryRules.FormatMysteryForPlayer(mystery, known),
            });
        });
    }

    private static JsonArray SpellArray(List<SpellDef> list)
    {
        var arr = new JsonArray();
        foreach (var s in list)
        {
            var node = new JsonObject
            {
                ["id"] = s.Id,
                ["name"] = s.Name,
                ["level"] = s.Level,
                ["school"] = s.School.ToString().ToLowerInvariant(),
                ["kind"] = s.Kind.ToString().ToLowerInvariant(),
                ["rangeFt"] = s.RangeFt,
                ["description"] = s.Description,
                ["classes"] = new JsonArray([.. s.Classes]),
            };
            if (s.Save is not null) node["save"] = s.Save;
            if (s.Damage is { } dmg)
            {
                var damageNode = new JsonObject { ["dice"] = new JsonArray(dmg.Num, dmg.Sides) };
                if (dmg.PerSlotAbove is { } per) damageNode["perSlotAbove"] = per;
                damageNode["type"] = dmg.Type;
                node["damage"] = damageNode;
            }
            if (s.Heal is { } heal)
            {
                var healNode = new JsonObject { ["dice"] = new JsonArray(heal.Num, heal.Sides) };
                if (heal.PerSlotAbove is { } per) healNode["perSlotAbove"] = per;
                node["heal"] = healNode;
            }
            if (s.Condition is { } cond)
                node["condition"] = new JsonObject
                {
                    ["id"] = cond.Id.ToString().ToLowerInvariant(),
                    ["rounds"] = cond.Rounds,
                };
            if (s.Concentration) node["concentration"] = true;
            arr.Add(node);
        }
        return arr;
    }

    private static JsonArray ItemArray(IEnumerable<ItemDef> list)
    {
        var arr = new JsonArray();
        foreach (var i in list)
        {
            var node = new JsonObject
            {
                ["id"] = i.Id,
                ["name"] = i.Name,
                ["type"] = i.Type.ToString().ToLowerInvariant(),
                ["price"] = i.Price,
            };
            if (i.DamageDice is { } dd) node["damageDice"] = new JsonArray(dd.Num, dd.Sides);
            if (i.VersatileDice is { } vd) node["versatileDice"] = new JsonArray(vd.Num, vd.Sides);
            if (i.DamageType is not null) node["damageType"] = i.DamageType;
            if (i.Properties is { Length: > 0 }) node["properties"] = new JsonArray([.. i.Properties.Select(p => p.ToString().ToLowerInvariant())]);
            if (i.RangeFt is { } rf) node["rangeFt"] = rf;
            if (i.LongRangeFt is { } lrf) node["longRangeFt"] = lrf;
            if (i.AcBase is { } ac) node["acBase"] = ac;
            if (i.DexCap is { } dc) node["dexCap"] = dc;
            if (i.Spell is not null) node["spell"] = i.Spell;
            if (i.AcBonus is { } ab) node["acBonus"] = ab;
            if (i.Heal is { } h) node["heal"] = new JsonArray(h.Dice, h.Sides, h.Bonus);
            arr.Add(node);
        }
        return arr;
    }

    // --- auth ---

    private static void MapAuthEndpoints(WebApplication app, ApiHub hub)
    {
        app.MapPost("/api/auth/register", async (HttpContext c) =>
        {
            var body = await ReadBody(c);
            try
            {
                var (user, token) = await hub.Auth.RegisterUser(StringProp(body, "username") ?? "", StringProp(body, "password") ?? "");
                return Results.Json(new JsonObject { ["token"] = token, ["user"] = AuthStore.PublicUser(user) });
            }
            catch (Exception err)
            {
                return Error(err.Message, 400);
            }
        });

        app.MapPost("/api/auth/login", async (HttpContext c) =>
        {
            var body = await ReadBody(c);
            try
            {
                var (user, token) = await hub.Auth.LoginUser(StringProp(body, "username") ?? "", StringProp(body, "password") ?? "");
                return Results.Json(new JsonObject { ["token"] = token, ["user"] = AuthStore.PublicUser(user) });
            }
            catch (Exception err)
            {
                return Error(err.Message, 401);
            }
        });

        app.MapGet("/api/auth/me", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            return Results.Json(new JsonObject { ["user"] = user is null ? null : AuthStore.PublicUser(user) });
        });

        app.MapPost("/api/auth/logout", async (HttpContext c) =>
        {
            var user = await OptionalUser(hub, c);
            if (user is not null) hub.Services.Sprites.ClearUserSprites(user.Id);
            var token = BearerToken(c);
            if (token is not null) await hub.Auth.LogoutToken(token);
            return Results.Json(new JsonObject { ["ok"] = true });
        });
    }

    /// <summary>authenticateTokenAsync(bearerToken(c)).</summary>
    private static async Task<AuthStore.User?> OptionalUser(ApiHub hub, HttpContext c) =>
        await hub.Auth.AuthenticateToken(BearerToken(c));
}
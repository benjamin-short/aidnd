using Aidnd.Server;

var config = new AppConfig();
var services = new SessionServices(config,
    new DataStore(config), new SaveStore(config), new SceneStore(config),
    new DmClient(config), new SpritePresence());
var hub = new ApiHub(services,
    new AuthStore(config), new PresenceStore(), new SpriteCatalog(config), new NpcChatService(services));

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls($"http://127.0.0.1:{config.Port}");
var app = builder.Build();

app.MapAidndApi(hub);

// Production: serve the Vite build
if (config.IsProd)
{
    var dist = Path.Combine(config.RootDir, "dist", "web");
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(dist) });
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = new Microsoft.Extensions.FileProviders.PhysicalFileProvider(dist),
    });
    app.MapFallback(async ctx =>
    {
        var index = Path.Combine(dist, "index.html");
        if (File.Exists(index))
        {
            ctx.Response.ContentType = "text/html";
            await ctx.Response.SendFileAsync(index);
        }
        else
        {
            ctx.Response.StatusCode = StatusCodes.Status404NotFound;
        }
    });
}

app.Run();
Console.WriteLine(
    $"aidnd API on http://127.0.0.1:{config.Port}  (oMLX → {config.OmlxBaseUrl}, model={config.OmlxModel})");
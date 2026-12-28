namespace Aidnd.Server;

/// <summary>Port of src/server/lore.ts — keyword retrieval over data/{rules,story,lore}.</summary>
public sealed record LoreChunk(string Source, string Text);

public static class LoreRetrieval
{
    private static readonly string[] LoreSubdirs = ["rules", "story", "lore"];

    private static List<string> ListTextFiles(string dir)
    {
        var outList = new List<string>();
        try
        {
            foreach (var entry in Directory.EnumerateFileSystemEntries(dir).OrderBy(Path.GetFileName, StringComparer.Ordinal))
            {
                var name = Path.GetFileName(entry);
                if (name.StartsWith('.') || name == ".gitkeep") continue;
                if (Directory.Exists(entry)) outList.AddRange(ListTextFiles(entry));
                else if (name.EndsWith(".md", StringComparison.OrdinalIgnoreCase)
                    || name.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)
                    || name.EndsWith(".markdown", StringComparison.OrdinalIgnoreCase))
                    outList.Add(entry);
            }
        }
        catch
        {
            // missing dir: empty
        }
        return outList;
    }

    /// <summary>Load all lore files once (simple; no vector DB yet).</summary>
    public static List<LoreChunk> LoadAllLore(string dataDir)
    {
        var chunks = new List<LoreChunk>();
        foreach (var sub in LoreSubdirs)
        {
            foreach (var file in ListTextFiles(Path.Combine(dataDir, sub)))
            {
                var trimmed = File.ReadAllText(file).Trim();
                if (trimmed.Length == 0) continue;
                chunks.Add(new LoreChunk(Path.GetRelativePath(dataDir, file), trimmed));
            }
        }
        return chunks;
    }

    private static int ScoreChunk(string query, string text)
    {
        // TS: query.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2)
        var words = System.Text.RegularExpressions.Regex
            .Split(query.ToLowerInvariant(), "[^a-z0-9]+")
            .Where(w => w.Length > 2)
            .ToArray();
        if (words.Length == 0) return 0;
        var hay = text.ToLowerInvariant();
        return words.Count(w => hay.Contains(w));
    }

    /// <summary>Keyword retrieval stand-in for FAISS until embeddings are added back.</summary>
    public static List<LoreChunk> RetrieveLore(string dataDir, string query, int topK = 3)
    {
        var all = LoadAllLore(dataDir);
        if (all.Count == 0) return [];
        return [.. all
            .Select(c => (c, Score: ScoreChunk(query, c.Text)))
            .Where(x => x.Score > 0)
            .OrderByDescending(x => x.Score)
            .Take(topK)
            .Select(x => x.c)];
    }

    public static string FormatLoreContext(List<LoreChunk> chunks) =>
        chunks.Count == 0 ? "" : string.Join("\n\n---\n\n", chunks.Select(c => $"[{c.Source}]\n{c.Text}"));
}
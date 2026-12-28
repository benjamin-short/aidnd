using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Aidnd.Core;

namespace Aidnd.Server;

/// <summary>
/// Port of dm.ts: OpenAI-compatible chat completions against the local oMLX
/// endpoint, plus the pure prompt-shaping helpers (window, reminder, trim).
/// </summary>
public sealed class DmClient(AppConfig config, HttpMessageHandler? handler = null)
{
    private readonly HttpClient _http = BuildClient(config, handler);

    private static HttpClient BuildClient(AppConfig config, HttpMessageHandler? handler)
    {
        var http = new HttpClient(handler ?? new HttpClientHandler())
        {
            Timeout = TimeSpan.FromMilliseconds(config.OmlxTimeoutMs),
        };
        // The OpenAI SDK sends "Authorization: Bearer <key>" on every call.
        if (!string.IsNullOrEmpty(config.OmlxApiKey))
            http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", config.OmlxApiKey);
        return http;
    }

    public void EnsureConfigured()
    {
        if (string.IsNullOrEmpty(config.OmlxApiKey))
            throw new InvalidOperationException(
                "OMLX_API_KEY is not set. Export it in your shell or add it to a .env file.");
    }

    /// <summary>Extra params every completion shares (e.g. disabling reasoning).</summary>
    private void AddCompletionExtras(JsonObject payload)
    {
        if (config.DisableThinking)
            payload["chat_template_kwargs"] = new JsonObject { ["enable_thinking"] = false };
    }

    /// <summary>One completion; reasoning models may answer via reasoning_content.</summary>
    public async Task<string> SampleReply(List<LlmMessage> messages, string? model = null,
        int? maxTokens = null, double? temperature = null, CancellationToken ct = default)
    {
        EnsureConfigured();
        var payload = new JsonObject
        {
            ["model"] = model ?? config.OmlxModel,
            ["messages"] = MessagesJson(PromptWindow(messages, maxTokens ?? Prompts.DmMaxTokens)),
            ["max_tokens"] = maxTokens ?? Prompts.DmMaxTokens,
        };
        if (temperature is { } t) payload["temperature"] = t;
        AddCompletionExtras(payload);

        using var response = await _http.PostAsync($"{config.OmlxBaseUrl.TrimEnd('/')}/chat/completions",
            new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"), ct);
        response.EnsureSuccessStatusCode();
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        var choice = doc.RootElement.GetProperty("choices");
        var first = choice.GetArrayLength() > 0 ? choice[0] : (JsonElement?)null;
        var message = first?.TryGetProperty("message", out var m) == true ? m : default;
        // Reasoning models may leave content empty; fall back to the trace.
        var content = message.ValueKind == JsonValueKind.Object && message.TryGetProperty("content", out var c)
            && c.ValueKind == JsonValueKind.String ? c.GetString()
            : message.ValueKind == JsonValueKind.Object && message.TryGetProperty("reasoning_content", out var rc)
                && rc.ValueKind == JsonValueKind.String ? rc.GetString() : null;
        if (!string.IsNullOrEmpty(content))
        {
            var finish = first?.TryGetProperty("finish_reason", out var f) == true && f.ValueKind == JsonValueKind.String
                ? f.GetString() : null;
            return finish == "length" ? TrimToSentence(content) : content;
        }
        throw new InvalidOperationException($"oMLX returned an empty completion. Raw choice: {first?.GetRawText() ?? "null"}");
    }

    public async Task<(string Reply, List<LlmMessage> Messages)> GenerateResponse(
        List<LlmMessage> messages, string userText, CancellationToken ct = default)
    {
        List<LlmMessage> next = [.. messages, new LlmMessage { Role = "user", Content = userText }];
        var reply = await SampleReply(WithLengthReminder(next), ct: ct);
        next.Add(new LlmMessage { Role = "assistant", Content = reply });
        return (reply, next);
    }

    /// <summary>
    /// Stream a DM reply chunk by chunk (SSE). Calls onChunk(text) per delta,
    /// then resolves with the full reply. Throws if the stream fails or is empty.
    /// </summary>
    public async Task<(string Reply, List<LlmMessage> Messages)> StreamReply(
        List<LlmMessage> messages, string userText, Action<string> onChunk,
        string? model = null, CancellationToken ct = default)
    {
        EnsureConfigured();
        List<LlmMessage> next = [.. messages, new LlmMessage { Role = "user", Content = userText }];
        var payload = new JsonObject
        {
            ["model"] = model ?? config.OmlxModel,
            ["messages"] = MessagesJson(PromptWindow(WithLengthReminder(next))),
            ["stream"] = true,
            ["max_tokens"] = Prompts.DmMaxTokens,
        };
        AddCompletionExtras(payload);

        var request = new HttpRequestMessage(HttpMethod.Post, $"{config.OmlxBaseUrl.TrimEnd('/')}/chat/completions")
        {
            Content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json"),
        };
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("text/event-stream"));

        using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct);
        response.EnsureSuccessStatusCode();

        var reply = "";
        var reasoning = "";
        var truncated = false;
        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using var reader = new StreamReader(stream);
        string? line;
        while ((line = await reader.ReadLineAsync(ct)) is not null)
        {
            if (!line.StartsWith("data: ")) continue;
            var data = line[6..].Trim();
            if (data == "[DONE]") break;
            using var doc = JsonDocument.Parse(data);
            var choices = doc.RootElement.TryGetProperty("choices", out var ch) && ch.ValueKind == JsonValueKind.Array && ch.GetArrayLength() > 0
                ? ch[0] : (JsonElement?)null;
            if (choices is null) continue;
            if (choices.Value.TryGetProperty("finish_reason", out var f) && f.ValueKind == JsonValueKind.String && f.GetString() == "length")
                truncated = true;
            if (choices.Value.TryGetProperty("delta", out var delta) && delta.ValueKind == JsonValueKind.Object)
            {
                var text = delta.TryGetProperty("content", out var c) && c.ValueKind == JsonValueKind.String ? c.GetString() : null;
                if (!string.IsNullOrEmpty(text))
                {
                    reply += text;
                    onChunk(text);
                }
                if (reply.Length == 0 && delta.TryGetProperty("reasoning_content", out var rc) && rc.ValueKind == JsonValueKind.String)
                    reasoning += rc.GetString();
            }
        }

        // Some reasoning models stream only a trace; use it rather than erroring.
        if (reply.Length == 0 && reasoning.Length > 0)
        {
            reply = reasoning;
            onChunk(reply);
        }
        if (reply.Length == 0) throw new InvalidOperationException("oMLX returned an empty stream.");
        if (truncated) reply = TrimToSentence(reply);

        next.Add(new LlmMessage { Role = "assistant", Content = reply });
        return (reply, next);
    }

    private static JsonArray MessagesJson(List<LlmMessage> messages)
    {
        var arr = new JsonArray();
        foreach (var m in messages)
        {
            arr.Add(new JsonObject { ["role"] = m.Role, ["content"] = m.Content });
        }
        return arr;
    }

    // -- pure prompt shaping (parity with dm.ts) -------------------------------

    /// <summary>Small models drift: re-state the length rule next to the player's latest line.</summary>
    public const string LengthReminder =
        "\n\n[Style reminder: reply in under 70 words, at most 3 short paragraphs, plain text. Describe one beat, then stop and let the player act.]";

    public static List<LlmMessage> WithLengthReminder(List<LlmMessage> messages)
    {
        List<LlmMessage> output = [.. messages];
        for (var i = output.Count - 1; i >= 0; i--)
        {
            if (output[i].Role == "user")
            {
                output[i] = new LlmMessage { Role = "user", Content = output[i].Content + LengthReminder };
                break;
            }
        }
        return output;
    }

    /// <summary>
    /// If a reply was cut off by the token cap, drop the dangling fragment so
    /// the text ends on a finished sentence (TS regex: last .!?… plus trailing
    /// closers, kept when it covers ≥40% of the text).
    /// </summary>
    public static string TrimToSentence(string text)
    {
        var t = text.TrimEnd();
        var match = System.Text.RegularExpressions.Regex.Match(t, @"^[\s\S]*[.!?…][""''”’)\]]*");
        if (match.Success && match.Length >= t.Length * 0.4) return match.Value;
        return t;
    }

    /// <summary>
    /// A byte-level tokenizer needs at most one token per UTF-8 byte. Window
    /// only the outbound request — the save retains the entire story.
    /// </summary>
    public static List<LlmMessage> PromptWindow(List<LlmMessage> messages, int replyTokens = Prompts.DmMaxTokens)
    {
        var remaining = 30_000 - 1024 - replyTokens;
        static int Cost(LlmMessage m) => Encoding.UTF8.GetByteCount(m.Content) + 32;
        if (messages.Sum(Cost) <= remaining) return messages;

        LlmMessage Fit(LlmMessage m, int limit)
        {
            if (Cost(m) <= limit) return m;
            var bytes = Encoding.UTF8.GetBytes(m.Content);
            var half = Math.Max(0, (limit - 48) / 2);
            var left = half;
            var right = bytes.Length - half;
            while (left >= 0 && (bytes[left] & 0xc0) == 0x80) left--;
            while (right < bytes.Length && (bytes[right] & 0xc0) == 0x80) right++;
            var head = Encoding.UTF8.GetString(bytes, 0, Math.Max(0, left));
            var tail = right < bytes.Length ? Encoding.UTF8.GetString(bytes, right, bytes.Length - right) : "";
            return new LlmMessage { Role = m.Role, Content = $"{head}\n[…]\n{tail}" };
        }

        var prefix = new List<LlmMessage>();
        if (messages.Count > 0 && messages[0].Role == "system")
        {
            var system = Fit(messages[0], remaining / 2);
            prefix.Add(system);
            remaining -= Cost(system);
        }
        var latest = Fit(messages[^1], remaining);
        remaining -= Cost(latest);

        // Retain the adventure premise (user+assistant opening) when it fits.
        var first = prefix.Count;
        if (messages.Count >= first + 2
            && messages[first].Role == "user" && messages[first + 1].Role == "assistant"
            && Cost(messages[first]) + Cost(messages[first + 1]) <= remaining / 2)
        {
            prefix.Add(messages[first]);
            prefix.Add(messages[first + 1]);
            remaining -= Cost(messages[first]) + Cost(messages[first + 1]);
            first += 2;
        }

        var start = messages.Count - 1;
        while (start >= first + 2)
        {
            var user = messages[start - 2];
            var reply = messages[start - 1];
            if (user.Role != "user" || reply.Role != "assistant" || Cost(user) + Cost(reply) > remaining) break;
            remaining -= Cost(user) + Cost(reply);
            start -= 2;
        }

        var result = new List<LlmMessage>(prefix);
        for (var i = start; i < messages.Count - 1; i++) result.Add(messages[i]);
        result.Add(latest);
        return result;
    }
}
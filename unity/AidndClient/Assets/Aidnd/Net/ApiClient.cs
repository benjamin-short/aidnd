using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Aidnd.Client.Net;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;
using UnityEngine;

namespace Aidnd.Client
{
    /// <summary>Server error carrying the API's own error message.</summary>
    public class ApiException : Exception
    {
        public int Status;
        public ApiException(int status, string message) : base(message) { Status = status; }
    }

    /// <summary>HTTP client for the aidnd server. The server is authoritative:
    /// every gameplay mutation goes through /api/*, exactly like the web client.</summary>
    public sealed partial class ApiClient : IDisposable
    {
        /// <summary>Default matches the local Node dev server (contract §4.2).</summary>
        public const string DefaultBaseUrl = "http://127.0.0.1:8787";

        public string BaseUrl { get; }

        private static readonly HttpClient Http = CreateHttp();
        private string _token;
        private string _tokenKey = "aidnd_token";
        private static int _mainThreadId = -1;

        /// <summary>Bearer token. PlayerPrefs is main-thread-only, so the
        /// constructor (created on Awake) loads it eagerly and the setter only
        /// persists when called from that thread.</summary>
        public string Token
        {
            get => _token ?? "";
            set
            {
                _token = value ?? "";
                if (Thread.CurrentThread.ManagedThreadId == _mainThreadId) Persist();
                else MainThread.Enqueue(Persist); // keep PlayerPrefs main-thread-only
            }
        }

        private void Persist()
        {
            if (string.IsNullOrEmpty(_token)) PlayerPrefs.DeleteKey(_tokenKey);
            else PlayerPrefs.SetString(_tokenKey, _token);
        }

        public UserView User { get; set; }

        private static HttpClient CreateHttp()
        {
            var http = new HttpClient { Timeout = TimeSpan.FromSeconds(120) };
            http.DefaultRequestHeaders.Accept.ParseAdd("application/json");
            return http;
        }

        public ApiClient(string baseUrl = null, string tokenKey = "aidnd_token")
        {
            BaseUrl = (baseUrl ?? DefaultBaseUrl).TrimEnd('/');
            _tokenKey = string.IsNullOrEmpty(tokenKey) ? "aidnd_token" : tokenKey;
            // Constructed on the main thread (PlayController.Awake) — safe to
            // read PlayerPrefs here and remember the thread for later.
            if (_mainThreadId < 0) _mainThreadId = Thread.CurrentThread.ManagedThreadId;
            _token = PlayerPrefs.GetString(_tokenKey, "");
        }

        private static readonly JsonSerializerSettings JsonOpts = new()
        {
            NullValueHandling = NullValueHandling.Ignore,
        };

        private HttpRequestMessage Build(HttpMethod method, string path, string body)
        {
            var request = new HttpRequestMessage(method, BaseUrl + path);
            if (!string.IsNullOrEmpty(Token))
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", Token);
            if (body != null)
                request.Content = new StringContent(body, Encoding.UTF8, "application/json");
            return request;
        }

        /// <summary>Request + deserialize. Throws ApiException with the server's
        /// error message on non-2xx (the web client's request() semantics).</summary>
        public async Task<T> Request<T>(HttpMethod method, string path, object body = null,
            CancellationToken ct = default)
        {
            string json = body == null ? null
                : (body is string s ? s : JsonConvert.SerializeObject(body, JsonOpts));
            using var request = Build(method, path, json);
            using var response = await Http.SendAsync(request, ct).ConfigureAwait(false);
            string text = await response.Content.ReadAsStringAsync().ConfigureAwait(false);
            if (!response.IsSuccessStatusCode)
                throw new ApiException((int)response.StatusCode, ExtractError((int)response.StatusCode, text));
            if (typeof(T) == typeof(string)) return (T)(object)text;
            return JsonConvert.DeserializeObject<T>(text, JsonOpts);
        }

        private static string ExtractError(int status, string text)
        {
            try
            {
                var obj = JObject.Parse(text);
                if (obj["error"]?.Type == JTokenType.String) return obj["error"].Value<string>();
            }
            catch (JsonException) { /* not JSON — fall through */ }
            return string.IsNullOrEmpty(text) ? $"Request failed ({status})" : text;
        }

        public Task<T> Get<T>(string path, CancellationToken ct = default) =>
            Request<T>(HttpMethod.Get, path, null, ct);

        public Task<T> Post<T>(string path, object body = null, CancellationToken ct = default) =>
            Request<T>(HttpMethod.Post, path, body, ct);

        public Task<T> Put<T>(string path, object body = null, CancellationToken ct = default) =>
            Request<T>(HttpMethod.Put, path, body, ct);

        public Task<T> Delete<T>(string path, CancellationToken ct = default) =>
            Request<T>(HttpMethod.Delete, path, null, ct);

        public void Dispose() { /* shared HttpClient — nothing per-instance */ }
    }

    /// <summary>Marshal background continuations back to Unity's main thread.
    /// HttpClient awaits resume on thread-pool threads; every MonoBehaviour touch
    /// must happen here, drained once per frame.</summary>
    public static class MainThread
    {
        private static readonly ConcurrentQueue<Action> Queue = new();

        public static void Enqueue(Action action) => Queue.Enqueue(action);

        public static void Drain()
        {
            while (Queue.TryDequeue(out var action))
            {
                try { action(); }
                catch (Exception e) { Debug.LogException(e); }
            }
        }
    }
}
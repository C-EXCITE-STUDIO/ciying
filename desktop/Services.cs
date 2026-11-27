using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Windows.Media.SpeechSynthesis;

internal static class CaseStorage
{
    internal const int MaximumFileBytes = 17 * 1024 * 1024;
    internal static readonly string Folder = SelectFolder();
    private static readonly object CatalogLock = new object();
    private static Dictionary<string, CatalogItem> index = new Dictionary<string, CatalogItem>(StringComparer.OrdinalIgnoreCase);

    private sealed class CatalogItem
    {
        public string id { get; set; }
        public string name { get; set; }
        public string sourceId { get; set; }
        public string sourceDate { get; set; }
        public string grammar { get; set; }
        public int wordCount { get; set; }
        public bool reviewed { get; set; }
        public string reviewNote { get; set; }
        internal long Bytes;
        internal DateTime Modified;
    }

    private static string SelectFolder()
    {
        string requested = Environment.GetEnvironmentVariable("CIYING_CASE_DIR");
        if (!String.IsNullOrWhiteSpace(requested) && Path.IsPathRooted(requested) && Directory.Exists(Path.GetPathRoot(requested)))
            return Path.GetFullPath(requested);
        if (Directory.Exists(@"E:\"))
            return @"E:\詞映\案例";
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "詞映", "案例");
    }

    internal static string Prepare()
    {
        try { return Directory.CreateDirectory(Folder).FullName; }
        catch (IOException) { return Path.GetPathRoot(Folder); }
        catch (UnauthorizedAccessException) { return Path.GetPathRoot(Folder); }
    }

    internal static object[] Catalog()
    {
        lock (CatalogLock)
        {
            if (!Directory.Exists(Folder)) return new object[0];
            var files = new DirectoryInfo(Folder).GetFiles("*.prompt-map.json");
            var items = new List<CatalogItem>();
            var nextIndex = new Dictionary<string, CatalogItem>(StringComparer.OrdinalIgnoreCase);
            var json = new JavaScriptSerializer { MaxJsonLength = MaximumFileBytes };
            foreach (var file in files.OrderByDescending(item => item.LastWriteTimeUtc))
            {
                try
                {
                    if (file.Length == 0 || file.Length > MaximumFileBytes) continue;
                    CatalogItem item;
                    if (!index.TryGetValue(file.Name, out item) || file.Length != item.Bytes || file.LastWriteTimeUtc != item.Modified)
                        item = ReadSummary(file, json);
                    if (item == null) continue;
                    nextIndex[file.Name] = item;
                    items.Add(item);
                }
                catch (ArgumentException) { }
                catch (InvalidOperationException) { }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            index = nextIndex;
            return items.OrderByDescending(item => item.grammar == "pass" && item.wordCount > 0).Cast<object>().ToArray();
        }
    }

    private static CatalogItem ReadSummary(FileInfo file, JavaScriptSerializer json)
    {
        var value = json.DeserializeObject(File.ReadAllText(file.FullName)) as IDictionary<string, object>;
        if (value == null || !value.ContainsKey("version") || !Equals(value["version"], 1)) return null;
        object name, studyValue, sourceValue, sourceDate, review;
        value.TryGetValue("name", out name);
        value.TryGetValue("study", out studyValue);
        value.TryGetValue("sourceId", out sourceValue);
        value.TryGetValue("sourceDate", out sourceDate);
        value.TryGetValue("localReview", out review);
        var study = studyValue as IDictionary<string, object>;
        object grammar = null, terms = null;
        if (study != null)
        {
            study.TryGetValue("grammar", out grammar);
            study.TryGetValue("words", out terms);
        }
        return new CatalogItem
        {
            id = file.Name,
            name = name as string ?? file.Name,
            sourceId = sourceValue as string,
            sourceDate = sourceDate as string,
            grammar = grammar as string ?? "unreviewed",
            wordCount = terms is object[] ? ((object[])terms).Length : 0,
            reviewed = review is string || study != null,
            reviewNote = review as string,
            Bytes = file.Length,
            Modified = file.LastWriteTimeUtc
        };
    }

    internal static async Task<LocalResponse> ReadCase(string path)
    {
        try
        {
            using (var source = File.OpenRead(path))
            {
                if (source.Length > MaximumFileBytes) return LocalResponse.Error(413, "對照檔超過 17 MB。");
                var copy = new MemoryStream((int)source.Length);
                await source.CopyToAsync(copy);
                copy.Position = 0;
                return new LocalResponse(200, "application/json; charset=utf-8", copy);
            }
        }
        catch (IOException) { return LocalResponse.Error(404, "無法讀取對照檔。請確認檔案仍在原處。"); }
        catch (UnauthorizedAccessException) { return LocalResponse.Error(403, "目前沒有讀取此對照檔的權限。"); }
    }

    internal static Task<LocalResponse> ReadLibraryCase(string id)
    {
        if (!id.EndsWith(".prompt-map.json", StringComparison.OrdinalIgnoreCase) ||
            id.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0)
            return Task.FromResult(LocalResponse.Error(400, "案例檔名無效。"));
        return ReadCase(Path.Combine(Folder, id));
    }
}

internal sealed class LocalResponse
{
    internal readonly int Status;
    internal readonly Stream Body;
    internal readonly string Headers;

    internal LocalResponse(int status, string contentType, Stream body)
    {
        Status = status;
        Body = body;
        Headers = "Content-Type: " + contentType +
            "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff" +
            "\r\nContent-Security-Policy: default-src 'self'; img-src 'self' data:; media-src blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    }

    internal string Reason
    {
        get { return Status < 400 ? "OK" : "Request Failed"; }
    }

    internal static LocalResponse Json(int status, object data)
    {
        string json = new JavaScriptSerializer().Serialize(data);
        return new LocalResponse(status, "application/json; charset=utf-8", new MemoryStream(Encoding.UTF8.GetBytes(json)));
    }

    internal static LocalResponse Error(int status, string message)
    {
        return Json(status, new { error = message });
    }
}

internal sealed class DesktopServices
{
    private const int RequestLimit = 5 * 1024 * 1024;
    private static readonly IDictionary<string, string> Assets = new Dictionary<string, string>
    {
        { "/index.html", "text/html; charset=utf-8" },
        { "/styles.css", "text/css; charset=utf-8" },
        { "/app.js", "text/javascript; charset=utf-8" },
        { "/prompt-review.js", "text/javascript; charset=utf-8" },
        { "/lexicon-data.js", "text/javascript; charset=utf-8" },
        { "/lexicon.js", "text/javascript; charset=utf-8" },
        { "/study.js", "text/javascript; charset=utf-8" },
        { "/demo.webp", "image/webp" }
    };
    private static readonly HttpClient Client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false })
    {
        Timeout = TimeSpan.FromSeconds(75),
        MaxResponseContentBufferSize = 1024 * 1024
    };

    private readonly Uri endpoint;
    private readonly string model = Setting("PROMPT_VISION_MODEL");
    private readonly string key = Setting("PROMPT_VISION_KEY");
    private readonly string configurationError;

    internal DesktopServices()
    {
        string url = Setting("PROMPT_VISION_URL");
        if (url.Length == 0) return;
        Uri candidate;
        if (!Uri.TryCreate(url, UriKind.Absolute, out candidate) ||
            (candidate.Scheme != Uri.UriSchemeHttps && !(candidate.Scheme == Uri.UriSchemeHttp && candidate.IsLoopback)) ||
            candidate.UserInfo.Length != 0 || candidate.Query.Length != 0 || candidate.Fragment.Length != 0)
        {
            configurationError = "視覺模型網址須使用 HTTPS 或本機 HTTP，並且只包含端點路徑。";
            return;
        }
        endpoint = candidate;
    }

    private static string Setting(string name)
    {
        return (Environment.GetEnvironmentVariable(name) ?? "").Trim();
    }

    internal async Task<LocalResponse> Respond(string method, string path, Stream body)
    {
        bool ready = endpoint != null && model.Length != 0;
        if (method == "GET" && path == "/api/config")
            return LocalResponse.Json(200, new { ready, name = model, host = endpoint == null ? "" : endpoint.Authority, error = configurationError, caseDirectory = CaseStorage.Folder });
        if (method == "GET" && path == "/api/library")
            return LocalResponse.Json(200, await Task.Run(() => CaseStorage.Catalog()));
        if (method == "POST" && path == "/api/library/review")
            return LocalResponse.Json(200, await Task.Run(() => LocalStudyReview.Run(CaseStorage.Folder)));
        if (method == "POST" && path == "/api/library/manual-review")
        {
            var revision = ReadJson(body, 128 * 1024);
            return await Task.Run(() => LocalStudyReview.SaveManual(CaseStorage.Folder, revision));
        }
        const string libraryPrefix = "/api/library/";
        if (method == "GET" && path.StartsWith(libraryPrefix, StringComparison.Ordinal))
            return await CaseStorage.ReadLibraryCase(Uri.UnescapeDataString(path.Substring(libraryPrefix.Length)));

        string contentType;
        if (method == "GET" && Assets.TryGetValue(path, out contentType))
            return new LocalResponse(200, contentType, Resources.Open(path.Substring(1)));

        if (method == "POST" && path == "/api/speech")
            return await Speak(ReadJson(body, 4096));
        if (method == "POST" && path == "/api/analyze")
        {
            if (!ready) return LocalResponse.Error(503, configurationError ?? "尚未設定視覺模型。");
            return await Analyze(ReadJson(body, RequestLimit));
        }
        return LocalResponse.Error(404, "找不到這個項目。");
    }

    private static JavaScriptSerializer Serializer()
    {
        return new JavaScriptSerializer { MaxJsonLength = RequestLimit };
    }

    private static IDictionary<string, object> ReadJson(Stream stream, int limit)
    {
        if (stream == null) return null;
        using (var buffer = new MemoryStream())
        {
            var bytes = new byte[16 * 1024];
            int count;
            while ((count = stream.Read(bytes, 0, bytes.Length)) > 0)
            {
                if (buffer.Length + count > limit) return null;
                buffer.Write(bytes, 0, count);
            }
            try { return Serializer().DeserializeObject(Encoding.UTF8.GetString(buffer.ToArray())) as IDictionary<string, object>; }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }
    }

    private static string Text(IDictionary<string, object> value, string name)
    {
        object item;
        return value != null && value.TryGetValue(name, out item) ? item as string : null;
    }

    private static async Task<LocalResponse> Speak(IDictionary<string, object> payload)
    {
        string text = Text(payload, "text");
        if (String.IsNullOrWhiteSpace(text) || text.Length > 400)
            return LocalResponse.Error(400, "請提供有效的英文朗讀片段。");

        try
        {
            var voices = SpeechSynthesizer.AllVoices.Where(v => v.Language.StartsWith("en-", StringComparison.OrdinalIgnoreCase)).ToArray();
            var voice = voices.FirstOrDefault(v => v.Language.Equals("en-US", StringComparison.OrdinalIgnoreCase)) ?? voices.FirstOrDefault();
            if (voice == null) return LocalResponse.Error(503, "目前找不到本機英文語音。請在 Windows 安裝英文語音後再試。");
            using (var synth = new SpeechSynthesizer())
            {
                synth.Voice = voice;
                synth.Options.SpeakingRate = 0.93;
                // The installed Windows metadata is split across WinMD files. Resolve the
                // .NET Framework bridges against the runtime's actual projected interfaces.
                var asTask = typeof(WindowsRuntimeSystemExtensions).GetMethods().Single(method =>
                    method.Name == "AsTask" && method.GetGenericArguments().Length == 1 &&
                    method.GetParameters().Length == 1 &&
                    method.GetParameters()[0].ParameterType.Name == "IAsyncOperation`1");
                var asStream = typeof(WindowsRuntimeStreamExtensions).GetMethods().Single(method =>
                    method.Name == "AsStreamForRead" && method.GetParameters().Length == 1);
                var operation = synth.SynthesizeTextToStreamAsync(text);
                var task = (Task<SpeechSynthesisStream>)asTask.MakeGenericMethod(typeof(SpeechSynthesisStream)).Invoke(null, new object[] { operation });
                using (var audio = await task)
                using (var source = (Stream)asStream.Invoke(null, new object[] { audio.GetInputStreamAt(0) }))
                {
                    var result = new MemoryStream();
                    await source.CopyToAsync(result);
                    result.Position = 0;
                    return new LocalResponse(200, "audio/wav", result);
                }
            }
        }
        catch (Exception)
        {
            return LocalResponse.Error(500, "Windows 英文語音暫時無法合成。請確認本機語音後重試。");
        }
    }

    private async Task<LocalResponse> Analyze(IDictionary<string, object> payload)
    {
        string prompt = Text(payload, "prompt");
        string image = Text(payload, "image");
        if (String.IsNullOrWhiteSpace(prompt) || prompt.Length > 16000 || image == null ||
            !Regex.IsMatch(image, @"\Adata:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}\z"))
            return LocalResponse.Error(400, "請提供有效的圖片及英文提示詞。");

        var json = Serializer();
        string instructions;
        using (var reader = new StreamReader(Resources.Open("vision-instructions.txt"), Encoding.UTF8))
            instructions = reader.ReadToEnd().Trim();
        var messages = new object[]
        {
            new { role = "system", content = instructions },
            new
            {
                role = "user",
                content = new object[]
                {
                    new { type = "text", text = json.Serialize(new { midjourneyPrompt = prompt }) },
                    new { type = "image_url", image_url = new { url = image } }
                }
            }
        };

        try
        {
            using (var request = new HttpRequestMessage(HttpMethod.Post, endpoint))
            {
                request.Content = new StringContent(json.Serialize(new { model, messages }), Encoding.UTF8, "application/json");
                if (key.Length != 0) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
                using (var answer = await Client.SendAsync(request))
                {
                    if (!answer.IsSuccessStatusCode)
                        return LocalResponse.Error(502, "視覺模型回應 HTTP " + (int)answer.StatusCode + "。請核對端點、模型與權限。");
                    return ParseAnalysis(await answer.Content.ReadAsStringAsync());
                }
            }
        }
        catch (TaskCanceledException)
        {
            return LocalResponse.Error(502, "視覺模型回應逾時。可重試或手動標註。");
        }
        catch (HttpRequestException)
        {
            return LocalResponse.Error(502, "無法連線至視覺模型。可重試或手動標註。");
        }
    }

    private static LocalResponse ParseAnalysis(string answer)
    {
        try
        {
            var json = Serializer();
            var envelope = (IDictionary<string, object>)json.DeserializeObject(answer);
            var choices = (object[])envelope["choices"];
            var choice = (IDictionary<string, object>)choices[0];
            var message = (IDictionary<string, object>)choice["message"];
            string content = Regex.Replace(Text(message, "content").Trim(), @"\A```(?:json)?\s*|\s*```\z", "", RegexOptions.IgnoreCase);
            var data = (IDictionary<string, object>)json.DeserializeObject(content);
            var regions = (object[])data["regions"];
            var wholeImage = (object[])data["wholeImage"];
            object study;
            data.TryGetValue("study", out study);
            return LocalResponse.Json(200, new { regions = regions.Take(12).ToArray(), wholeImage = wholeImage.Take(6).ToArray(), study });
        }
        catch (Exception)
        {
            return LocalResponse.Error(502, "模型沒有回傳可讀取的標註。請重試，或改用手動標註。");
        }
    }
}

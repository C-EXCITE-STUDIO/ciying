using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class LocalStudyReview
{
    private static readonly object Gate = new object();
    private static readonly Regex Parameter = new Regex(@"(?:^|\s)(?:--[a-z][\w-]*|-(?:ar|aspect|v|version|s|stylize|c|chaos|seed|sref|q|quality|style|niji|p|no))(?=\s|$)", RegexOptions.IgnoreCase);
    private static readonly Regex Token = new Regex(@"(?<![\w-])[A-Za-z]+(?:[-'’][A-Za-z]+)*(?![\w-])");
    private static readonly Regex EnglishConnectors = new Regex(@"\b(?:a|an|the|with|of|and|in|on|under|across|through|from|while|behind|beside|against|wearing|holding)\b", RegexOptions.IgnoreCase);
    private static readonly Regex Clause = new Regex(@"\b(?:is|are|was|were|sleeps|walks|runs|sits|stands|wears|holds|shows|looks|watches|glows|flies|rises|falls|drifts)\b|^(?:paint|draw|create|show|depict|illustrate|render|photograph)\s", RegexOptions.IgnoreCase);
    private static readonly Regex Unclear = new Regex(@"\b(?:(?:a|an|the)\s+(?:a|an|the)|and\s+and|thethe|(?:she|he|it)\s+(?:are|hold|have|look)|they\s+(?:is|was)|(?:he|she)\s+looking|a flowers|a anime|fight sleek|degragmented)\b|\bdressed in human(?=\s*[,\.])|(?:\.{3,}|…|\b(?:is|are|was|were|with|without|or|of|an|the|because|while)[,.]?)\s*$", RegexOptions.IgnoreCase);

    internal static object Run(string folder)
    {
        lock (Gate)
        {
            int approved = 0, manual = 0, failed = 0;
            if (!Directory.Exists(folder))
                return new { approved, manual, failed };
            var json = new JavaScriptSerializer { MaxJsonLength = CaseStorage.MaximumFileBytes };
            IDictionary<string, string> glossary;
            using (var reader = new StreamReader(Resources.Open("study-review-terms.json"), Encoding.UTF8))
                glossary = json.Deserialize<Dictionary<string, string>>(reader.ReadToEnd());
            var terms = glossary.OrderByDescending(entry => entry.Key.Length).Select(entry =>
                new KeyValuePair<Regex, string>(
                    new Regex(@"(?<![\w-])" + Regex.Escape(entry.Key) + @"(?![\w-])", RegexOptions.IgnoreCase),
                    entry.Value)).ToArray();
            foreach (var path in Directory.EnumerateFiles(folder, "*.prompt-map.json"))
            {
                try
                {
                    if (new FileInfo(path).Length > CaseStorage.MaximumFileBytes) continue;
                    var original = File.ReadAllText(path);
                    var value = json.DeserializeObject(original) as IDictionary<string, object>;
                    if (value == null || !value.ContainsKey("version") || !Equals(value["version"], 1) ||
                        value.ContainsKey("localReview")) continue;
                    object currentStudy;
                    if (value.TryGetValue("study", out currentStudy) && currentStudy != null) continue;
                    object raw;
                    string prompt = value.TryGetValue("prompt", out raw) ? raw as string ?? "" : "";
                    string image = value.TryGetValue("image", out raw) ? raw as string ?? "" : "";
                    var flag = Parameter.Match(prompt);
                    string body = (flag.Success ? prompt.Substring(0, flag.Index) : prompt).Trim();
                    string checkedBody = Regex.Replace(body, @"https?://[^\s<>]+", "", RegexOptions.IgnoreCase);
                    var words = StudyWords(body, terms);
                    int tokenCount = Token.Matches(checkedBody).Count;
                    int asciiLetters = checkedBody.Count(c => char.IsLetter(c) && c < 128);
                    int allLetters = checkedBody.Count(char.IsLetter);
                    bool likelyEnglish = allLetters > 0 && asciiLetters >= allLetters * 0.88 &&
                        (EnglishConnectors.Matches(checkedBody).Count >= 2 || Clause.IsMatch(checkedBody));
                    bool hasForm = tokenCount >= 4 && Clause.IsMatch(checkedBody) ||
                        tokenCount >= 10 && checkedBody.Count(c => c == ',') >= 2 && EnglishConnectors.Matches(checkedBody).Count >= 3;
                    if (image.StartsWith("data:image/", StringComparison.Ordinal) && likelyEnglish &&
                        (hasForm || tokenCount == 3 && Clause.IsMatch(checkedBody)) && !Unclear.IsMatch(checkedBody) && words.Count >= 2)
                    {
                        value["study"] = new { grammar = "pass", note = "通過本機英文規則初審，已有原文詞組與繁中詞義。", words };
                    }
                    else
                    {
                        value["localReview"] = words.Count < 2
                            ? "本機詞表能確認的學習詞組少於兩組。"
                            : "本機規則未能確認英文正文適合作教材。";
                    }
                    Save(path, original, json.Serialize(value));
                    if (value.ContainsKey("localReview")) manual++;
                    else approved++;
                }
                catch (IOException) { failed++; }
                catch (UnauthorizedAccessException) { failed++; }
                catch (ArgumentException) { failed++; }
                catch (InvalidOperationException) { failed++; }
            }
            return new { approved, manual, failed };
        }
    }

    private static List<object> StudyWords(string body, KeyValuePair<Regex, string>[] terms)
    {
        var selected = new List<object>();
        var spans = new List<Match>();
        foreach (var entry in terms)
        {
            var match = entry.Key.Match(body);
            if (!match.Success || spans.Any(other => match.Index < other.Index + other.Length && other.Index < match.Index + match.Length))
                continue;
            var negative = Regex.IsMatch(body.Substring(0, match.Index), @"\b(?:no|without|excluding)\s+(?:[\w-]+\s+){0,2}$", RegexOptions.IgnoreCase);
            if (negative) continue;
            spans.Add(match);
            selected.Add(new
            {
                term = match.Value,
                occurrence = Regex.Matches(body.Substring(0, match.Index), Regex.Escape(match.Value)).Count + 1,
                gloss = entry.Value
            });
            if (selected.Count == 5) break;
        }
        return selected;
    }

    internal static LocalResponse SaveManual(string folder, IDictionary<string, object> payload)
    {
        string id = Field(payload, "id");
        string decision = Field(payload, "grammar");
        string note = (Field(payload, "note") ?? "").Trim();
        if (id == null || !id.EndsWith(".prompt-map.json", StringComparison.OrdinalIgnoreCase) ||
            id.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
            (decision != "pass" && decision != "reject") || note.Length > 220 ||
            (decision == "reject" && note.Length == 0))
            return LocalResponse.Error(400, "請選擇審核結果。排除案例時須填寫原因。");
        lock (Gate)
        {
            try
            {
                string path = Path.Combine(folder, id);
                if (!File.Exists(path)) return LocalResponse.Error(404, "案例已移出，請重新整理。");
                if (new FileInfo(path).Length > CaseStorage.MaximumFileBytes)
                    return LocalResponse.Error(413, "案例超過大小上限。");
                var json = new JavaScriptSerializer { MaxJsonLength = CaseStorage.MaximumFileBytes };
                var original = File.ReadAllText(path);
                var value = json.DeserializeObject(original) as IDictionary<string, object>;
                string prompt = Field(value, "prompt");
                object previous;
                if (prompt == null || !value.ContainsKey("version") || !Equals(value["version"], 1) ||
                    prompt != Field(payload, "prompt") || (value.TryGetValue("study", out previous) && previous != null))
                    return LocalResponse.Error(409, "案例已變更或已有審核結果，請重新整理。");
                var words = new List<object>();
                if (decision == "pass")
                {
                    object raw;
                    var proposed = payload.TryGetValue("words", out raw) ? raw as object[] : null;
                    if (proposed == null || proposed.Length < 2 || proposed.Length > 8)
                        return LocalResponse.Error(400, "通過時須填寫 2 至 8 個學習詞組。");
                    var flag = Parameter.Match(prompt);
                    string body = flag.Success ? prompt.Substring(0, flag.Index) : prompt;
                    var spans = new List<Tuple<int, int>>();
                    foreach (var item in proposed)
                    {
                        var entry = item as IDictionary<string, object>;
                        string term = Field(entry, "term");
                        string gloss = (Field(entry, "gloss") ?? "").Trim();
                        object count;
                        if (String.IsNullOrWhiteSpace(term) || term.Length > 80 || gloss.Length == 0 || gloss.Length > 100 ||
                            !entry.TryGetValue("occurrence", out count) || !(count is int) || (int)count < 1 || (int)count > 100)
                            return LocalResponse.Error(400, "請填寫有效的原文詞組、繁中詞義和出現次序。");
                        int occurrence = (int)count;
                        int offset = 0;
                        for (int i = 0; i < occurrence; i++)
                        {
                            int found = body.IndexOf(term, offset, StringComparison.Ordinal);
                            if (found < 0) return LocalResponse.Error(400, "正文找不到詞組「" + term + "」指定的位置。");
                            offset = found + term.Length;
                        }
                        int start = offset - term.Length;
                        if (spans.Any(span => start < span.Item2 && span.Item1 < offset))
                            return LocalResponse.Error(400, "學習詞組在正文中的位置不可重疊。");
                        spans.Add(Tuple.Create(start, offset));
                        words.Add(new { term, occurrence, gloss });
                    }
                }
                value.Remove("localReview");
                value["study"] = new { grammar = decision, note = note.Length > 0 ? note : "已人工核對英文與詞義。", words };
                Save(path, original, json.Serialize(value));
                return LocalResponse.Json(200, new { grammar = decision });
            }
            catch (IOException) { return LocalResponse.Error(409, "案例未能寫入，請確認檔案未被其他程式佔用。"); }
            catch (UnauthorizedAccessException) { return LocalResponse.Error(403, "目前沒有案例資料夾的寫入權限。"); }
            catch (ArgumentException) { return LocalResponse.Error(400, "案例內容格式無效。"); }
            catch (InvalidOperationException) { return LocalResponse.Error(400, "案例內容格式無效。"); }
        }
    }

    private static string Field(IDictionary<string, object> data, string name)
    {
        object value;
        return data != null && data.TryGetValue(name, out value) ? value as string : null;
    }

    private static void Save(string path, string original, string content)
    {
        if (Encoding.UTF8.GetByteCount(content) > CaseStorage.MaximumFileBytes)
            throw new IOException("Case exceeds size limit");
        string temp = Path.Combine(Path.GetDirectoryName(path), Guid.NewGuid().ToString("N") + ".tmp");
        try
        {
            File.WriteAllText(temp, content, new UTF8Encoding(false));
            if (!String.Equals(original, File.ReadAllText(path), StringComparison.Ordinal))
                throw new IOException("Case changed during review");
            File.Replace(temp, path, null);
        }
        finally
        {
            File.Delete(temp);
        }
    }
}

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

const bindHost = "127.0.0.1";
const port = Number(process.env.PROMPT_MAPPER_PORT || 4077);
const model = process.env.PROMPT_VISION_MODEL?.trim();
const key = process.env.PROMPT_VISION_KEY?.trim();
const allowedHosts = new Set(["127.0.0.1", "localhost"]);
const configuredUrl = process.env.PROMPT_VISION_URL?.trim();
const endpoint = configuredUrl ? new URL(configuredUrl) : null;
if (endpoint && (
  (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && allowedHosts.has(endpoint.hostname))) ||
  endpoint.username || endpoint.password || endpoint.search || endpoint.hash
)) {
  throw new Error("視覺模型網址須使用 HTTPS 或本機 HTTP，並且只包含端點路徑。");
}
const ready = Boolean(endpoint && model);
const limit = 5 * 1024 * 1024;

const instructions = (await readFile(new URL("vision-instructions.txt", import.meta.url), "utf8")).trim();

const assets = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/prompt-review.js", ["prompt-review.js", "text/javascript; charset=utf-8"]],
  ["/lexicon-data.js", ["lexicon-data.js", "text/javascript; charset=utf-8"]],
  ["/lexicon.js", ["lexicon.js", "text/javascript; charset=utf-8"]],
  ["/study.js", ["study.js", "text/javascript; charset=utf-8"]],
  ["/demo.webp", ["demo.webp", "image/webp"]],
  ["/README.md", ["README.md", "text/plain; charset=utf-8"]],
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function requestData(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json") {
    throw new RequestError(415, "需要 JSON 請求。");
  }
  if (Number(req.headers["content-length"]) > limit) throw new RequestError(413, "分析圖片太大。");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= limit) chunks.push(chunk);
  }
  if (size > limit) throw new RequestError(413, "分析圖片太大。");
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RequestError(400, "無法讀取分析資料。");
  }
  if (typeof value?.prompt !== "string" || !value.prompt.trim() || value.prompt.length > 16000 ||
      typeof value.image !== "string" || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value.image)) {
    throw new RequestError(400, "請提供有效的圖片及英文提示詞。");
  }
  return value;
}

async function analyze({ image, prompt }) {
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(key ? { Authorization: "Bearer " + key } : {}),
      },
      signal: AbortSignal.timeout(75000),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: instructions },
          {
            role: "user",
            content: [
              { type: "text", text: JSON.stringify({ midjourneyPrompt: prompt }) },
              { type: "image_url", image_url: { url: image } },
            ],
          },
        ],
      }),
    });
  } catch (error) {
    const detail = error.name === "TimeoutError" ? "視覺模型回應逾時。" : "無法連線至視覺模型。";
    throw new RequestError(502, detail + " 可再試一次或手動標註。");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new RequestError(502, "視覺模型回應 HTTP " + response.status + "。請核對端點、模型與權限。");
  }
  try {
    const answer = await response.json();
    const content = answer.choices[0].message.content.trim();
    const json = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    const data = JSON.parse(json);
    if (!Array.isArray(data?.regions) || !Array.isArray(data.wholeImage)) throw new Error("response shape");
    return { regions: data.regions.slice(0, 12), wholeImage: data.wholeImage.slice(0, 6), study: data.study };
  } catch {
    throw new RequestError(502, "模型沒有回傳可讀取的標註。請重試，或改用手動標註。");
  }
}

const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  const host = req.headers.host;
  if (!host || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
    sendJson(res, 403, { error: "僅允許本機瀏覽器連線。" });
    return;
  }
  try {
    const { pathname } = new URL(req.url, "http://" + host);
    if (req.method === "GET" && pathname === "/api/config") {
      sendJson(res, 200, { ready, ...(ready ? { name: model, host: endpoint.host } : {}) });
    } else if (req.method === "POST" && pathname === "/api/analyze") {
      if (req.headers.origin !== "http://" + host) throw new RequestError(403, "請從詞映頁面送出分析。");
      if (!ready) throw new RequestError(503, "尚未設定視覺模型。");
      sendJson(res, 200, await analyze(await requestData(req)));
    } else if (req.method === "GET" && assets.has(pathname)) {
      const [name, type] = assets.get(pathname);
      const file = await readFile(new URL(name, import.meta.url));
      res.writeHead(200, { "Content-Type": type });
      res.end(file);
    } else {
      sendJson(res, 404, { error: "找不到這個頁面。" });
    }
  } catch (error) {
    if (!res.destroyed) sendJson(res, error.status || 500, { error: error.status ? error.message : "本機服務無法完成此請求。" });
  }
});

server.listen(port, bindHost, () => {
  console.log("詞映 http://" + bindHost + ":" + server.address().port);
  console.log(ready ? "已設定視覺模型 " + model : "視覺模型未設定，示範與手動標註可用。");
});

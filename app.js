"use strict";

const el = (id) => document.getElementById(id);
const picture = el("picture");
const stage = el("stage");
const pictureWell = el("picture-well");
const promptView = el("prompt");
const boxes = el("boxes");
const drawLayer = el("draw-layer");
const preview = el("draw-preview");
const importDialog = el("import-dialog");
const importForm = el("import-form");
const annotationDialog = el("annotation-dialog");
const imageFile = el("image-file");
const readPrompt = el("read-prompt");
const readRegions = el("read-regions");
const desktop = location.origin === "https://ciying.app.invalid";
const speechEngine = window.speechSynthesis;
const canSpeak = desktop || Boolean(speechEngine && typeof window.SpeechSynthesisUtterance === "function");
const filePattern = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const fileLimit = 12 * 1024 * 1024;
const palette = [
  ["#a7eacb", "#a7eacb40"],
  ["#ffc390", "#ffc39040"],
  ["#c8bcff", "#c8bcff40"],
  ["#f1df82", "#f1df8240"],
  ["#b1d9ff", "#b1d9ff40"],
  ["#f5b7d6", "#f5b7d640"],
];
const promptRoles = {
  subject: "主體／動作", prop: "道具／衣物", environment: "環境",
  localLight: "局部光線", material: "局部材質", visibleText: "可見文字",
  medium: "媒材", lighting: "整體光線", color: "色彩", mood: "氣氛", composition: "構圖"
};
const localPromptRoles = new Set(["subject", "prop", "environment", "localLight", "material", "visibleText"]);
const wholePromptRoles = new Set(["environment", "lighting", "medium", "color", "mood", "composition"]);
const demo = {
  name: "混凝土美術館",
  image: "demo.webp",
  prompt: "A monumental brutalist underground museum, a wide rectangular skylight spilling diffused daylight across raw board-formed concrete, a solitary figure in a burnt-orange coat, and a long shallow pool of still jade water. Quiet, cinematic atmosphere, wide-angle architectural photography --ar 21:9 --style raw",
  regions: [
    { phrase: "a wide rectangular skylight", label: "矩形天窗", boxes: [[365, 123, 750, 224]] },
    { phrase: "a solitary figure in a burnt-orange coat", label: "橙衣人物", boxes: [[392, 574, 431, 810]] },
    { phrase: "a long shallow pool of still jade water", label: "碧色水池", boxes: [[498, 685, 1000, 956]] },
  ],
  wholeImage: [
    { phrase: "Quiet, cinematic atmosphere", label: "全圖氛圍偏安靜，帶有電影感" },
  ],
  study: {
    grammar: "pass",
    note: "場景短語與材質、光線描述清楚。",
    words: [
      { term: "brutalist", occurrence: 1, gloss: "粗獷主義風格的" },
      { term: "skylight", occurrence: 1, gloss: "天窗" },
      { term: "board-formed concrete", occurrence: 1, gloss: "留有木模板紋理的混凝土" },
      { term: "solitary", occurrence: 1, gloss: "獨自的" },
      { term: "shallow", occurrence: 1, gloss: "淺的" },
    ],
  },
};

let project;
let selected = null;
let hovered = null;
let focused = null;
let drawing = null;
let drag = null;
let busy = false;
let model = { ready: false };
let targets = [];
let speechRun = null;

function textNode(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function setTone(node, color) {
  const [tone, wash] = palette[color];
  node.style.setProperty("--tone", tone);
  node.style.setProperty("--wash", wash);
}

function note(value) {
  el("status").textContent = value;
}

function setError(id, value = "") {
  const field = el(id);
  field.textContent = value;
  field.hidden = !value;
}

function speechStatus(message = "") {
  setError("speech-error", message);
  setError("study-audio-error", message);
}

function setSpeechRun(run) {
  speechRun = run;
  readPrompt.dataset.playing = String(Boolean(run));
  el("read-label").textContent = run ? "停止朗讀" : "朗讀全文";
  el("study-read-prompt").dataset.playing = String(Boolean(run));
  el("study-read-label").textContent = run ? "停止朗讀" : "朗讀卡片";
}

function stopSpeech() {
  if (!speechRun) return;
  const run = speechRun;
  setSpeechRun(null);
  if (desktop) {
    run.request?.abort();
    run.audio?.pause();
    if (run.audioUrl) URL.revokeObjectURL(run.audioUrl);
  } else {
    speechEngine.cancel();
  }
}

function speechError(run, message) {
  if (speechRun !== run) return;
  stopSpeech();
  speechStatus(message || "英文語音播放失敗。請確認本機語音與聲音輸出後再試。");
}

async function playDesktopSpeech(run, text) {
  run.request = new AbortController();
  try {
    const response = await fetch("/api/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
      signal: run.request.signal,
    });
    if (!response.ok) {
      const failure = await response.json();
      speechError(run, failure.error);
      return;
    }
    const wav = await response.blob();
    if (speechRun !== run) return;
    run.audioUrl = URL.createObjectURL(wav);
    run.audio = new Audio(run.audioUrl);
    run.audio.addEventListener("ended", () => {
      if (speechRun !== run) return;
      URL.revokeObjectURL(run.audioUrl);
      run.audio = run.audioUrl = null;
      speakNext(run);
    }, { once: true });
    run.audio.addEventListener("error", () => speechError(run), { once: true });
    await run.audio.play();
  } catch {
    speechError(run);
  }
}

function speakNext(run) {
  const text = run.chunks.shift();
  if (!text) {
    setSpeechRun(null);
    return;
  }
  if (desktop) {
    void playDesktopSpeech(run, text);
    return;
  }

  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.voice = run.voice;
  utterance.lang = run.voice.lang;
  utterance.rate = 0.93;
  run.utterance = utterance;
  utterance.onend = () => {
    if (speechRun === run) speakNext(run);
  };
  const onError = () => speechError(run);
  utterance.onerror = onError;
  try {
    speechEngine.speak(utterance);
  } catch {
    onError();
  }
}

function speak(text, regionStart = null) {
  stopSpeech();
  speechStatus();
  if (!canSpeak) {
    speechStatus("目前的瀏覽器不支援朗讀。請用 Chrome 或 Edge 開啟詞映。");
    return;
  }

  let voice = null;
  if (!desktop) {
    const englishVoices = speechEngine.getVoices().filter((entry) => entry.localService && /^en(?:-|$)/i.test(entry.lang));
    voice = englishVoices.find((entry) => entry.default) ?? englishVoices.find((entry) => /^en-us$/i.test(entry.lang)) ?? englishVoices[0];
    if (!voice) {
      speechStatus("目前找不到本機英文語音。請確認裝置已安裝英文語音，再點一次朗讀。");
      return;
    }
  }

  // Keep long prompts in short utterances, preferring whitespace boundaries.
  const chunks = (text.match(/.{1,180}(?:\s|$)|.{1,180}/gsu) ?? []).filter((chunk) => chunk.trim());
  const run = { voice, chunks, regionStart };
  setSpeechRun(run);
  speakNext(run);
}

function promptEnd(prompt) {
  return PromptReview.bodyEnd(prompt);
}

function findPhrase(prompt, phrase, occurrence) {
  if (typeof phrase !== "string" || !phrase.trim() || phrase.length > 180) return null;
  const content = prompt.slice(0, promptEnd(prompt));
  let offset = -1;
  const number = occurrence ?? 1;
  if (!Number.isInteger(number) || number < 1 || number > 100) return null;
  for (let index = 0; index < number; index += 1) {
    offset = content.indexOf(phrase, index === 0 ? 0 : offset + phrase.length);
    if (offset === -1) return null;
  }
  // Model output must identify a particular occurrence when a phrase repeats.
  if (occurrence == null && content.includes(phrase, offset + phrase.length)) return null;
  return { start: offset, end: offset + phrase.length, occurrence: number };
}

function validBox(box) {
  if (!Array.isArray(box) || box.length !== 4) return false;
  if (!box.every((edge) => Number.isFinite(edge) && edge >= 0 && edge <= 1000)) return false;
  return box[2] - box[0] >= 5 && box[3] - box[1] >= 5;
}

function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

function sameVisualArea(a, b) {
  const shared = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
    Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const area = (box) => (box[2] - box[0]) * (box[3] - box[1]);
  return shared / (area(a) + area(b) - shared) >= 0.82;
}

function isExcludedVisualPhrase(prompt, span, phrase) {
  const before = prompt.slice(0, span.start);
  return /(?:https?:\/\/|www\.)/i.test(phrase) ||
    /(?:https?:\/\/|www\.)\S*$/i.test(before) ||
    /(?:^|[,.;:]\s*|\s)(?:no|without|excluding|not)\s+(?:[\w-]+\s+){0,3}$/i.test(before);
}

function normalizeStudy(prompt, study) {
  if (study?.grammar !== "pass" && study?.grammar !== "reject") return null;
  const note = typeof study.note === "string" ? study.note.trim().slice(0, 220) : "";
  if (study.grammar === "reject") return { grammar: "reject", note, words: [] };
  const words = [];
  for (const entry of Array.isArray(study.words) ? study.words.slice(0, 8) : []) {
    if (typeof entry?.term !== "string" || entry.term.length > 80 ||
        typeof entry.gloss !== "string" || !entry.gloss.trim()) continue;
    const span = findPhrase(prompt, entry.term, entry.occurrence);
    if (!span || words.some((existing) => overlaps(span, existing))) continue;
    words.push({ ...span, term: entry.term, gloss: entry.gloss.trim().slice(0, 100) });
  }
  words.sort((a, b) => a.start - b.start);
  return words.length ? { grammar: "pass", note, words } : null;
}

function normalize(prompt, value) {
  const regions = [];
  const occupied = new Set();
  for (const entry of Array.isArray(value.regions) ? value.regions : []) {
    if (regions.length === palette.length) break;
    if (!entry || typeof entry !== "object") continue;
    const { phrase, occurrence } = entry;
    const span = findPhrase(prompt, phrase, occurrence);
    if (wholePromptRoles.has(entry.role) && !localPromptRoles.has(entry.role)) continue;
    const role = localPromptRoles.has(entry.role) ? entry.role : null;
    if (!span || (role && isExcludedVisualPhrase(prompt, span, phrase)) ||
        regions.some((region) => overlaps(span, region))) continue;
    const valid = [];
    for (const box of Array.isArray(entry.boxes) ? entry.boxes : []) {
      if (valid.length === 3) break;
      if (!validBox(box)) continue;
      if (role && ((box[2] - box[0]) * (box[3] - box[1]) > 850000 ||
          [...regions.flatMap((region) => region.boxes), ...valid].some((other) => sameVisualArea(box, other)))) continue;
      valid.push(box);
    }
    if (!valid.length) continue;
    const available = Number.isInteger(entry.color) && palette[entry.color] && !occupied.has(entry.color);
    const color = available ? entry.color : palette.findIndex((_, i) => !occupied.has(i));
    occupied.add(color);
    const label = typeof entry.label === "string" ? entry.label.trim().slice(0, 28) : "";
    regions.push({ ...span, phrase, color, label: label || phrase.slice(0, 28), boxes: valid, ...(role ? { role } : {}) });
  }
  regions.sort((a, b) => a.start - b.start);

  const wholeImage = [];
  for (const entry of Array.isArray(value.wholeImage) ? value.wholeImage : []) {
    if (wholeImage.length === 3) break;
    if (!entry || typeof entry.label !== "string" || !entry.label.trim()) continue;
    const span = findPhrase(prompt, entry.phrase, entry.occurrence);
    if (!span || regions.some((region) => overlaps(span, region)) || wholeImage.some((item) => overlaps(span, item))) continue;
    const role = wholePromptRoles.has(entry.role) ? entry.role : null;
    if (role && isExcludedVisualPhrase(prompt, span, entry.phrase)) continue;
    wholeImage.push({ ...span, phrase: entry.phrase, label: entry.label.trim().slice(0, 100), ...(role ? { role } : {}) });
  }
  return { regions, wholeImage };
}

function fitPicture() {
  if (!picture.naturalWidth) return;
  const maxHeight = Math.min(452, Math.max(240, window.innerHeight * 0.57));
  const aspect = picture.naturalWidth / picture.naturalHeight;
  stage.style.width = Math.min(pictureWell.clientWidth, maxHeight * aspect) + "px";
}

function setFrameImage(frame, image) {
  frame.style.setProperty("--frame-image", "url(" + JSON.stringify(image) + ")");
}

function useProject(value, fromStudy = false) {
  stopSpeech();
  speechStatus();
  stopDrawing();
  const analysis = normalize(value.prompt, value);
  const study = normalizeStudy(value.prompt, value.study);
  project = { name: value.name, image: value.image, prompt: value.prompt, ...analysis,
    ...(study ? { study } : {}), ...(typeof value.sourceId === "string" ? { sourceId: value.sourceId } : {}),
    ...(typeof value.sourceDate === "string" ? { sourceDate: value.sourceDate } : {}) };
  selected = hovered = focused = null;
  picture.alt = value.image === demo.image ? "混凝土展廳、天窗、橙衣人物與右側水池" : value.name;
  if (picture.getAttribute("src") !== value.image) picture.src = value.image;
  setFrameImage(pictureWell, value.image);
  fitPicture();
  const source = el("project-source");
  source.textContent = value.image === demo.image ? "示範案例 · " + value.name : value.name;
  source.title = source.textContent;
  el("show-boxes").checked = true;
  const grammar = el("project-grammar");
  grammar.hidden = !desktop;
  grammar.dataset.grammar = study?.grammar || "unreviewed";
  grammar.textContent = study
    ? (study.grammar === "pass" ? "語法通過" : "已排除") + (study.note ? " · " + study.note : "")
    : (typeof value.localReview === "string" && value.localReview
      ? "待人工複核 · " + value.localReview.slice(0, 220)
      : "語法待審核");
  render();
  document.dispatchEvent(new CustomEvent("ciying-project-opened", { detail: { fromStudy } }));
}

function updateActive() {
  const active = hovered ?? focused ?? selected;
  for (const { node, start } of targets) {
    node.dataset.active = String(start === active);
    node.dataset.muted = String(active !== null && start !== active);
    node.setAttribute("aria-pressed", String(start === selected));
  }
  el("selection-tools").hidden = selected === null || Boolean(drawing);
}

function connect(node, region) {
  const { start } = region;
  node.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "touch") return;
    hovered = start;
    updateActive();
  });
  node.addEventListener("pointerleave", () => {
    if (hovered === start) hovered = null;
    updateActive();
  });
  node.addEventListener("focus", () => {
    focused = start;
    updateActive();
  });
  node.addEventListener("blur", () => {
    if (focused === start) focused = null;
    updateActive();
  });
  node.addEventListener("click", () => {
    selected = selected === start ? null : start;
    updateActive();
    if (readRegions.checked) speak(region.phrase, start);
    if (selected === null) return;
    const onImage = node.tagName === "BUTTON";
    if (!onImage && boxes.hidden) return;
    const match = targets.find((item) => item.start === start && (item.node.tagName === "BUTTON") !== onImage);
    if (!match) return;
    const bounds = match.node.getBoundingClientRect();
    if (bounds.bottom < 0 || bounds.top > window.innerHeight) {
      match.node.scrollIntoView({ block: "center" });
    }
  });
  if (node.tagName !== "BUTTON") {
    node.addEventListener("keydown", (event) => {
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        node.click();
      }
    });
  }
  if (node.tagName === "BUTTON") node.setAttribute("aria-controls", "prompt");
  else node.setAttribute("aria-controls", "boxes");
  setTone(node, region.color);
  targets.push({ node, start });
}

function placeBox(node, [left, top, right, bottom]) {
  node.style.left = left / 10 + "%";
  node.style.top = top / 10 + "%";
  node.style.width = (right - left) / 10 + "%";
  node.style.height = (bottom - top) / 10 + "%";
}

function pointToPrompt({ start, end }) {
  const walker = document.createTreeWalker(promptView, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  let startFound = false;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const nextOffset = offset + node.length;
    if (!startFound && start < nextOffset) {
      range.setStart(node, start - offset);
      startFound = true;
    }
    if (startFound && end <= nextOffset) {
      range.setEnd(node, end - offset);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      node.parentElement.scrollIntoView({ block: "center", inline: "nearest" });
      return;
    }
    offset = nextOffset;
  }
}

function promptReference(entry) {
  const button = textNode("button", entry.phrase, "structure-phrase");
  button.type = "button";
  button.lang = "en";
  button.title = "在原文中定位";
  button.addEventListener("click", () => pointToPrompt(entry));
  return button;
}

function renderPromptReview(prompt, annotations) {
  const { groups, scores, references, controls, versionLabel, checks, note: technicalNote } =
    PromptReview.inspect(prompt, annotations);
  el("prompt-version").textContent = versionLabel;
  const structure = el("structure-list");
  structure.replaceChildren();
  for (const group of groups.filter(({ evidence }) => evidence.length)) {
    const samples = document.createElement("dd");
    const distinct = group.evidence.filter(({ phrase }) => !group.evidence.some((other) =>
      other.phrase.length > phrase.length &&
      (" " + other.phrase.toLowerCase() + " ").includes(" " + phrase.toLowerCase() + " ")));
    samples.append(...distinct.slice(0, 6).map(promptReference));
    structure.append(textNode("dt", group.label), samples);
  }
  el("structure-empty").hidden = structure.childElementCount !== 0;

  el("prompt-scores").replaceChildren(...scores.map(({ label, points, note, evidence }) => {
    const card = document.createElement("article");
    const heading = document.createElement("div");
    const value = textNode("span", points == null ? "—" : points + " / 5", "review-points");
    value.dataset.scored = String(points != null);
    heading.append(textNode("h4", label), value);
    card.append(heading, textNode("p", note));
    if (evidence.length) {
      const citations = document.createElement("div");
      citations.className = "score-evidence";
      citations.append(...evidence.map(promptReference));
      card.append(citations);
    }
    return card;
  }));
  const scoreCards = el("prompt-scores");
  if (!scores.length) scoreCards.append(textNode("p", "這段原文的英文線索不足，暫無文字初評。", "review-note"));

  const parameterList = el("parameter-list");
  parameterList.replaceChildren(...controls.map(({ flag, argument, label }) => {
    const item = document.createElement("li");
    item.append(textNode("code", [flag, argument].filter(Boolean).join(" ")), label ? "　" + label : "");
    return item;
  }));
  if (references.length) parameterList.append(textNode("li", "正文含 " + references.length + " 條圖片參考連結"));
  if (!parameterList.childElementCount) parameterList.append(textNode("li", "無額外生成參數"));
  const checkList = el("parameter-checks");
  checkList.replaceChildren(...checks.map((message) => textNode("li", message)));
  checkList.hidden = !checks.length;
  el("parameter-note").textContent = technicalNote;
  el("parameter-note").hidden = !technicalNote;
  el("parameter-summary").textContent = checks.length ? checks.length + " 項待確認" : versionLabel;
  el("parameter-summary").dataset.attention = String(checks.length > 0);
}

function render() {
  const { prompt, regions, wholeImage } = project;
  promptView.replaceChildren();
  boxes.replaceChildren();
  targets = [];
  let cursor = 0;

  for (const [index, region] of regions.entries()) {
    const number = String(index + 1).padStart(2, "0");
    const mark = textNode("span", region.phrase, "phrase");
    mark.tabIndex = 0;
    mark.setAttribute("role", "button");
    mark.title = number + " " + (region.role ? promptRoles[region.role] + " · " : "") + region.label;
    connect(mark, region);
    promptView.append(prompt.slice(cursor, region.start), mark);
    cursor = region.end;
    for (const coordinates of region.boxes) {
      const rect = textNode("button", "", "region");
      rect.type = "button";
      rect.setAttribute("aria-label", number + " " + region.label + "，" + region.phrase);
      rect.dataset.tagInside = String(coordinates[1] < 120);
      rect.dataset.tagRight = String(coordinates[0] > 740);
      rect.append(textNode("span", number + " " + region.label, "region-tag"));
      placeBox(rect, coordinates);
      connect(rect, region);
      boxes.append(rect);
    }
  }
  const end = promptEnd(prompt);
  promptView.append(prompt.slice(cursor, end));
  if (end < prompt.length) promptView.append(textNode("span", prompt.slice(end), "parameters"));
  renderPromptReview(prompt, [...regions, ...wholeImage]);

  el("whole-image").hidden = wholeImage.length === 0;
  el("whole-list").replaceChildren(...wholeImage.map((entry) => {
    const item = document.createElement("li");
    const phrase = textNode("strong", entry.phrase);
    phrase.lang = "en";
    item.append(phrase, "　", entry.role ? promptRoles[entry.role] + " · " : "", entry.label);
    return item;
  }));
  el("region-count").textContent = regions.length + " 組標註";
  el("add-annotation").disabled = regions.length >= palette.length;
  el("add-annotation").title = regions.length >= palette.length ? "此版每張圖最多六組標註" : "";
  updateBoxVisibility();
  updateActive();
  document.dispatchEvent(new Event("ciying-prompt-rendered"));
}

function updateBoxVisibility() {
  boxes.hidden = !el("show-boxes").checked;
  if (drawing || !project) return;
  el("picture-note").textContent = project.regions.length
    ? (canSpeak && readRegions.checked
      ? "點選方框或上色詞組，即可查看對應位置並聽英文。"
      : "點選方框或下方的上色詞組，即可查看對應位置。")
    : "可從下方新增標註，將詞組連到圖上的位置。";
}

async function refreshModel() {
  model = { ready: false };
  if (desktop || (location.protocol === "http:" && ["127.0.0.1", "localhost"].includes(location.hostname))) {
    try {
      const res = await fetch("/api/config", { signal: AbortSignal.timeout(2000) });
      if (res.ok) model = await res.json();
    } catch {
      // Opening the prototype directly still allows visual review and manual annotation.
    }
  }
  const configured = "已設定 " + model.name + "（" + model.host + "）";
  el("settings-status").textContent = model.ready ? configured : (model.error || "尚未設定視覺模型。可先使用示範或手動標註。");
  el("case-directory").textContent = model.caseDirectory ? "預設案例資料夾 " + model.caseDirectory : "";
  el("model-dot").dataset.ready = String(model.ready);
  el("import-model").textContent = model.ready
    ? configured + "。按「自動分析」會送出圖片與提示詞。"
    : (desktop ? "目前可手動標註。在分析設定中查看啟用自動分析的方法。" : "目前可手動標註。啟動本機服務並設定視覺模型後，可自動分析。");
  el("analyze").disabled = !model.ready || busy;
}

function setBusy(value) {
  busy = value;
  for (const button of importForm.querySelectorAll("button, input, textarea")) button.disabled = value;
  el("analyze").disabled = value || !model.ready;
  el("analyze").textContent = value ? "處理中…" : "自動分析";
}

function fileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(new Error("無法讀取圖片。")));
    reader.readAsDataURL(file);
  });
}

async function decodePicture(src) {
  const image = new Image();
  image.src = src;
  try {
    await image.decode();
  } catch {
    throw new Error("無法開啟圖片，請使用可正常顯示的 JPG、PNG 或 WebP。");
  }
  return image;
}

function analysisImage(image) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d", { alpha: false });
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

async function submitImport(event) {
  event.preventDefault();
  if (busy) return;
  const file = imageFile.files[0];
  const prompt = el("raw-prompt").value;
  const automatic = event.submitter?.value === "auto";
  setError("import-error");
  if (!file || !prompt.trim()) {
    setError("import-error", "請選擇圖片並貼上英文提示詞。");
    return;
  }
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > fileLimit) {
    setError("import-error", "請使用 12 MB 以內的 JPG、PNG 或 WebP。");
    return;
  }
  setBusy(true);
  try {
    const image = await fileAsDataUrl(file);
    const decoded = await decodePicture(image);
    let result = {};
    if (automatic) {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: analysisImage(decoded), prompt }),
      });
      result = await response.json();
      if (!response.ok) throw new Error(result.error || "分析失敗，請再試一次。");
      result.regions = Array.isArray(result.regions) ? result.regions.filter((entry) => localPromptRoles.has(entry?.role)) : [];
      result.wholeImage = Array.isArray(result.wholeImage) ? result.wholeImage.filter((entry) => wholePromptRoles.has(entry?.role)) : [];
    }
    useProject({ ...result, name: file.name, image, prompt });
    importDialog.close();
    note(automatic
      ? (project.regions.length ? "分析完成。可點選標註核對位置。" : "這次沒有找到可框選的對應。可以手動新增標註。")
      : "已匯入。可以新增標註。");
  } catch (error) {
    setError("import-error", error.message || "匯入失敗，請再試一次。");
  } finally {
    setBusy(false);
  }
}

function startDrawing(region, replace) {
  drawing = { region, replace };
  el("show-boxes").checked = true;
  updateBoxVisibility();
  el("picture-note").textContent = "在圖上拖曳方框，標出「" + region.label + "」。";
  el("cancel-draw").hidden = false;
  drawLayer.hidden = false;
  setTone(preview, region.color);
  updateActive();
  pictureWell.scrollIntoView({ block: "nearest" });
}

function stopDrawing() {
  drawing = drag = null;
  drawLayer.hidden = preview.hidden = el("cancel-draw").hidden = true;
  updateBoxVisibility();
  if (project) updateActive();
}

function pointerLocation(event) {
  const bounds = drawLayer.getBoundingClientRect();
  const relative = (point, start, size) => Math.round(Math.min(1, Math.max(0, (point - start) / size)) * 1000);
  return [relative(event.clientX, bounds.left, bounds.width), relative(event.clientY, bounds.top, bounds.height)];
}

function draggedBox(event) {
  const [x, y] = pointerLocation(event);
  return [Math.min(drag.x, x), Math.min(drag.y, y), Math.max(drag.x, x), Math.max(drag.y, y)];
}

drawLayer.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || drag) return;
  const [x, y] = pointerLocation(event);
  drag = { id: event.pointerId, x, y };
  drawLayer.setPointerCapture(event.pointerId);
  placeBox(preview, [x, y, x, y]);
  preview.hidden = false;
});
drawLayer.addEventListener("pointermove", (event) => {
  if (drag?.id === event.pointerId) placeBox(preview, draggedBox(event));
});
drawLayer.addEventListener("pointercancel", (event) => {
  if (drag?.id !== event.pointerId) return;
  drag = null;
  preview.hidden = true;
});
drawLayer.addEventListener("pointerup", (event) => {
  if (drag?.id !== event.pointerId) return;
  const coordinates = draggedBox(event);
  drag = null;
  preview.hidden = true;
  if (!validBox(coordinates)) {
    el("picture-note").textContent = "方框太小，請再拖曳一次。";
    return;
  }
  const { region, replace } = drawing;
  region.boxes = [coordinates];
  if (!replace) {
    project.regions.push(region);
    project.regions.sort((a, b) => a.start - b.start);
    project.wholeImage = project.wholeImage.filter((entry) => !overlaps(entry, region));
  }
  stopDrawing();
  selected = region.start;
  hovered = focused = null;
  render();
  note(replace ? "已更新方框。" : "已新增標註。");
});

el("add-annotation").addEventListener("click", () => {
  const form = el("annotation-form");
  form.reset();
  const selection = window.getSelection();
  if (selection && promptView.contains(selection.anchorNode) && promptView.contains(selection.focusNode)) {
    el("annotation-phrase").value = selection.toString().trim().slice(0, 180);
  }
  setError("annotation-error");
  annotationDialog.showModal();
});
el("annotation-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const phrase = el("annotation-phrase").value.trim();
  let span = null;
  for (let occurrence = 1; occurrence <= 100; occurrence += 1) {
    const candidate = findPhrase(project.prompt, phrase, occurrence);
    if (!candidate) break;
    if (project.regions.some((region) => overlaps(candidate, region))) continue;
    span = candidate;
    break;
  }
  if (!span) {
    setError("annotation-error", "請貼上前方英文原文中尚未標註的詞組。");
    return;
  }
  const color = palette.findIndex((_, i) => project.regions.every((region) => region.color !== i));
  if (color === -1) return;
  const label = el("annotation-label").value.trim() || phrase.slice(0, 28);
  annotationDialog.close();
  startDrawing({ ...span, phrase, label, color }, false);
});
el("rebox").addEventListener("click", () => {
  const region = project.regions.find((entry) => entry.start === selected);
  if (region) startDrawing(region, true);
});
el("remove").addEventListener("click", () => {
  if (selected !== null && speechRun?.regionStart === selected) stopSpeech();
  project.regions = project.regions.filter((region) => region.start !== selected);
  selected = hovered = focused = null;
  render();
  el("add-annotation").focus();
  note("已刪除標註。");
});
el("cancel-draw").addEventListener("click", () => {
  stopDrawing();
  el("add-annotation").focus();
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && drawing) stopDrawing();
});

function readPromptBody(prompt) {
  if (speechRun) {
    stopSpeech();
    return;
  }
  const text = prompt.slice(0, promptEnd(prompt)).trim();
  if (text) speak(text);
  else setError("speech-error", "這個提示詞只有生成參數，沒有可朗讀的正文。");
}

readPrompt.addEventListener("click", () => readPromptBody(project.prompt));
readRegions.addEventListener("change", () => {
  if (!readRegions.checked && speechRun?.regionStart != null) stopSpeech();
  setError("speech-error");
  updateBoxVisibility();
});
window.addEventListener("pagehide", stopSpeech);

el("copy-prompt").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(project.prompt);
    note("已複製完整英文提示詞。");
  } catch {
    const area = document.createElement("textarea");
    area.value = project.prompt;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    el("copy-prompt").focus();
    note(copied ? "已複製完整英文提示詞。" : "無法存取剪貼簿，可在頁面選取英文原文。");
  }
});

el("export-project").addEventListener("click", () => {
  const payload = { version: 1, ...project };
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = (project.name.replace(/\.[^./\\]+$/, "").replace(/[<>:"/\\|?*]/g, "_") || "詞映") + ".prompt-map.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (!desktop) note("已匯出對照檔。");
});

function validateProject(value) {
  if (value?.version !== 1 || typeof value.prompt !== "string" || !value.prompt.trim() || value.prompt.length > 16000 ||
      typeof value.name !== "string" || typeof value.image !== "string" || (value.image !== demo.image && !filePattern.test(value.image))) {
    throw new Error("請選擇版本相容的詞映對照檔。");
  }
  return value;
}

async function openProject(read) {
  if (busy) return;
  setError("import-error");
  setBusy(true);
  try {
    const text = await read();
    if (text === null) return;
    const value = validateProject(JSON.parse(text));
    await decodePicture(value.image);
    useProject(value);
    importDialog.close();
    note("已開啟對照檔。");
  } catch (error) {
    setError("import-error", error instanceof SyntaxError ? "無法讀取這個對照檔。" : error.message);
  } finally {
    setBusy(false);
  }
}

el("open-project").addEventListener("click", () => {
  if (!desktop) {
    el("project-file").click();
    return;
  }
  void openProject(async () => {
    const response = await fetch("/api/open-project", { method: "POST" });
    if (response.status === 204) return null;
    if (!response.ok) throw new Error((await response.json()).error || "無法開啟對照檔。");
    return response.text();
  });
});
el("project-file").addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (!file) return;
  event.target.value = "";
  void openProject(() => {
    if (file.size > 17 * 1024 * 1024) throw new Error("對照檔超過 17 MB。");
    return file.text();
  });
});

el("open-import").addEventListener("click", () => {
  stopDrawing();
  importForm.reset();
  setError("import-error");
  importDialog.showModal();
  void refreshModel();
});
el("open-settings").addEventListener("click", () => {
  el("settings-dialog").showModal();
  void refreshModel();
});
importDialog.addEventListener("cancel", (event) => {
  if (busy) event.preventDefault();
});
for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}
importForm.addEventListener("submit", submitImport);
el("show-boxes").addEventListener("change", updateBoxVisibility);
picture.addEventListener("load", fitPicture);
new ResizeObserver(fitPicture).observe(pictureWell);
window.addEventListener("resize", fitPicture);

readRegions.disabled = !canSpeak;
if (!canSpeak) readRegions.checked = false;
if (!desktop && canSpeak) speechEngine.getVoices();
el("desktop-model-guide").hidden = !desktop;
el("web-model-guide").hidden = desktop;
useProject(demo);
void refreshModel();

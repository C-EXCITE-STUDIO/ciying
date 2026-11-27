"use strict";

if (desktop) {
  const pageSize = 12;
  const dailyLimit = 10;
  const progressKey = "ciying.study.v1";
  const views = {
    library: el("library-view"),
    study: el("study-view"),
    editor: el("editor-view"),
  };
  const gradeButtons = Array.from(el("study-grades").querySelectorAll("[data-grade]"));
  const thumbnailCache = new Map();
  let catalog = [];
  let filter = "active";
  let libraryPage = 0;
  let activeView;
  let libraryRevision = 0;
  let viewRevision = 0;
  let catalogRequest = null;
  let catalogLoaded = false;
  let reviewBusy = false;
  let reviewResult = "";
  let manualQueue = [];
  let manualIndex = 0;
  let manualRevision = 0;
  let manualCase = null;
  let manualSaving = false;
  const manualDialog = el("manual-review-dialog");
  let deck = readProgress();
  let current = null;
  let revealed = false;
  let studyBookmark = null;

  function readProgress() {
    try {
      const prior = JSON.parse(localStorage.getItem(progressKey));
      if (prior && prior.history && typeof prior.history === "object" &&
          (!prior.session || (Array.isArray(prior.session.pending) && Array.isArray(prior.session.done)))) {
        return prior;
      }
    } catch {
      // An unavailable or corrupt local store starts a new progress record.
    }
    return { history: {}, session: null };
  }

  function storeProgress() {
    try {
      localStorage.setItem(progressKey, JSON.stringify(deck));
    } catch {
      el("study-count").textContent += " · 目前無法儲存進度";
    }
  }

  function dateAfter(days = 0) {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
      .map((part) => String(part).padStart(2, "0")).join("-");
  }

  function caseKey(item) {
    return item.sourceId ? "source:" + item.sourceId : "file:" + item.id;
  }

  function canStudy(item) {
    return item.grammar === "pass" && item.wordCount > 0;
  }

  function caseState(item) {
    if (item.grammar === "reject") return "reject";
    return canStudy(item) ? "ready" : "pending";
  }

  function eligibleByKey() {
    const items = new Map();
    for (const item of catalog) {
      if (canStudy(item) && !items.has(caseKey(item))) items.set(caseKey(item), item);
    }
    return items;
  }

  function showView(name) {
    window.CiyingWords?.dismiss();
    if (activeView !== name) stopSpeech();
    activeView = name;
    viewRevision += 1;
    for (const [view, node] of Object.entries(views)) {
      node.hidden = view !== name;
      el("nav-" + view).setAttribute("aria-current", view === name ? "page" : "false");
    }
    window.scrollTo(0, 0);
  }

  async function fetchCase(id) {
    const response = await fetch("/api/library/" + encodeURIComponent(id));
    if (!response.ok) throw new Error("無法讀取此案例，請重新整理案例庫。");
    return validateProject(await response.json());
  }

  async function getThumbnail(id) {
    if (thumbnailCache.has(id)) return thumbnailCache.get(id);
    const value = await fetchCase(id);
    const source = await decodePicture(value.image);
    const canvas = document.createElement("canvas");
    const size = 320;
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { alpha: false });
    const width = source.naturalWidth;
    const height = source.naturalHeight;
    const backdrop = size / Math.min(width, height) * 1.24;
    const artwork = size / Math.max(width, height);
    context.fillStyle = "#26312a";
    context.fillRect(0, 0, size, size);
    context.filter = "blur(18px) brightness(.74)";
    context.drawImage(source, (size - width * backdrop) / 2, (size - height * backdrop) / 2,
      width * backdrop, height * backdrop);
    context.filter = "none";
    context.drawImage(source, (size - width * artwork) / 2, (size - height * artwork) / 2,
      width * artwork, height * artwork);
    const url = canvas.toDataURL("image/webp", 0.84);
    if (thumbnailCache.size >= 72) thumbnailCache.delete(thumbnailCache.keys().next().value);
    thumbnailCache.set(id, url);
    return url;
  }

  function tileFor(item) {
    const tile = document.createElement("li");
    const button = textNode("button", "", "case-tile");
    button.type = "button";
    const frame = textNode("div", "", "case-thumb");
    const image = document.createElement("img");
    image.alt = "";
    image.hidden = true;
    frame.append(image);
    const meta = textNode("div", "", "case-info");
    const state = caseState(item);
    const status = state === "ready" ? "可學習 · " + item.wordCount + " 詞" : (item.reviewed ? "待人工複核" : "待審核");
    const note = textNode("span", status, "case-status");
    if (item.reviewNote) note.title = item.reviewNote;
    meta.append(textNode("strong", item.name), note);
    tile.dataset.state = state;
    button.append(frame, meta);
    button.addEventListener("click", () => void openEditor(item));
    tile.append(button);
    return { tile, image, frame, item };
  }

  async function fillThumbnails(tiles, revision) {
    for (let i = 0; i < tiles.length && revision === libraryRevision; i += 4) {
      await Promise.all(tiles.slice(i, i + 4).map(async ({ item, image, frame }) => {
        try {
          image.src = await getThumbnail(item.id);
          image.hidden = false;
        } catch {
          frame.textContent = "圖片無法顯示";
        }
      }));
    }
  }

  function renderLibrary() {
    const ready = eligibleByKey().size;
    const visibleCases = catalog.filter((item) => item.grammar !== "reject");
    const pending = visibleCases.filter((item) => !canStudy(item));
    const awaiting = pending.filter((item) => !item.reviewed).length;
    el("library-summary").textContent = visibleCases.length + " 張圖卡 · " + ready + " 張可學習";
    const hint = el("library-review-hint");
    hint.textContent = reviewBusy ? "正在審核英文正文與學習詞組…" : [
      reviewResult,
      awaiting ? awaiting + " 張待審核 · 本機英文規則與詞表" : "",
      pending.length > awaiting ? pending.length - awaiting + " 張待人工複核" : ""
    ].filter(Boolean).join(" · ");
    hint.hidden = !hint.textContent;
    el("batch-review").hidden = !awaiting && !reviewBusy;
    el("batch-review").disabled = reviewBusy;
    el("manual-review").hidden = !visibleCases.some((item) => item.grammar !== "pass");
    el("manual-review").disabled = reviewBusy;
    el("batch-review").disabled = reviewBusy || manualDialog.open;
    el("start-study").disabled = !ready;
    const query = el("library-search").value.trim().toLowerCase();
    const items = visibleCases.filter((item) => {
      const state = caseState(item);
      const status = filter === "active" ? state !== "reject" : state === filter;
      return status && (!query || [item.name, item.id, item.sourceId, item.sourceDate].some(
        (field) => typeof field === "string" && field.toLowerCase().includes(query)));
    });
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    libraryPage = Math.min(libraryPage, pages - 1);
    const start = libraryPage * pageSize;
    const visible = items.slice(start, start + pageSize).map(tileFor);
    el("case-grid").replaceChildren(...visible.map((view) => view.tile));
    el("library-empty").textContent = catalog.length
      ? "這個篩選條件下還沒有案例。"
      : "案例庫還沒有圖片。可以匯入圖文，或把 Codex 建好的對照檔存進案例資料夾。";
    el("library-empty").hidden = visible.length > 0;
    el("library-pages").hidden = pages === 1;
    el("library-page-number").textContent = (libraryPage + 1) + " / " + pages + " 頁";
    el("library-page-input").max = pages;
    el("library-page-input").value = libraryPage + 1;
    el("previous-page").disabled = libraryPage === 0;
    el("next-page").disabled = libraryPage >= pages - 1;
    void fillThumbnails(visible, ++libraryRevision);
  }

  function refreshLibrary(clearThumbnails = false) {
    if (catalogRequest) return catalogRequest;
    el("refresh-library").disabled = true;
    catalogRequest = (async () => {
      try {
        const response = await fetch("/api/library");
        if (!response.ok) throw new Error("無法讀取案例庫。");
        const data = await response.json();
        if (!Array.isArray(data)) throw new Error("案例庫回傳格式有誤。");
        catalog = data;
        catalogLoaded = true;
        if (clearThumbnails) thumbnailCache.clear();
        renderLibrary();
      } catch (error) {
        el("library-summary").textContent = error.message;
      } finally {
        catalogRequest = null;
        el("refresh-library").disabled = false;
      }
    })();
    return catalogRequest;
  }

  async function reviewLibrary() {
    if (reviewBusy || el("batch-review").hidden) return;
    reviewBusy = true;
    reviewResult = "";
    renderLibrary();
    try {
      const answer = await fetch("/api/library/review", { method: "POST" });
      const data = await answer.json();
      if (!answer.ok) throw new Error(data.error || "批量審核失敗。");
      reviewResult = "新增 " + data.approved + " 張可學習" +
        (data.manual ? " · " + data.manual + " 張交人工複核" : "") +
        (data.failed ? " · " + data.failed + " 張未能寫入，可再試一次" : "");
      await refreshLibrary(true);
    } catch (error) {
      reviewResult = error.message;
    } finally {
      reviewBusy = false;
      renderLibrary();
    }
  }

  function manualControls() {
    for (const id of ["manual-review-pass", "manual-review-reject"]) el(id).disabled = manualSaving || !manualCase;
    el("manual-review-next").disabled = manualSaving;
    manualDialog.querySelector("[data-close]").disabled = manualSaving;
  }

  async function showManualCase() {
    const revision = ++manualRevision;
    manualCase = null;
    manualControls();
    setError("manual-review-error");
    el("manual-review-card").hidden = true;
    el("manual-review-next").hidden = manualIndex >= manualQueue.length;
    if (manualIndex >= manualQueue.length) {
      el("manual-review-position").textContent = "本輪已到最後一張。跳過的案例可下次繼續審。";
      return;
    }
    const item = manualQueue[manualIndex];
    el("manual-review-position").textContent = (manualIndex + 1) + " / " + manualQueue.length + " · " + item.name;
    try {
      const value = await fetchCase(item.id);
      if (revision !== manualRevision || !manualDialog.open) return;
      if (value.study) throw new Error("這張案例已有審核結果，可跳到下一張。");
      const analysis = normalize(value.prompt, value);
      const highlights = el("manual-review-prompt");
      highlights.replaceChildren();
      const boxes = el("manual-review-boxes");
      boxes.replaceChildren();
      let cursor = 0;
      for (const region of analysis.regions) {
        const marker = textNode("mark", region.phrase);
        marker.style.background = palette[region.color][0];
        marker.title = region.label;
        highlights.append(value.prompt.slice(cursor, region.start), marker);
        cursor = region.end;
        for (const coords of region.boxes) {
          const box = document.createElement("span");
          box.style.setProperty("--review-color", palette[region.color][0]);
          placeBox(box, coords);
          boxes.append(box);
        }
      }
      highlights.append(value.prompt.slice(cursor, promptEnd(value.prompt)));
      el("manual-review-image").src = value.image;
      const reason = el("manual-review-reason");
      reason.textContent = item.reviewNote || "這張尚未審核。";
      reason.hidden = false;
      el("manual-review-note").value = "";
      el("manual-review-words").value = analysis.regions
        .filter((entry) => entry.phrase.length <= 80 && !/[|\n\r]/.test(entry.phrase + entry.label) && entry.label !== entry.phrase)
        .map((entry) => entry.phrase + " | " + entry.label + (entry.occurrence > 1 ? " | " + entry.occurrence : ""))
        .join("\n");
      manualCase = { item, value };
      el("manual-review-card").hidden = false;
      manualControls();
    } catch (error) {
      if (revision === manualRevision && manualDialog.open) setError("manual-review-error", error.message);
    }
  }

  function openManualReview() {
    if (reviewBusy) return;
    manualQueue = catalog.filter((item) => item.grammar !== "pass" && item.grammar !== "reject")
      .sort((a, b) => Number(Boolean(b.reviewed)) - Number(Boolean(a.reviewed)));
    if (!manualQueue.length) return;
    manualIndex = 0;
    manualDialog.showModal();
    el("batch-review").disabled = true;
    void showManualCase();
  }

  async function saveManualReview(event) {
    event.preventDefault();
    if (!manualCase || manualSaving) return;
    const grammar = event.submitter?.value === "reject" ? "reject" : "pass";
    const { item, value } = manualCase;
    const words = grammar === "reject" ? [] : el("manual-review-words").value.trim().split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => {
        const [term, gloss, occurrence = "1", extra] = line.split("|").map((part) => part.trim());
        return { term, gloss, occurrence: extra === undefined ? Number(occurrence) : 0 };
      });
    setError("manual-review-error");
    manualSaving = true;
    manualControls();
    try {
      const answer = await fetch("/api/library/manual-review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, prompt: value.prompt, grammar, words, note: el("manual-review-note").value })
      });
      const result = await answer.json();
      if (!answer.ok) throw new Error(result.error || "未能儲存審核結果。");
      reviewResult = grammar === "pass" ? "已加入學習" : "已排除案例";
      await refreshLibrary();
      manualIndex++;
      void showManualCase();
    } catch (error) {
      setError("manual-review-error", error.message);
    } finally {
      manualSaving = false;
      manualControls();
    }
  }

  async function openEditor(item) {
    const revision = ++viewRevision;
    try {
      const value = await fetchCase(item.id);
      await decodePicture(value.image);
      if (revision === viewRevision) useProject(value);
    } catch (error) {
      if (revision !== viewRevision) return;
      if (activeView === "library") el("library-summary").textContent = error.message;
      else setError("study-audio-error", error.message);
    }
  }

  function planToday() {
    const day = dateAfter();
    if (deck.session?.day !== day) deck.session = { day, pending: [], done: [] };
    const session = deck.session;
    const eligible = eligibleByKey();
    session.pending = session.pending.filter((key) => eligible.has(key));
    const selected = new Set([...session.pending, ...session.done]);
    const due = [];
    const fresh = [];
    for (const key of eligible.keys()) {
      const record = deck.history[key];
      if (selected.has(key)) continue;
      if (!record) fresh.push(key);
      else if (record.due <= day) due.push(key);
    }
    due.sort((a, b) => deck.history[a].due.localeCompare(deck.history[b].due));
    const available = Math.max(0, dailyLimit - selected.size);
    session.pending.push(...due.concat(fresh).slice(0, available));
    storeProgress();
    return session;
  }

  function updateStudyCount(session) {
    const total = session.done.length + session.pending.length;
    el("study-count").textContent = "已完成 " + session.done.length + " / " + total + " 張 · 每日最多 10 張";
    el("study-progress").max = total || dailyLimit;
    el("study-progress").value = session.done.length;
  }

  function intervalFor(grade, key) {
    const prior = Number(deck.history[key]?.interval) || 0;
    const intervals = {
      again: 0,
      hard: Math.max(1, Math.round(prior * 1.25)),
      good: Math.max(3, prior * 2),
      easy: Math.max(7, Math.round(prior * 2.5)),
    };
    return Math.min(365, intervals[grade]);
  }

  function paintVocabulary(words, answer) {
    el("study-words").replaceChildren(...words.map(({ term, gloss }) => {
      const row = textNode("li", "", "vocab-row");
      const button = textNode("button", term, "vocab-term");
      button.type = "button";
      button.lang = "en";
      button.classList.toggle("lex-ielts", window.CiyingWords?.isIelts(term) || false);
      button.title = "朗讀 " + term;
      button.addEventListener("click", () => speak(term));
      row.append(button);
      const definition = textNode("span", gloss, "vocab-gloss");
      definition.hidden = !answer;
      row.append(definition);
      return row;
    }));
  }

  function showAnswer() {
    if (!current || revealed) return;
    revealed = true;
    paintVocabulary(current.study.words, true);
    el("study-instruction").textContent = "對照詞義與原文，再評估你對這張圖的掌握程度。";
    el("study-flip").hidden = true;
    el("study-answer").hidden = false;
    const paragraph = el("study-prompt");
    paragraph.replaceChildren();
    let position = 0;
    for (const word of current.study.words) {
      paragraph.append(current.value.prompt.slice(position, word.start), textNode("mark", word.term));
      position = word.end;
    }
    paragraph.append(current.value.prompt.slice(position, promptEnd(current.value.prompt)).trimEnd());
    window.CiyingWords?.decorate(paragraph, current.study.words);
    for (const button of gradeButtons) {
      const days = intervalFor(button.dataset.grade, current.key);
      button.querySelector("small").textContent = days ? days + " 天後" : "今天再練";
    }
  }

  async function showNextCard() {
    const session = deck.session;
    const revision = ++viewRevision;
    const items = eligibleByKey();
    stopSpeech();
    speechStatus();
    current = null;
    revealed = false;
    el("study-card").hidden = true;
    el("study-empty").hidden = false;
    while (session.pending.length) {
      const key = session.pending[0];
      const item = items.get(key);
      if (item) {
        el("study-empty").textContent = "正在載入圖卡…";
        try {
          const value = await fetchCase(item.id);
          const study = normalizeStudy(value.prompt, value.study);
          if (study?.grammar !== "pass") throw new Error("詞彙資料未通過檢查。");
          await decodePicture(value.image);
          if (revision !== viewRevision) return;
          current = { key, item, value, study };
          const image = el("study-picture");
          image.src = value.image;
          image.alt = value.name;
          setFrameImage(el("study-picture-frame"), value.image);
          el("study-title").textContent = value.name;
          el("study-instruction").textContent = "看圖回想下方詞組的意思。";
          paintVocabulary(study.words, false);
          el("study-answer").hidden = true;
          el("study-flip").hidden = false;
          el("study-card").hidden = false;
          el("study-empty").hidden = true;
          updateStudyCount(session);
          el("study-flip").focus({ preventScroll: true });
          return;
        } catch {
          if (revision !== viewRevision) return;
        }
      }
      session.pending.shift();
      storeProgress();
    }
    updateStudyCount(session);
    el("study-empty").textContent = session.done.length
      ? "已完成今日 " + session.done.length + " 張圖卡。下次到期的圖卡會再排入複習。"
      : "今天沒有到期或新入庫的可學習圖卡。";
  }

  function rateCard(grade) {
    if (!current || !revealed) return;
    const session = deck.session;
    const key = current.key;
    const days = intervalFor(grade, key);
    deck.history[key] = { due: dateAfter(days), interval: days };
    session.pending.shift();
    if (grade === "again") session.pending.push(key);
    else session.done.push(key);
    updateStudyCount(session);
    storeProgress();
    void showNextCard();
  }

  async function startStudy() {
    const revision = ++viewRevision;
    if (!catalogLoaded || dateAfter() !== deck.session?.day) await refreshLibrary();
    if (revision !== viewRevision) return;
    showView("study");
    planToday();
    void showNextCard();
  }

  function returnToStudy() {
    const bookmark = studyBookmark;
    studyBookmark = null;
    el("return-study").hidden = true;
    if (bookmark && deck.session?.day === dateAfter() && current?.key === bookmark.key) {
      showView("study");
      window.scrollTo(0, bookmark.scroll);
    } else {
      void startStudy();
    }
  }

  el("desktop-nav").hidden = false;
  el("nav-library").addEventListener("click", () => {
    showView("library");
    void refreshLibrary(true);
  });
  el("nav-study").addEventListener("click", returnToStudy);
  el("nav-editor").addEventListener("click", () => showView("editor"));
  el("start-study").addEventListener("click", () => void startStudy());
  el("library-import").addEventListener("click", () => el("open-import").click());
  el("refresh-library").addEventListener("click", () => void refreshLibrary(true));
  el("batch-review").addEventListener("click", () => void reviewLibrary());
  el("manual-review").addEventListener("click", openManualReview);
  el("manual-review-form").addEventListener("submit", (event) => void saveManualReview(event));
  el("manual-review-next").addEventListener("click", () => {
    manualIndex++;
    void showManualCase();
  });
  manualDialog.addEventListener("cancel", (event) => {
    if (manualSaving) event.preventDefault();
  });
  manualDialog.addEventListener("close", () => {
    manualRevision++;
    manualCase = null;
    renderLibrary();
  });
  el("library-search").addEventListener("input", () => { libraryPage = 0; renderLibrary(); });
  function goToLibraryPage(page) {
    libraryPage = page;
    renderLibrary();
    el("library-heading").scrollIntoView();
  }
  el("previous-page").addEventListener("click", () => goToLibraryPage(libraryPage - 1));
  el("next-page").addEventListener("click", () => goToLibraryPage(libraryPage + 1));
  el("library-page-jump").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = el("library-page-input");
    if (input.reportValidity()) goToLibraryPage(input.valueAsNumber - 1);
  });
  for (const button of el("library-filters").querySelectorAll("[data-filter]")) {
    button.addEventListener("click", () => {
      filter = button.dataset.filter;
      libraryPage = 0;
      for (const peer of el("library-filters").querySelectorAll("[data-filter]")) {
        peer.setAttribute("aria-pressed", String(peer === button));
      }
      renderLibrary();
    });
  }
  document.addEventListener("ciying-project-opened", (event) => {
    if (!event.detail?.fromStudy) studyBookmark = null;
    el("return-study").hidden = !studyBookmark;
    showView("editor");
  });
  el("study-flip").addEventListener("click", showAnswer);
  el("study-open-editor").addEventListener("click", () => {
    if (!current) return;
    studyBookmark = { key: current.key, scroll: window.scrollY };
    useProject(current.value, true);
  });
  el("return-study").addEventListener("click", returnToStudy);
  el("study-read-prompt").addEventListener("click", () => {
    if (current) readPromptBody(current.value.prompt);
  });
  for (const button of gradeButtons) button.addEventListener("click", () => rateCard(button.dataset.grade));
  window.addEventListener("keydown", (event) => {
    if (activeView !== "study" || !current || event.repeat || document.querySelector("dialog[open]")) return;
    if (event.code === "Space" && !revealed && event.target.tagName !== "BUTTON") {
      event.preventDefault();
      showAnswer();
    }
    const grade = gradeButtons[Number(event.key) - 1];
    if (revealed && /^[1-4]$/.test(event.key) && grade) rateCard(grade.dataset.grade);
  });
  showView("library");
  void refreshLibrary();
}

"use strict";

{
  const data = window.CiyingLexiconData || { entries: {}, forms: {} };
  const popup = el("lex-popup");
  const lookup = new WeakMap();
  const posNames = { n: "名詞", v: "動詞", a: "形容詞", adj: "形容詞", s: "形容詞", r: "副詞", adv: "副詞",
    prep: "介系詞", conj: "連接詞", pron: "代名詞" };
  let active = null;
  let openTimer;
  let closeTimer;

  function keyOf(value) {
    return value.toLowerCase().replaceAll("’", "'").trim().replace(/\s+/g, " ");
  }

  function entryFor(text) {
    const key = keyOf(text);
    const base = Object.hasOwn(data.forms, key) ? data.forms[key] : key;
    const entry = Object.hasOwn(data.entries, base) ? data.entries[base] : null;
    return { base, entry };
  }

  function titleOfPos(pos) {
    return pos.split(/[./,]/).filter(Boolean).map((part) => posNames[part] || part).join("／");
  }

  function arrangeText(node, context) {
    const source = node.data;
    const words = Array.from(source.matchAll(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g));
    if (!words.length) return;
    const result = document.createDocumentFragment();
    let cursor = 0;
    for (let i = 0; i < words.length; i += 1) {
      const first = words[i];
      const start = first.index;
      let end = start + first[0].length;
      let info = entryFor(first[0]);
      for (let last = Math.min(words.length - 1, i + 4); last > i; last -= 1) {
        const candidateEnd = words[last].index + words[last][0].length;
        const candidate = entryFor(source.slice(start, candidateEnd));
        if ((candidate.entry?.[0] || 0) < 4) continue;
        end = candidateEnd;
        info = candidate;
        i = last;
        break;
      }
      const original = source.slice(start, end);
      const gloss = context.get(keyOf(original));
      if (original.length === 1 && !info.entry && !gloss) continue;
      const mark = textNode("span", original, "lex-word");
      mark.dataset.lex = "";
      mark.classList.toggle("lex-ielts", (info.entry?.[0] || 0) >= 4);
      if (info.entry || gloss) mark.tabIndex = 0;
      lookup.set(mark, { ...info, original, gloss });
      result.append(source.slice(cursor, start), mark);
      cursor = end;
    }
    if (!result.childNodes.length) return;
    result.append(source.slice(cursor));
    node.replaceWith(result);
  }

  function decorate(container, vocabulary = []) {
    const context = new Map(vocabulary.map((word) => [keyOf(word.term), word.gloss]));
    const iterator = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return node.parentElement?.closest(".parameters, .lex-word")
          ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes = [];
    for (let node = iterator.nextNode(); node; node = iterator.nextNode()) nodes.push(node);
    for (const node of nodes) arrangeText(node, context);
  }

  function dismiss() {
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    active?.removeAttribute("aria-describedby");
    active = null;
    popup.hidden = true;
  }

  function show(anchor) {
    const word = lookup.get(anchor);
    if (!word || !anchor.isConnected) return;
    clearTimeout(closeTimer);
    active?.removeAttribute("aria-describedby");
    active = anchor;
    anchor.setAttribute("aria-describedby", "lex-title");
    const [band, pos, ipa, chinese, senses] = word.entry || [0, "", "", "", []];
    el("lex-title").textContent = word.original;
    el("lex-badge").hidden = band < 4;
    el("lex-badge").title = "詞表來源：Immerse Eng Band " + band;
    const lemma = keyOf(word.original) === word.base ? "" : "原形 " + word.base;
    const meta = [ipa, titleOfPos(pos || senses[0]?.[0] || ""), lemma].filter(Boolean).join(" · ");
    el("lex-meta").textContent = meta;
    el("lex-meta").hidden = !meta;
    const meaning = word.gloss || chinese;
    el("lex-meaning").textContent = meaning;
    el("lex-meaning").hidden = !meaning;
    el("lex-senses").replaceChildren(...senses.map(([, definition]) => textNode("li", definition)));
    el("lex-senses").hidden = !senses.length;
    el("lex-missing").hidden = Boolean(meaning || senses.length);
    popup.hidden = false;
    const bounds = anchor.getBoundingClientRect();
    const left = Math.max(9, Math.min(bounds.left, window.innerWidth - popup.offsetWidth - 9));
    const below = bounds.bottom + 8;
    const top = below + popup.offsetHeight <= window.innerHeight - 9
      ? below : Math.max(9, bounds.top - popup.offsetHeight - 8);
    popup.style.left = left + "px";
    popup.style.top = top + "px";
  }

  function wordTarget(target) {
    return target instanceof Element ? target.closest("[data-lex]") : null;
  }

  document.addEventListener("pointerover", (event) => {
    const word = wordTarget(event.target);
    if (popup.contains(event.target)) clearTimeout(closeTimer);
    if (!word || word === wordTarget(event.relatedTarget) || event.pointerType === "touch") return;
    clearTimeout(openTimer);
    clearTimeout(closeTimer);
    if (active && active !== word) dismiss();
    openTimer = setTimeout(() => show(word), 300);
  });
  document.addEventListener("pointerout", (event) => {
    const word = wordTarget(event.target);
    const next = event.relatedTarget;
    if (word && word !== wordTarget(next)) {
      clearTimeout(openTimer);
      if (!popup.contains(next)) closeTimer = setTimeout(dismiss, 155);
    } else if (popup.contains(event.target) && !popup.contains(next) && wordTarget(next) !== active) {
      closeTimer = setTimeout(dismiss, 155);
    }
  });
  document.addEventListener("focusin", (event) => {
    const word = wordTarget(event.target);
    if (word) show(word);
    else if (!popup.contains(event.target)) dismiss();
  });
  document.addEventListener("click", (event) => {
    const word = wordTarget(event.target);
    if (word) show(word);
    else if (!popup.contains(event.target)) dismiss();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && active) dismiss();
  });
  window.addEventListener("scroll", dismiss, { passive: true });
  window.addEventListener("resize", dismiss);
  el("lex-speak").addEventListener("click", () => {
    if (active) speak(lookup.get(active).original);
  });

  function decoratePrompt() {
    dismiss();
    decorate(promptView, project?.study?.words);
  }
  document.addEventListener("ciying-prompt-rendered", decoratePrompt);
  window.CiyingWords = {
    decorate,
    dismiss,
    isIelts: (term) => (entryFor(term).entry?.[0] || 0) >= 4,
  };
  decoratePrompt();
}

"use strict";

const PromptReview = (() => {
  const flagPattern = /"[^"\r\n]*"|“[^”\r\n]*”|(?<!\S)(?:--[a-z][\w-]*|-(?:ar|aspect|v|version|s|stylize|c|chaos|seed|sref|q|quality|style|niji|p|no))(?=\s|$)/gi;
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"“”]+/gi;
  const aliases = { v: "version", aspect: "ar", quality: "q", stylize: "s", chaos: "c", personalize: "p" };
  const parameterLabels = {
    ar: "畫幅比例", s: "風格化強度", raw: "Raw 模式", style: "風格模式",
    sref: "風格參考", sw: "風格參考權重", sv: "風格參考版本", p: "個人化",
    iw: "圖片提示權重", oref: "Omni 參考", ow: "Omni 參考權重",
    cref: "角色參考", cw: "角色參考權重", c: "變化程度", seed: "種子",
    q: "生成品質", no: "排除內容", hd: "高解析度", sd: "標準解析度",
  };
  const roles = [
    ["subject", "主體與動作", /\b(?:(?:vintage|red|young|solitary|wooden|black|white|stray|orange|small|giant|brutalist|underground|mountain|monumental)\s+){0,4}(?:convertibles?|couple|woman|man|person|figure|cyclists?|bicycles?|motorcycles?|cats?|dogs?|fox(?:es)?|birds?|horses?|car|train|boat|ship|house|tower|temple|museum|robot|flowers?)\b(?:\s+(?:(?:walking|driving|sitting|running|standing|flying|sleeping|dancing)\s+(?:together|upright|alone|slowly)|(?:walks?|drives?|sits?|runs?|stands?|flies|sleeps?|dances?)|(?:walking|driving|sitting|running|standing|flying|sleeping|dancing))\b)?/gi],
    ["environment", "場景", /\b(?:(?:coastal|scenic|mountain|rainy|desert|empty|narrow|forest|city|winding|snowy|blue|dramatic|green|Mediterranean|neon-lit|underwater)\s+){0,4}(?:roads?|streets?|alleyways?|lakes?|mountains?|villas?|forests?|beaches?|coastline|seashore|waterfalls?|desert|gardens?|fields?|cypress trees|meadows?|horizons?)\b/gi],
    ["detail", "道具與材質", /\b(?:(?:red|yellow|black|white|wooden|raw|worn|polished|cracked|leather|glass|silver|burnt-orange)\s+){0,3}(?:umbrellas?|coat|jacket|skylight|board-formed concrete|concrete|marble|steel|leather|velvet|linen|porcelain|ceramics?|silk|bronze|weathered wood)\b/gi],
    ["lighting", "光線", /\b(?:(?:warm|cool|soft|harsh|natural|diffused|direct|bright|dappled|ambient|neon|late afternoon|golden hour|studio|low-key|volumetric|rim|side|sunset|window)\s+){0,4}(?:sunlight|daylight|lighting|light|spotlight|backlighting|backlight|shadows?|sunny day)\b|\b(?:golden hour|blue hour|overcast sky|lit from the (?:left|right|side|rear))\b/gi],
    ["composition", "構圖與鏡頭", /\b(?:(?:cinematic|extreme|vertical|horizontal|low-angle|high-angle|full-body|centered|centred|symmetrical|asymmetrical)\s+){0,3}(?:wide shots?|medium shots?|long shots?|close[- ]ups?|overhead shots?|establishing shots?|wide-angle|portraits?|composition|framing)\b|\b(?:vertical|horizontal)\s+\d+:\d+\s+composition\b|\b(?:negative space|rule of thirds|shallow depth of field|bird['’]s[- ]eye view|worm['’]s[- ]eye view|foreground|midground|background|\d{2,3}\s?mm(?:\s+lens)?)\b/gi],
    ["medium", "媒材與風格", /\b(?:(?:realistic|documentary|editorial|architectural|fashion|film|analog|digital|ink|watercolor|watercolour|pencil|oil|gouache|colored pencil)\s+){0,3}(?:photography|photograph|illustration|painting|sketch|render|collage|sculpture|woodcut|print|engraving)\b|\b(?:watercolor|watercolour|gouache|3d render|film noir|brutalism|art deco|pixel art|ukiyo-e)\b/gi],
    ["color", "色彩", /\b(?:monochrom(?:e|atic)|black and white|muted colors|earth tones|jewel tones|pastel palette|teal and orange|burnt orange|jade green|(?:navy|cobalt|deep|pale|golden|emerald|bright|dusty|muted)\s+(?:blue|green|pink|yellow|red|purple)|red|orange|yellow|green|blue|violet|purple|pink|white|black|grey|gray|silver|golden)\b/gi],
    ["mood", "氣氛", /\b(?:quiet, cinematic atmosphere|luxurious summer atmosphere|(?:(?:quiet|dreamlike|dreamy|eerie|serene|calm|playful|gloomy|tense|melancholic|ominous|cinematic|nostalgic|festive|ethereal|solemn|cozy)\s+){1,3}(?:atmosphere|ambience|mood)|serene|melancholic|eerie|nostalgic|playful|dreamlike|ominous)\b/gi],
    ["visibleText", "畫面文字", /"[^"\r\n]{1,140}"|“[^”\r\n]{1,140}”/g],
  ];
  const annotationRoles = { prop: "detail", material: "detail", localLight: "lighting" };

  function flags(prompt) {
    return [...prompt.matchAll(flagPattern)].filter((match) => match[0].startsWith("-"));
  }

  function bodyEnd(prompt) {
    return flags(prompt)[0]?.index ?? prompt.length;
  }

  function technical(prompt, matches, body) {
    const parameters = matches.map((match, index) => {
      const flag = match[0].replace(/^-+/, "").toLowerCase();
      const argument = prompt.slice(match.index + match[0].length, matches[index + 1]?.index).trim();
      return { key: aliases[flag] || flag, flag: match[0], argument };
    });
    const modelFlags = parameters.filter(({ key }) => key === "version" || key === "niji");
    const modelFlag = modelFlags[0];
    const numbers = modelFlags.map(({ argument }) => /^v?\d{1,3}(?:\.\d{1,3})?$/i.test(argument)
      ? Number(argument.replace(/^v/i, "")) : null);
    const versionConflict = modelFlags.some(({ key }, index) => key !== modelFlag.key || numbers[index] !== numbers[0]);
    const version = versionConflict ? null : numbers[0];
    const niji = modelFlag?.key === "niji";
    const versionLabel = versionConflict ? "版本指定衝突" : !modelFlag ? "版本未標明" :
      version == null ? "版本格式待確認" : (niji ? "Niji " : "V") + version;
    const modern = !niji && [6, 6.1, 7, 8.1, 8.2].includes(version);
    const v8 = modern && version >= 8.1;
    const known = modern || (niji && version === 6);
    const checks = [];
    if (versionConflict) checks.push("有不同的版本指定，保留一個版本後再檢查相容性。");
    else if (modelFlag && version == null) checks.push("版本參數需要數字，例如 --v 8.2。");
    const bodyAspect = /\b(?:vertical|horizontal)\s+([1-9]\d{0,3}):([1-9]\d{0,3})\s+(?:composition|framing|format)\b/i.exec(body);
    for (const { key, flag, argument } of parameters) {
      if (key === "ar") {
        const aspect = /^([1-9]\d*):([1-9]\d*)$/.exec(argument);
        if (!aspect) checks.push(flag + " 需要正整數比例，例如 --ar 9:16。");
        else if (bodyAspect && Number(bodyAspect[1]) * Number(aspect[2]) !== Number(bodyAspect[2]) * Number(aspect[1])) {
          checks.push("正文寫的是 " + bodyAspect[1] + ":" + bodyAspect[2] + "，" + flag + " 設的是 " + argument + "。可統一畫幅。");
        }
      } else if (modern && version !== 7 && (key === "oref" || key === "ow")) {
        checks.push(flag + " 適用於 V7。" + (v8 ? " 此版本可使用 Edit Model 參考圖。" : ""));
      } else if (modern && version >= 7 && (key === "cref" || key === "cw")) {
        checks.push(flag + " 是 V6 系列／Niji 6 的角色參考。" + (v8 ? " 此版本可使用 Edit Model 參考圖。" : " V7 使用 Omni Reference。"));
      } else if (v8 && key === "q") {
        checks.push(flag + " 在此版本的官方相容表中未列為支援。");
      }
    }
    if (modern && version >= 7 && /(?:^|[^:])::(?!:)/.test(body.replace(urlPattern, "").replace(/"[^"]*"|“[^”]*”/g, ""))) {
      checks.push("正文中的 :: 加權語法適用於較舊模型，這個版本的官方相容表未列為支援。");
    }
    const note = !modelFlag ? "舊案例的實際生成版本可能由當時的帳戶設定決定，版本相容性待確認。" :
      !known ? "這個版本的完整相容表待確認。" :
        checks.length ? "" : "已檢查畫幅語法及已知的版本差異。";
    const controls = parameters.filter(({ key }) => key !== "version" && key !== "niji").map((parameter) => ({
      ...parameter, label: parameterLabels[parameter.key] || ""
    }));
    return { versionLabel, controls, checks: [...new Set(checks)], note };
  }

  function structure(body, annotations) {
    // Mask reference links without moving the original text offsets.
    const content = body.replace(urlPattern, (url) => " ".repeat(url.length));
    const visibleText = [...content.matchAll(roles.find(([key]) => key === "visibleText")[2])];
    const descriptive = content.replace(roles.find(([key]) => key === "visibleText")[2], (quote) => " ".repeat(quote.length));
    return roles.map(([key, label, pattern]) => {
      const tagged = annotations.filter((entry) => (annotationRoles[entry.role] || entry.role) === key)
        .map(({ start, end, phrase }) => ({ start, end, phrase }));
      const matches = key === "visibleText" ? visibleText : [...descriptive.matchAll(pattern)];
      const evidence = [...tagged];
      for (const match of matches) {
        const entry = { start: match.index, end: match.index + match[0].length, phrase: body.slice(match.index, match.index + match[0].length) };
        const context = body.slice(Math.max(0, entry.start - 55), entry.start);
        if (/\b(?:no|without|excluding|not)\s+(?:[\w'-]+\s+){0,3}$/i.test(context)) continue;
        if (key === "visibleText" && !/\b(?:reads?|readings?|reading|says?|saying|text|lettering|sign|word[s]?|logo|title)\b/i.test(context)) continue;
        if (!evidence.some((item) => item.start < entry.end && entry.start < item.end)) evidence.push(entry);
      }
      const seen = new Set();
      const unique = evidence.sort((a, b) => a.start - b.start).filter(({ phrase }) => {
        const lower = phrase.toLowerCase();
        if (seen.has(lower)) return false;
        seen.add(lower);
        return true;
      });
      return { key, label, evidence: unique };
    });
  }

  function scores(body, groups) {
    const evidenceFor = (key) => groups.find((group) => group.key === key).evidence;
    const subject = evidenceFor("subject")[0];
    const detail = [...evidenceFor("environment"), ...evidenceFor("detail")];
    const lighting = evidenceFor("lighting");
    const framing = evidenceFor("composition");
    const style = evidenceFor("medium");
    const mood = evidenceFor("mood");
    const specificDetails = detail.filter(({ phrase }) => /\s/.test(phrase));
    const lightSource = lighting.find(({ phrase }) => /\b(?:sunlight|daylight|spotlight|window light|sunny day|lit from)\b/i.test(phrase));
    const lightQuality = lighting.find(({ phrase }) => /\b(?:warm|cool|soft|harsh|diffused|dappled|direct|volumetric)\b/i.test(phrase));
    const camera = framing.find(({ phrase }) => /\b(?:shots?|close[- ]ups?|wide-angle|portraits?|overhead|bird['’]s[- ]eye|\d+\s?mm)\b/i.test(phrase));
    const placement = framing.find(({ phrase }) => /\b(?:foreground|midground|background|negative space|rule of thirds|centered|centred|symmetrical)\b/i.test(phrase));
    const atmosphere = mood.some(({ phrase }) => !/^cinematic\b/i.test(phrase));
    const mediumTechnique = style.some(({ phrase }) => /\b(?:documentary|editorial|architectural|film|analog|digital|ink|watercolou?r|pencil|oil|gouache|collage|woodcut|engraving|pixel art)\b/i.test(phrase));
    const plain = body.replace(urlPattern, "").replace(/"[^"]*"|“[^”]*”/g, "");
    const generic = [...plain.matchAll(/\b(?:beautiful|stunning|gorgeous|masterpiece|best quality|high quality|ultra[- ]detailed|cinematic)\b/gi)]
      .reduce((counts, [word]) => counts.set(word.toLowerCase(), (counts.get(word.toLowerCase()) || 0) + 1), new Map());
    const repeated = [...generic].filter(([, count]) => count > 1).map(([word]) => word);
    const score = (label, points, note, evidence = []) => ({ label, points, note, evidence: evidence.slice(0, 3) });
    if (!/\b[a-z]{2,}\b/i.test(plain)) return [];
    return [
      score("主體清晰", subject ? (/\s/.test(subject.phrase) ? 4 : 3) + Number(subject.start <= 60 && /\s/.test(subject.phrase)) : null,
        subject ? "先交代核心人物或物件，再補動作或辨識特徵。" : "本機規則尚未辨識主體，可先找畫面主要人物或物件。", subject ? [subject] : []),
      score("畫面細節", detail.length ? 2 + Math.min(3, specificDetails.length) : null,
        specificDetails.length ? "地點、物件或材質有具體修飾，提供清楚的畫面線索。" : "需要更可控時，可加上關鍵地點、道具或材質。", specificDetails.length ? specificDetails : detail),
      score("光線設計", lighting.length ? 3 + Number(Boolean(lightSource)) + Number(Boolean(lightQuality)) : null,
        lightSource && lightQuality ? "光源與光的質感都能從文字找到。" : "需要控制光線時，可交代光源與方向或質感。", [...new Set([lightSource, lightQuality, ...lighting].filter(Boolean))]),
      score("構圖控制", framing.length ? 3 + Number(Boolean(camera)) + Number(Boolean(placement)) : null,
        camera && placement ? "鏡頭景別和畫面位置都有線索。" : "需要精確取景時，可把景別和主體在畫面的位置一起交代。", [...new Set([camera, placement, ...framing].filter(Boolean))]),
      score("風格與氣氛", style.length || mood.length ? 3 + Number(mediumTechnique) + Number(Boolean(style.length && atmosphere)) : null,
        style.length && atmosphere ? (mediumTechnique ? "原文交代了具體媒材或技法，也有獨立的氣氛描述。" : "已有媒材與氣氛的方向。若想讓風格更穩定，可補上具體技法。") :
          "需要固定風格時，可選一個媒材或具體的氣氛描述。", [...style.slice(0, 2), ...mood]),
      score("表達精簡", groups.some(({ evidence }) => evidence.length) ?
        Math.max(1, 5 - Math.min(2, repeated.length) - Math.min(2, Math.max(0, generic.size - 2))) : null,
        repeated.length ? "可試著只留一處 " + repeated.join("、") + "，把文字留給實際影響畫面的細節。" :
          generic.size > 2 ? "已辨識到多個泛用修飾詞。可用具體場景或形容詞取代其中一部分。" : "在檢查的詞表內，泛用修飾詞較少。"),
    ];
  }

  function inspect(prompt, annotations = []) {
    const matches = flags(prompt);
    const body = prompt.slice(0, matches[0]?.index ?? prompt.length);
    const textGroups = structure(body, []);
    const groups = annotations.some((entry) => entry.role) ? structure(body, annotations) : textGroups;
    const references = [...body.matchAll(urlPattern)].map((match) => match[0]);
    return { groups, scores: scores(body, textGroups), references, ...technical(prompt, matches, body) };
  }

  return { bodyEnd, inspect };
})();

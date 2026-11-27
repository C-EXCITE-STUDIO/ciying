"""Package a local image, prompt, and annotations in a Ciying project."""

import argparse
import base64
import json
import math
import os
import re
import tempfile
from pathlib import Path


IMAGE_LIMIT = 12 * 1024 * 1024
PROJECT_LIMIT = 17 * 1024 * 1024
FLAG = re.compile(
    r"(^|\s)(?:--(?ai:[a-z][\w-]*)|-(?ai:ar|aspect|v|version|s|stylize|c|chaos|"
    r"seed|sref|q|quality|style|niji|p|no))(?=\s|$)"
)


def units(text):
    return len(text.encode("utf-16-le")) // 2


def image_data(path):
    with path.open("rb") as source:
        data = source.read(IMAGE_LIMIT + 1)
    if len(data) > IMAGE_LIMIT:
        raise ValueError("圖片超過 12 MB")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        kind = "png"
    elif data.startswith(b"\xff\xd8\xff"):
        kind = "jpeg"
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        kind = "webp"
    else:
        raise ValueError("圖片必須是 PNG、JPG 或 WebP")
    return f"data:image/{kind};base64,{base64.b64encode(data).decode('ascii')}"


def validate_annotations(prompt, mapping):
    if not isinstance(mapping, dict):
        raise ValueError("標註必須是 JSON 物件")
    flag = FLAG.search(prompt)
    body = prompt[:flag.start() + len(flag[1])] if flag else prompt
    occupied = []
    clean = {}
    for group, limit, label_limit in (("regions", 6, 28), ("wholeImage", 3, 100)):
        entries = mapping.get(group, [])
        if not isinstance(entries, list) or len(entries) > limit:
            raise ValueError(f"{group} 最多可有 {limit} 項")
        clean[group] = []
        for entry in entries:
            if not isinstance(entry, dict):
                raise ValueError(f"{group} 的標註項必須是物件")
            phrase, label = entry.get("phrase"), entry.get("label")
            occurrence = entry.get("occurrence", 1)
            if not isinstance(phrase, str) or not phrase.strip() or units(phrase) > 180:
                raise ValueError("詞組須是 180 字元以內的原文")
            if not isinstance(label, str) or not label.strip() or units(label.strip()) > label_limit:
                raise ValueError(f"{phrase!r} 的標籤缺失或太長")
            matches = list(re.finditer(re.escape(phrase), body))
            if type(occurrence) is not int or not 1 <= occurrence <= min(len(matches), 100):
                raise ValueError(f"找不到詞組 {phrase!r} 的指定出現位置")
            start, end = matches[occurrence - 1].span()
            if any(start < right and left < end for left, right in occupied):
                raise ValueError(f"詞組 {phrase!r} 與已有標註重疊")
            occupied.append((start, end))
            item = {"phrase": phrase, "occurrence": occurrence, "label": label.strip()}
            role = entry.get("role")
            roles = ("subject", "prop", "environment", "localLight", "material", "visibleText") \
                if group == "regions" else ("environment", "lighting", "medium", "color", "mood", "composition")
            if role in roles:
                item["role"] = role
            if group == "regions":
                boxes = entry.get("boxes")
                if not isinstance(boxes, list) or not 1 <= len(boxes) <= 3:
                    raise ValueError(f"{phrase!r} 須有一至三個方框")
                for box in boxes:
                    if not isinstance(box, list) or len(box) != 4 or not all(
                        type(edge) in (int, float) and 0 <= edge <= 1000 and math.isfinite(edge)
                        for edge in box
                    ) or box[2] - box[0] < 5 or box[3] - box[1] < 5:
                        raise ValueError(f"{phrase!r} 的方框座標無效")
                item["boxes"] = boxes
            clean[group].append(item)
    if mapping.get("study") is not None:
        clean["study"] = validate_study(body, mapping["study"])
    return clean


def validate_study(body, study):
    if not isinstance(study, dict) or study.get("grammar") not in ("pass", "reject"):
        raise ValueError("study.grammar 必須是 pass 或 reject")
    grammar = study["grammar"]
    note = study.get("note")
    if not isinstance(note, str) or not note.strip() or units(note.strip()) > 220:
        raise ValueError("請提供簡短的繁中語法審核說明")
    entries = study.get("words", [])
    if not isinstance(entries, list) or (grammar == "pass" and not 1 <= len(entries) <= 8) or (grammar == "reject" and entries):
        raise ValueError("合格案例需有 1 至 8 組詞彙，排除案例的詞彙清單須為空")
    spans = []
    words = []
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("學習詞彙必須是物件")
        term, gloss = entry.get("term"), entry.get("gloss")
        occurrence = entry.get("occurrence", 1)
        if not isinstance(term, str) or not term.strip() or units(term) > 80:
            raise ValueError("學習詞彙須是 80 字元以內的原文")
        if not isinstance(gloss, str) or not gloss.strip() or units(gloss.strip()) > 100:
            raise ValueError(f"{term!r} 需要簡短的繁中詞義")
        matches = list(re.finditer(re.escape(term), body))
        if type(occurrence) is not int or not 1 <= occurrence <= min(len(matches), 100):
            raise ValueError(f"原文中找不到詞彙 {term!r} 的指定位置")
        start, end = matches[occurrence - 1].span()
        if any(start < right and left < end for left, right in spans):
            raise ValueError(f"詞彙 {term!r} 與另一項學習詞彙重疊")
        spans.append((start, end))
        words.append({"term": term, "occurrence": occurrence, "gloss": gloss.strip()})
    return {"grammar": grammar, "note": note.strip(), "words": words}


def publish(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as pending:
        temp = Path(pending.name)
        try:
            pending.write(data)
            pending.close()
            # Publish only a complete file and preserve any existing case.
            if os.name == "nt":
                temp.rename(path)
            else:
                os.link(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--image", required=True, type=Path)
    parser.add_argument("--prompt", required=True, type=Path)
    parser.add_argument("--annotations", type=Path)
    parser.add_argument("--name")
    parser.add_argument("--source-id", help="原始作品的穩定 ID，用於每日學習去重")
    parser.add_argument("--out-dir", required=True, type=Path)
    args = parser.parse_args()
    try:
        prompt = args.prompt.read_bytes().decode("utf-8-sig")
        if not prompt.strip() or units(prompt) > 16000:
            raise ValueError("英文提示詞必須介於 1 與 16,000 字元之間")
        annotations = json.loads(args.annotations.read_text(encoding="utf-8-sig")) if args.annotations else {}
        normalized = validate_annotations(prompt, annotations)
        name = (args.name or args.image.stem).strip() or "詞映案例"
        stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name)[:110].rstrip(". ")
        if not stem or re.fullmatch(r"(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?", stem, re.I):
            stem = "詞映_" + stem
        project = {"version": 1, "name": name, "image": image_data(args.image), "prompt": prompt, **normalized}
        if args.source_id:
            project["sourceId"] = args.source_id
        data = json.dumps(project, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(data) > PROJECT_LIMIT:
            raise ValueError("對照檔超過 17 MB")
        destination = args.out_dir.resolve() / (stem + ".prompt-map.json")
        publish(destination, data)
    except (OSError, ValueError) as error:
        parser.exit(1, f"無法建立詞映對照檔。{error}\n")
    print(destination)


if __name__ == "__main__":
    main()

"""Import locally verifiable Midjourney image-and-prompt pairs into Ciying."""

import argparse
import base64
import hashlib
import json
import re
import sys
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/ciying-prompt-map/scripts"))
from write_case import image_data, publish, units


DATE = re.compile(r"\d{4}-\d{2}-\d{2}\Z")
ID_SUFFIX = re.compile(r"([a-f0-9]{8}-[a-f0-9]{3})$", re.I)
FLAG = re.compile(r"(^|\s)--[a-z][\w-]*(?=\s|$)", re.I | re.ASCII)
SINGLE_DASH_FLAG = re.compile(
    r"(?<!\S)-(?:ar|aspect|v|version|s|stylize|c|chaos|w|weird|q|quality|"
    r"seed|sref|sw|oref|ow|cref|cw|iw|no|p|profile|niji|style|repeat|r|tile|raw)(?=\s|$)",
    re.I,
)
ENGLISH_WORD = re.compile(r"(?<![\w-])[A-Za-z]+(?:[-'’][A-Za-z]+)*(?![\w-])")


def read_json(path):
    return json.loads(path.read_bytes().decode("utf-8-sig"))


def squash(text):
    return " ".join(text.split())


def to_prompt(body, parameters):
    prompt = body.strip()
    parameters = parameters.strip()
    return prompt + " " + parameters if parameters and not prompt.endswith(parameters) else prompt


def prompt_body(prompt):
    flag = FLAG.search(prompt)
    return prompt[:flag.start() + len(flag[1])].strip() if flag else prompt.strip()


def english_prompt_words(prompt):
    body = prompt_body(prompt)
    flag = SINGLE_DASH_FLAG.search(body)
    if flag:
        body = body[:flag.start()]
    body = re.sub(r"(?i)^\s*/imagine(?:\s+prompt:)?\s*", "", body)
    body = re.sub(r"(?i)(?:https?://|www\.)[^\s<>]+", "", body)
    return ENGLISH_WORD.findall(body)


def has_enough_english_words(prompt):
    return len(english_prompt_words(prompt)) >= 2


# Recognize common short prompt labels conservatively. Unknown words and
# words often used as verbs remain available for review.
LABEL_WORDS = set("""
a an the of in on at by with and or for from under over
cat cats kitten kittens dog dogs puppy puppies rabbit rabbits horse horses
boy boys girl girls man men woman women child children people portrait
house houses cottage cabin castle village street town city landscape meadow
mountain mountains snow rain forest woods tree trees flowers flower sun
sunrise sunset moon moonlight night morning dusk twilight sky cloud clouds
red blue green pink black white yellow orange gray grey brown purple golden
style design texture pattern artwork art illustration photography painting
watercolor watercolour gouache acrylic oil ink pastel monochrome digital
cinematic retro vintage modern minimal minimalist abstract surreal
cute happy sad lonely fluffy small large giant ancient futuristic urban
background foreground lighting fog mist shadow shadows light realistic
jellyfish ferris wheel ferris-wheel willow cyberpunk anime manga pixel
robot robots tube hat hats cafe café coffee teapot tennis golf player
ascii logo vector halftone inkwork linocut tartan unicorn apple apples
skull costume window windows character characters surrealism collage
vibrant colors colours vibrant-color pastel-color calm quiet
""".split()) - {"design", "ink", "rain", "light", "shadow", "shadows", "snow", "cloud", "clouds", "oil"}


def is_simple_label_prompt(prompt):
    words = [word.casefold() for word in english_prompt_words(prompt)]
    return 2 <= len(words) <= 5 and all(word in LABEL_WORDS for word in words)


def manifests(root, since=None):
    for day in sorted(root.iterdir()):
        manifest = day / "manifest.json"
        if not DATE.fullmatch(day.name) or (since and day.name < since) or not manifest.is_file():
            continue
        for row in read_json(manifest):
            yield day, row


def capture_manifests(root, since=None):
    for day in sorted(root.iterdir()):
        if not DATE.fullmatch(day.name) or (since and day.name < since):
            continue
        for capture in sorted(day.glob("manifest.capture-*.json")):
            for row in read_json(capture):
                yield day, row


def historical_lists(root, ids):
    for day in sorted(root.iterdir()):
        report = day / "prompts.txt"
        if not DATE.fullmatch(day.name) or not report.is_file():
            continue
        text = report.read_bytes().decode("utf-8-sig").replace("\r\n", "\n")
        blocks = re.split(r"(?m)^\[\d+\][^\n]*$", text)[1:]
        for block in blocks:
            match = re.search(r"(?ms)^Prompt:[ \t]*(.+?)\n文件:[ \t]*([^\n]+)", block)
            if not match:
                continue
            prompt, filename = (part.strip() for part in match.groups())
            prefix = ID_SUFFIX.search(Path(filename).stem)
            job = None
            if prefix:
                options = [item for item in ids if item.startswith(prefix[1].lower())]
                job = options[0] if len(options) == 1 else "historical-" + prefix[1].lower()
            yield day, {"prompt": prompt, "filename": filename, "job_id": job}


def rankings(root):
    for day in sorted(root.iterdir()):
        ranking = day / "aesthetic_ranking.json"
        if not DATE.fullmatch(day.name) or not ranking.is_file():
            continue
        data = read_json(ranking)
        if isinstance(data, list):
            for row in data:
                yield day, row, False
        else:
            for row in data.get("ranking", []):
                # The ranking writer stores prompt[:60]. At the limit, the original length is unknown.
                raw = row.get("prompt") or ""
                yield day, row, len(raw) >= 60


def existing_pairs(folder):
    matches = set()
    for path in folder.glob("*.prompt-map.json"):
        try:
            data = read_json(path)
            uri = data.get("image", "")
            if not uri.startswith("data:image/"):
                continue
            content = base64.b64decode(uri.partition(",")[2], validate=True)
            matches.add((hashlib.sha256(content).hexdigest(), squash(data["prompt"])))
        except (OSError, ValueError, KeyError):
            continue
    return matches


def import_archive(root, out, *, since=None, full_only=False, capture=None):
    out.mkdir(parents=True, exist_ok=True)
    known = existing_pairs(out)
    removed_labels = existing_pairs(out.parent / "已移出_簡短詞組")
    removed_label_texts = {
        tuple(word.casefold() for word in english_prompt_words(prompt))
        for _, prompt in removed_labels
    }
    removed = {
        (digest, squash(prompt_body(prompt)))
        for folder in ("已移出_非英文", "已移出_單詞", "已移出_簡短詞組")
        for digest, prompt in existing_pairs(out.parent / folder)
    }
    counts = Counter()
    seen = set()
    archived_bodies = set()
    if capture:
        if not DATE.fullmatch(capture.parent.name):
            raise ValueError("擷取清單必須位於日期資料夾")
        primary = [(capture.parent, row) for row in read_json(capture)]
    else:
        primary = list(capture_manifests(root, since))
        primary.extend(manifests(root, since))
    ids = {row["job_id"].lower() for _, row in primary if isinstance(row.get("job_id"), str)}

    def add(day, row, source_type):
        counts[source_type + "_rows"] += 1
        filename = row.get("filename")
        raw = row.get("prompt")
        if not filename or Path(filename).name != filename or not raw or not raw.strip():
            counts["insufficient_metadata"] += 1
            return
        image = day / filename
        if source_type == "historical" and not image.is_file():
            prefix = ID_SUFFIX.search(Path(filename).stem)
            if prefix:
                candidates = [path for path in day.iterdir() if path.is_file() and
                              path.suffix.lower() in {".webp", ".jpg", ".jpeg", ".png"} and
                              path.stem.lower().endswith(prefix[1].lower())]
                if candidates and len({hashlib.sha256(path.read_bytes()).digest() for path in candidates}) == 1:
                    image = candidates[0]
                    counts["matched_renamed_picture"] += 1
        if not image.is_file():
            counts["missing_picture"] += 1
            return
        prompt = to_prompt(raw, row.get("full_params") or "")
        if not has_enough_english_words(prompt):
            counts["excluded_short_prompt"] += 1
            return
        label_words = tuple(word.casefold() for word in english_prompt_words(prompt))
        if is_simple_label_prompt(prompt) or label_words in removed_label_texts:
            counts["excluded_simple_label"] += 1
            return
        size = image.stat().st_size
        if not size or size > 12 * 1024 * 1024 or units(prompt) > 16000:
            counts["unsupported_size"] += 1
            return
        try:
            uri = image_data(image)
        except ValueError:
            counts["invalid_picture"] += 1
            return
        digest = hashlib.sha256(base64.b64decode(uri.partition(",")[2])).hexdigest()
        if row.get("image_sha256") and digest != row["image_sha256"]:
            counts["capture_picture_mismatch"] += 1
            return
        key = (digest, squash(prompt))
        body_key = (digest, squash(prompt_body(prompt)))
        if body_key in removed:
            counts["excluded_removed_pair"] += 1
            return
        if key in seen or (source_type != "manifest" and body_key in archived_bodies and not FLAG.search(prompt)):
            counts["duplicates"] += 1
            return
        seen.add(key)
        archived_bodies.add(body_key)
        if key in known:
            counts["preserved_existing"] += 1
            return
        source = row.get("job_id") or "img-" + digest[:16]
        suffix = hashlib.sha256((digest + key[1]).encode("utf-8")).hexdigest()[:12]
        name = squash(prompt_body(prompt))[:88].strip(" ,.:;") or "Midjourney " + day.name
        value = {
            "version": 1, "name": name, "sourceId": source, "sourceDate": day.name,
            "prompt": prompt, "regions": [], "wholeImage": [], "image": uri,
        }
        destination = out / ("MJ-" + day.name + "-" + suffix + ".prompt-map.json")
        try:
            publish(destination, json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        except FileExistsError:
            previous = read_json(destination)
            if previous.get("image") != value["image"] or squash(previous.get("prompt", "")) != key[1]:
                raise
            counts["preserved_existing"] += 1
            known.add(key)
            return
        known.add(key)
        counts["imported_" + source_type] += 1

    for day, row in primary:
        add(day, row, "manifest")
    if not full_only and not capture:
        for day, row in historical_lists(root, ids):
            if not since or day.name >= since:
                add(day, row, "historical")
        for day, row, possibly_truncated in rankings(root):
            if since and day.name < since:
                continue
            if possibly_truncated:
                counts["ranking_previews"] += 1
                continue
            add(day, row, "ranking")
    counts["archive_pairs"] = counts["preserved_existing"] + sum(
        counts["imported_" + source_type] for source_type in ("manifest", "historical", "ranking")
    )
    counts["total_case_files"] = len(list(out.glob("*.prompt-map.json")))
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--archive", type=Path)
    source.add_argument("--capture", type=Path, help="匯入一份篩選前擷取清單")
    parser.add_argument("--out-dir", required=True, type=Path)
    parser.add_argument("--full-only", action="store_true", help="只匯入完整採集清單與主清單")
    parser.add_argument("--recent-days", type=int, help="處理最近幾個本機日期，含今天")
    args = parser.parse_args()
    if args.recent_days is not None and (args.recent_days < 1 or args.capture):
        parser.error("--recent-days 需為正整數，並搭配 --archive 使用")
    since = (date.today() - timedelta(days=args.recent_days - 1)).isoformat() if args.recent_days else None
    counts = import_archive(args.archive, args.out_dir, since=since, full_only=args.full_only, capture=args.capture)
    print(json.dumps(counts, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

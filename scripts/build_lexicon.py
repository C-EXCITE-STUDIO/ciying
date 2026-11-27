"""Build a small offline lexicon from immerse-eng and the local Ciying corpus."""

import argparse
import json
import re
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path

sys.dont_write_bytecode = True
from import_mj_archive import prompt_body, read_json


WORD = re.compile(r"[A-Za-z]+(?:['’\-][A-Za-z]+)*")


def normalized(text):
    return " ".join(text.lower().replace("’", "'").split())


def regular_forms(word):
    # Query these candidates only against the local dictionary.
    if len(word) > 4 and word.endswith("ies"):
        yield word[:-3] + "y"
    if len(word) > 3 and word.endswith("s"):
        yield word[:-1]
        if word.endswith("es"):
            yield word[:-2]
    for ending in ("ing", "ed"):
        if word.endswith(ending) and len(word) > len(ending) + 2:
            stem = word[:-len(ending)]
            yield stem
            yield stem + "e"
            if stem[-1] == stem[-2]:
                yield stem[:-1]


def build(reference, folder):
    foundation = {}
    for row in read_json(reference / "src-tauri/foundation_words.json"):
        key = normalized(row["word"])
        if key not in foundation or foundation[key]["band"] < row["band"]:
            foundation[key] = row
    ipa = read_json(reference / "src-tauri/ipa_dict.json")
    corpus = set()
    for case in folder.glob("*.prompt-map.json"):
        try:
            body = prompt_body(read_json(case)["prompt"])
        except (OSError, ValueError, KeyError):
            continue
        corpus.update(normalized(match.group()) for match in WORD.finditer(body))
    wanted = set(foundation) | {word for word in corpus if len(word) > 1}
    aliases = defaultdict(list)
    db = sqlite3.connect((reference / "wordnet.db").as_uri() + "?mode=ro&immutable=1", uri=True)
    try:
        for form, lemma in db.execute("SELECT form, lemma FROM lemmas ORDER BY form, lemma"):
            if form in wanted and lemma != form:
                aliases[form].append(lemma)
        terms = wanted | {base for variants in aliases.values() for base in variants}
        terms.update(base for word in wanted for base in regular_forms(word))
        glosses = defaultdict(list)
        for word, pos, gloss in db.execute(
                "SELECT word, pos, definition FROM wordnet_synsets ORDER BY word, synset_id"):
            if word in terms and len(glosses[word]) < 2:
                glosses[word].append([pos or "", gloss.strip()[:250]])
    finally:
        db.close()
    entries = {}
    forms = {}
    for word in sorted(wanted):
        candidates = [word, *aliases[word], *regular_forms(word)]
        if word not in foundation:
            tagged = [base for base in aliases[word] if foundation.get(base, {}).get("band", 0) >= 4]
            candidates = tagged + candidates
        base = next((candidate for candidate in candidates if candidate in foundation or glosses.get(candidate)), None)
        if not base:
            if ipa.get(word):
                entries[word] = [0, "", ipa[word], "", []]
            continue
        row = foundation.get(base, {})
        meanings = glosses.get(base, [])
        if row.get("en"):
            meanings = [[row.get("pos", ""), row["en"].strip()]]
        entries[base] = [row.get("band", 0), row.get("pos", ""), ipa.get(base, ""), row.get("cn", ""), meanings]
        if word != base:
            forms[word] = base
    return {"entries": entries, "forms": forms}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--cases", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    payload = build(args.reference.resolve(), args.cases)
    body = json.dumps(payload, ensure_ascii=True, separators=(",", ":"))
    args.output.write_text("globalThis.CiyingLexiconData=" + body + ";\n", encoding="utf-8")
    entries = payload["entries"]
    print(json.dumps({"headwords": len(entries), "forms": len(payload["forms"]),
                      "ielts": sum(record[0] >= 4 for record in entries.values()),
                      "bytes": args.output.stat().st_size}))


if __name__ == "__main__":
    main()

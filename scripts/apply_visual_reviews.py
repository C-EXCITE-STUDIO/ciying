"""驗證逐張看圖的標註提案，保存舊版標註後更新案例。"""

import argparse
import json
from pathlib import Path

from add_case_boxes import replace, validate_annotations


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", required=True, type=Path)
    parser.add_argument("--journal", required=True, type=Path)
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("proposals", nargs="+", type=Path)
    args = parser.parse_args()
    saved = {"updated": 0, "no_match": 0, "invalid": 0, "existing": 0}
    reviewed = set()
    if args.journal.exists():
        reviewed = {json.loads(line)["file"] for line in args.journal.read_text(encoding="utf-8").splitlines() if line.strip()}

    for proposal in args.proposals:
        for line in proposal.read_text(encoding="utf-8-sig").splitlines():
            if not line.strip():
                continue
            entry = json.loads(line)
            name = entry["file"]
            if Path(name).name != name or not name.endswith(".prompt-map.json"):
                raise ValueError(name)
            path = args.cases / name
            original = path.read_bytes()
            case = json.loads(original)
            current = case.get("regions") or []
            if name in reviewed or (case.get("study") or {}).get("grammar") == "reject" or (current and all(region.get("role") for region in current)):
                saved["existing"] += 1
                continue
            try:
                annotations = validate_annotations(case["prompt"], entry)
                regions = annotations["regions"]
                if any(not item.get("role") for item in regions):
                    raise ValueError("局部標註需有語意角色")
                for item in regions:
                    for left, top, right, bottom in item["boxes"]:
                        if (right - left) * (bottom - top) > 850000:
                            raise ValueError("方框超出桌面版允許的面積")
                if not regions and not entry.get("reason"):
                    raise ValueError("無框案例須有看圖判定原因")
            except ValueError as error:
                saved["invalid"] += 1
                print(name, str(error))
                continue

            if args.apply:
                backup = dict(file=name, previousRegions=current,
                              previousWholeImage=case.get("wholeImage") or [],
                              status="updated" if regions else "no_match", reason=entry.get("reason", ""))
                if regions or current or annotations["wholeImage"]:
                    updated = dict(case, **annotations)
                    replace(path, original, updated)
                    if json.loads(path.read_bytes()) != updated:
                        raise RuntimeError(name)
                with args.journal.open("a", encoding="utf-8") as journal:
                    journal.write(json.dumps(backup, ensure_ascii=False) + "\n")
            saved["updated" if regions else "no_match"] += 1
            reviewed.add(name)
    print(json.dumps(saved))


if __name__ == "__main__":
    main()

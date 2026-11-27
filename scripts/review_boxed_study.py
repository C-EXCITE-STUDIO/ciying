"""Prepare study words for cases that already have image regions."""

import argparse
import csv
import json
import re
import sys
import unicodedata
from collections import Counter
from pathlib import Path

sys.dont_write_bytecode = True
from add_case_boxes import PATTERNS, replace
from write_case import FLAG, validate_annotations


# Meanings that can be reused in visual descriptions without picking an unrelated sense.
VISUAL_TERMS = """
wide angle|廣角視角
wide-angle|廣角的
close-up|特寫
close up|特寫
medium shot|中景鏡頭
wide shot|遠景鏡頭
high angle|高角度
low angle|低角度
aerial view|空中俯瞰
depth of field|景深
motion blur|動態模糊
film grain|膠片顆粒
shallow focus|淺景深對焦
golden hour|日出或日落前後的金色時段
negative space|留白空間
studio lighting|棚拍照明
natural lighting|自然光照
cinematic lighting|電影感打光
natural light|自然光
diffused light|漫射光
soft light|柔光
soft lighting|柔和打光
backlighting|逆光
backlit|以逆光照亮的
volumetric lighting|體積光照
volumetric light|體積光
directional lighting|方向性照明
editorial photography|編輯風格攝影
street photography|街頭攝影
product photography|商品攝影
fashion photography|時裝攝影
portrait photography|人像攝影
watercolor|水彩
watercolour|水彩
gouache|不透明水彩
oil painting|油畫
acrylic|壓克力顏料
risograph|孔版印刷
woodcut|木刻版畫
etching|蝕刻版畫
pixel art|像素畫
ink drawing|墨線畫
line art|線描
brushstrokes|筆觸
brush strokes|筆觸
papercut|剪紙
collage|拼貼
sketch|素描
film still|影片劇照
colour palette|配色
color palette|配色
pastels|柔和的粉彩色
monochrome|單色
black and white|黑白
muted colors|低調的色彩
muted colours|低調的色彩
contrasting colors|對比色
glossy|有光澤的
matte|霧面的
grainy|帶有顆粒紋理的
translucent|半透明的
transparent|透明的
reflective|有反射效果的
reflection|倒影或反光
silhouette|剪影
textured|有紋理的
texture|紋理
shadow|陰影
shadows|陰影
gradient|漸層
highlight|高光
highlights|高光
background|背景
foreground|前景
midground|中景
framing|取景
composition|構圖
centered|置中的
centred|置中的
symmetrical|對稱的
asymmetrical|不對稱的
saturated|色彩飽和的
desaturated|降低色彩飽和度的
minimalist|極簡風格的
abstract|抽象的
surreal|超現實的
whimsical|奇趣而異想天開的
stylized|風格化的
stylised|風格化的
cinematic|具電影感的
photorealistic|具照片般真實感的
realistic|寫實的
oversized|加大尺寸的
underexposed|曝光不足的
overexposed|曝光過度的
intricate|繁複精細的
delicate|細緻的
ornate|裝飾華麗的
decorative|裝飾性的
elegant|優雅的
eccentric|古怪的
flamboyant|華麗醒目的
futuristic|有未來感的
vintage|復古的
nostalgic|懷舊的
dreamlike|如夢般的
dreamy|夢幻的
ethereal|空靈的
beige|米色
burgundy|酒紅色
magenta|洋紅色
crimson|深紅色
lavender|薰衣草紫色
teal|藍綠色
indigo|靛藍色
blue|藍色
yellow|黃色
green|綠色
white|白色
black|黑色
pink|粉紅色
red|紅色
purple|紫色
brown|棕色
grey|灰色
gray|灰色
golden|金色的
silver|銀色的
navy|深藍色
metallic|有金屬質感的
wooden|木製的
ceramic|陶瓷製的
porcelain|瓷器
concrete|混凝土
marble|大理石
velvet|天鵝絨
linen|亞麻布
leather|皮革
silk|絲綢
knitted|針織的
embroidered|有刺繡的
striped|有條紋的
freckles|雀斑
wrinkles|皺紋
eyelashes|睫毛
ponytail|馬尾髮型
hair|頭髮
curly|捲曲的
skeletal|骨骼般的
floral pattern|花卉圖案
foliage|枝葉
wildflowers|野花
meadow|草甸
woodland|林地
forest|森林
water|水
sea|海洋
shoreline|海岸線
beach|沙灘
river|河流
lake|湖泊
desert|沙漠
snow|雪
snowy|下雪或覆雪的
underwater|水下的
sunrise|日出
sunset|日落
twilight|曙暮光
dusk|黃昏
daylight|日光
overcast|陰天的
mist|薄霧
fog|霧
rain|雨
rainy|下雨的
skyline|天際線
cityscape|城市景觀
landscape|風景
urban|都市的
courtyard|庭院
facade|建築立面
façade|建築立面
market|市集
park|公園
temple|寺廟
interior|室內
exterior|外部
outdoors|在戶外
standing|站立的
sitting|坐著的
walking|行走的
running|奔跑的
singing|唱歌的
dancing|跳舞的
leaning|倚靠的
floating|漂浮的
drifting|飄移的
flying|飛翔的
looking up|朝上看
looking down|朝下看
facing|面向
crouching|蹲伏的
casting shadows|投下陰影
soft smile|柔和的微笑
expressive|富有表現力的
handdrawn|手繪的
hand-drawn|手繪的
adorable|可愛的
cute|可愛的
cranky|脾氣暴躁的
fabulous|極出色的
macabre|陰森駭人的
manga|日本漫畫
miniature|微縮模型
figurine|小型人偶
architecture|建築
architectural|建築的
environment|周圍環境
pattern|圖案
petals|花瓣
blossoms|花朵
nightscape|夜景
fantasy|奇幻風格
skull|頭骨
solar system|太陽系
spacesuit|太空衣
astronaut|太空人
UFO|不明飛行物
robots|機器人
artificial intelligence|人工智慧
sleek|線條俐落的
on fire|正在燃燒
tattoo|刺青
flames|火焰
line drawing|線條畫
Halloween|萬聖節
stars|星星
planets|行星
nebula|星雲
fairy|仙子
vibrant colors|鮮豔的色彩
celebration|慶祝活動
traditional|傳統的
gold|金色或金質
stop-motion|定格動畫的
climbing|攀登的
stairs|階梯
city|城市
reception hall|接待大廳
candidate|求職者或候選人
interview|面試或訪談
slightly|稍微地
painted|畫出來的
work together|一起工作
various tasks|各種任務
cosplay|角色扮演
glamorous|魅力十足的
gentle|溫柔的
protect|保護
depicts|描繪
daytime|白天
business suits|商務西裝
animation|動畫
rescue|救援
movie scene|電影場景
high school|高中
scanned|掃描的
scan|掃描影像
looking|看起來的
unique|獨特的
documentary|紀錄片或紀實的
studio portrait|棚拍人像
graphic design|平面設計
farm land|農地
farmland|農地
car model|汽車模型或車款
pin up|復古海報女郎風格
draw a picture|畫一張圖
talk show|談話節目
tabby cat|虎斑貓
holding|拿著的
jam|果醬
bird's-eye view|鳥瞰視角
brown coupe|棕色雙門車
ghostlike|如幽靈般的
graphic novel|圖像小說
storybook|故事書
ground plane|地平面
proportions|比例
illustration|插畫
retro art|復古藝術風格
in the style of|採用某人的風格
AI|人工智慧
high resolution|高解析度
cool idea|很棒的點子
"""

VISUAL_PATTERNS = [
    (re.compile(r"(?<![\w-])" + re.escape(term) + r"(?![\w-])", re.I), gloss)
    for line in dict.fromkeys(VISUAL_TERMS.strip().splitlines())
    for term, gloss in [line.split("|")]
]


def word_selections(body, regions):
    choices = []
    spans = []
    taken = set()

    def add(term, index, gloss):
        matches = list(re.finditer(re.escape(term), body))
        if not 1 <= index <= len(matches) or re.search(r"[^\x00-\x7f]", term) and not any(c.isascii() and c.isalpha() for c in term):
            return
        start, end = matches[index - 1].span()
        key = term.casefold()
        if key in taken or any(start < right and left < end for left, right in spans):
            return
        choices.append({"term": term, "occurrence": index, "gloss": gloss})
        taken.add(key)
        spans.append((start, end))

    for entry in regions:
        add(entry["phrase"], entry["occurrence"], entry["label"])
    supplemental = sorted(
        ((match, gloss) for pattern, gloss in [*VISUAL_PATTERNS, *PATTERNS] if (match := pattern.search(body))),
        key=lambda item: (-len(item[0][0].split()), -len(item[0][0]), item[0].start()),
    )
    for match, gloss in supplemental:
        if len(choices) >= 5:
            break
        if re.search(r"\b(?:no|without|excluding)\s+(?:[\w-]+\s+){0,2}$", body[:match.start()], re.I):
            continue
        term = match[0]
        add(term, body[:match.start()].count(term) + 1, gloss)
    return choices


def split_body(prompt):
    flag = FLAG.search(prompt)
    return prompt[:flag.start() + len(flag[1])] if flag else prompt


def concerns(body, check):
    tokens = re.findall(r"[^\W\d_]+(?:[-'][^\W\d_]+)*", body)
    letters = [unicodedata.name(char, "") for char in body if char.isalpha()]
    reasons = []
    if letters and sum(char.startswith("LATIN") for char in letters) < 0.80 * len(letters):
        reasons.append("原文混有較多非拉丁文字")
    language = check.get("language") or {}
    detected = language.get("detectedLanguage") or {}
    if len(tokens) >= 5 and not language.get("code", "en").startswith("en") and detected.get("confidence", 0) >= 0.65:
        reasons.append("可能以其他語言為主")
    # These rules assume full sentences or report conventions that do not affect prompt comprehension.
    fragment_rules = {"SENTENCE_FRAGMENT", "INCOMPLETE_SENTENCE", "MISSING_VERB"}
    grammar = []
    spelling = set()
    for match in check.get("matches", []):
        rule = match["rule"]
        ident = rule["id"]
        category = rule.get("category", {}).get("id")
        if (category == "GRAMMAR" or rule.get("issueType") == "grammar") and ident not in fragment_rules and not ident.endswith("_HYPHEN"):
            grammar.append(ident)
        if rule.get("issueType") == "misspelling":
            context = match["context"]
            start = context["offset"]
            token = context["text"][start:start + context["length"]]
            if token.islower() and token.isalpha() and len(token) > 2:
                spelling.add(token)
    if grammar:
        reasons.append("語法複核 " + "、".join(dict.fromkeys(grammar)))
    if len(tokens) >= 8 and len(spelling) >= max(3, round(len(tokens) * 0.14)):
        reasons.append("有多處待核對的拼寫")
    if re.search(r"\.\.\.(?!\.)\s*$|…\s*$", body):
        reasons.append("原文末尾疑似有省略")
    return reasons


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, required=True)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--grammar", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--decisions", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    rows = json.loads(args.input.read_text(encoding="utf-8"))
    checks = {item["file"]: item for item in map(json.loads, args.grammar.read_text(encoding="utf-8").splitlines())}
    if set(checks) != {row["file"] for row in rows}:
        raise ValueError("語法結果與本次審查集合不一致")
    decisions = json.loads(args.decisions.read_text(encoding="utf-8")) if args.decisions else {}
    if set(decisions) - set(checks):
        raise ValueError("手動審核含有本次審查範圍以外的案例")
    report = []
    writes = []
    for row in rows:
        ident = row["file"]
        if Path(ident).name != ident:
            raise ValueError("案例檔名無效")
        path = args.cases / ident
        raw = path.read_bytes()
        case = json.loads(raw)
        body = split_body(case["prompt"])
        if body != row["body"] or not case["regions"]:
            raise RuntimeError(f"案例已變動，請重新檢查 {ident}")
        reviewed = decisions.get(ident, {})
        labels = reviewed.get("region_text", {})
        regions = [dict(item, **labels.get(item["phrase"], {})) for item in case["regions"]]
        words = word_selections(body, regions)
        reasons = concerns(body, checks[ident])
        if "words" in reviewed:
            words = reviewed["words"]
        if len(words) < 2:
            reasons.append("可確認的學習詞組少於兩組")
        verdict = reviewed.get("status", "pending" if reasons else "pass")
        if verdict == "pass" and len(words) < 2:
            raise ValueError(f"案例 {ident} 的學習詞組不足")
        note = reviewed.get("note") or ("英文正文通過篩查，已配入原文詞組及繁中詞義。" if not reasons else "。".join(reasons))
        if verdict not in {"pass", "pending", "reject"}:
            raise ValueError("未知的審查結果")
        report.append([ident, verdict, note, "｜".join(word["term"] for word in words),
                       "｜".join(word["gloss"] for word in words), " ".join(body.split())])
        if verdict != "pending":
            study = {"grammar": verdict, "note": note, "words": words if verdict == "pass" else []}
            if case.get("study") == study:
                continue
            if case.get("study") is not None:
                raise RuntimeError(f"案例已有其他審核結果 {ident}")
            updated = dict(case, regions=regions, study=study)
            validate_annotations(case["prompt"], updated)
            writes.append((path, raw, updated))
    if args.apply:
        for path, original, updated in writes:
            replace(path, original, updated)
            if json.loads(path.read_bytes()) != updated:
                raise RuntimeError(f"審核結果讀回不符 {path}")
    with args.report.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["案例檔名", "本次結果", "審查說明", "原文詞組", "繁中詞義", "英文正文"])
        for row in report:
            ident, verdict, *details = row
            state = {"pass": "可學習", "pending": "待審核", "reject": "已排除"}[verdict]
            writer.writerow(["'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value
                             for value in [ident, state, *details]])
    print(dict(Counter(row[1] for row in report)))
    print("Written" if args.apply else "Ready to write", len(writes))


if __name__ == "__main__":
    main()

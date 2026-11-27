"""Find high-confidence boxes for prompt nouns using a local Grounding DINO model."""

import argparse
import base64
import io
import json
import os
import re
import tempfile
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image

import sys
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "skills/ciying-prompt-map/scripts"))
from write_case import FLAG, validate_annotations
from import_mj_archive import SINGLE_DASH_FLAG


# Each search phrase names a visible subject and has an unambiguous Traditional Chinese label.
SUBJECTS = """
woman|女子
man|男子
girl|女孩
boy|男孩
baby|嬰兒
child|孩童
person|人物
figure|身影
people|人物
couple|一對人物
crowd|人群
face|臉部
eye|眼睛
hand|手
dog|狗
puppy|幼犬
cat|貓
kitten|小貓
rabbit|兔子
bunny|兔子
hare|野兔
bear|熊
panda|熊貓
tiger|老虎
lion|獅子
leopard|豹
fox|狐狸
wolf|狼
deer|鹿
horse|馬
pony|小馬
camel|駱駝
elephant|大象
rhinoceros|犀牛
giraffe|長頸鹿
zebra|斑馬
gorilla|大猩猩
monkey|猴子
goat|山羊
sheep|綿羊
lamb|小羊
cow|牛
bird|鳥
eagle|鷹
owl|貓頭鷹
duck|鴨
swan|天鵝
parrot|鸚鵡
flamingo|紅鶴
penguin|企鵝
chicken|雞
butterfly|蝴蝶
dragonfly|蜻蜓
bee|蜜蜂
fish|魚
goldfish|金魚
jellyfish|水母
whale|鯨魚
dolphin|海豚
octopus|章魚
turtle|龜
snake|蛇
dragon|龍
dinosaur|恐龍
tree|樹
pine tree|松樹
willow tree|柳樹
palm tree|棕櫚樹
cactus|仙人掌
flower|花朵
rose|玫瑰
tulip|鬱金香
daisy|雛菊
sunflower|向日葵
orchid|蘭花
lotus|蓮花
leaf|葉片
leaves|葉片
mushroom|蘑菇
mountain|山
waterfall|瀑布
island|島嶼
moon|月亮
house|房屋
cabin|小屋
castle|城堡
church|教堂
temple|廟宇
skyscraper|摩天大樓
bridge|橋
skylight|天窗
column|柱子
pool|水池
tower|高塔
lighthouse|燈塔
archway|拱門
window|窗戶
door|門
doorway|門口
staircase|樓梯
fountain|噴泉
statue|雕像
car|汽車
truck|卡車
bus|巴士
train|列車
bicycle|自行車
motorcycle|摩托車
airplane|飛機
helicopter|直升機
boat|小船
ship|船
spaceship|太空船
rocket|火箭
robot|機器人
helmet|頭盔
hat|帽子
crown|王冠
mask|面具
sunglasses|太陽眼鏡
eyeglasses|眼鏡
earring|耳環
necklace|項鍊
bracelet|手環
coat|外套
jacket|夾克
blazer|西裝外套
shirt|襯衫
sweater|毛衣
cardigan|開襟毛衣
dress|洋裝
skirt|裙子
jeans|牛仔褲
trousers|長褲
boot|靴子
shoe|鞋子
sneaker|運動鞋
handbag|手提包
backpack|背包
umbrella|雨傘
camera|相機
telephone|電話
computer|電腦
laptop|筆電
keyboard|鍵盤
book|書
notebook|筆記本
letter|信件
envelope|信封
violin|小提琴
guitar|吉他
piano|鋼琴
microphone|麥克風
chair|椅子
armchair|扶手椅
sofa|沙發
bed|床
table|桌子
desk|書桌
lamp|燈具
chandelier|枝形吊燈
candle|蠟燭
lantern|燈籠
clock|時鐘
mirror|鏡子
curtain|窗簾
vase|花瓶
bottle|瓶子
jar|罐子
cup|杯子
mug|馬克杯
teapot|茶壺
teacup|茶杯
wine glass|葡萄酒杯
bowl|碗
plate|盤子
spoon|湯匙
fork|叉子
apple|蘋果
pear|梨
banana|香蕉
lemon|檸檬
strawberry|草莓
peach|桃子
pumpkin|南瓜
bread|麵包
cake|蛋糕
cookie|餅乾
croissant|可頌
pizza|披薩
burger|漢堡
ice cream|冰淇淋
fried egg|煎蛋
snowman|雪人
astronaut|太空人
dancer|舞者
ballerina|芭蕾舞者
surfer|衝浪者
cyclist|自行車騎士
hiker|健行者
skater|滑冰者
clown|小丑
pirate|海盜
knight|騎士
astronaut helmet|太空頭盔
school uniform|校服
wedding dress|婚紗
swimsuit|泳裝
scarf|圍巾
glove|手套
baseball cap|棒球帽
suitcase|行李箱
balloon|氣球
tennis racket|網球拍
basketball|籃球
soccer ball|足球
football player|足球球員
surfboard|衝浪板
skateboard|滑板
tram|電車
sailing ship|帆船
submarine|潛水艇
hot air balloon|熱氣球
sedan|轎車
bench|長椅
tent|帳篷
hospital bed|病床
wheelchair|輪椅
skull|頭骨
windmill|風車
villa|別墅
barn|穀倉
pagoda|塔
mosque|清真寺
cathedral|大教堂
fence|圍欄
expressway|高速道路
streetlight|路燈
traffic light|交通號誌
fireplace|壁爐
chimney|煙囪
balcony|陽臺
bookshelf|書架
bathtub|浴缸
pillow|枕頭
blanket|毯子
loudspeaker|揚聲器
headphones|耳機
record player|唱盤
goblet|高腳杯
chessboard|棋盤
typewriter|打字機
sketchbook|素描本
pencil|鉛筆
paintbrush|畫筆
flowerpot|花盆
clock tower|鐘樓
pumpkin lantern|南瓜燈
tractor|拖拉機
ferris wheel|摩天輪
rose bush|玫瑰叢
hydrangea|繡球花
dahlia|大麗花
tropical leaves|熱帶葉片
bamboo|竹子
pine cone|松果
icicle|冰柱
ice cube|冰塊
iceberg|冰山
glacier|冰川
cliff|懸崖
rock|岩石
boulder|巨石
sand dunes|沙丘
jelly beans|雷根糖
tomato|番茄
grapefruit|葡萄柚
pineapple|鳳梨
watermelon|西瓜
onion|洋蔥
garlic|大蒜
carrot|胡蘿蔔
sandwich|三明治
salad|沙拉
coffee cup|咖啡杯
drinking glass|玻璃杯
chopsticks|筷子
teaspoon|茶匙
tray|托盤
shrimp|蝦
lobster|龍蝦
crab|螃蟹
shark|鯊魚
stingray|魟魚
seahorse|海馬
crane bird|鶴
peacock|孔雀
seagull|海鷗
goose|鵝
tower crane|塔式起重機
beetle|甲蟲
spider|蜘蛛
ant|螞蟻
snail|蝸牛
frog|青蛙
bat animal|蝙蝠
pig|豬
hamster|倉鼠
squirrel|松鼠
otter|水獺
seal animal|海豹
hedgehog|刺蝟
reindeer|馴鹿
"""


PATTERNS = []
ROLE_BY_GLOSS = {}
SCENERY = set("mountain waterfall island moon house cabin castle church temple skyscraper bridge skylight column pool tower lighthouse archway staircase fountain villa barn pagoda mosque cathedral expressway balcony glacier cliff iceberg".split())
PROPS = set("helmet hat crown mask sunglasses eyeglasses earring necklace bracelet coat jacket blazer shirt sweater cardigan dress skirt jeans trousers boot shoe sneaker handbag backpack umbrella camera telephone computer laptop keyboard book notebook letter envelope violin guitar piano microphone chair armchair sofa bed table desk lamp chandelier candle lantern clock mirror curtain vase bottle jar cup mug teapot teacup bowl plate spoon fork".split())
for row in SUBJECTS.strip().splitlines():
    subject, gloss = row.split("|")
    plural = "ies" if subject.endswith("y") and subject[-2] not in "aeiou" else "s"
    stem = subject[:-1] if plural == "ies" else subject
    variants = "|".join(re.escape(term) for term in (stem + plural, subject))
    PATTERNS.append((re.compile(r"(?<![\w-])(?:" + variants + r")(?![\w-])", re.I), gloss))
    ROLE_BY_GLOSS[gloss] = "environment" if subject in SCENERY else "prop" if subject in PROPS else "subject"

MODIFIERS = {
    "red": "紅色", "blue": "藍色", "green": "綠色", "black": "黑色", "white": "白色",
    "yellow": "黃色", "pink": "粉紅色", "brown": "棕色", "golden": "金色",
    "silver": "銀色", "wooden": "木製", "ceramic": "陶瓷", "glass": "玻璃",
    "leather": "皮革", "metallic": "金屬質感的", "knitted": "針織", "striped": "條紋",
    "plastic": "塑膠", "concrete": "混凝土", "stone": "石製",
}
MODIFIER_TAIL = re.compile(r"(?<![\w-])((?:(?:" + "|".join(MODIFIERS) + r")\s+){1,2})$", re.I)


def candidates(prompt):
    flags = [match.start() for rule in (FLAG, SINGLE_DASH_FLAG) if (match := rule.search(prompt))]
    body = prompt[:min(flags)] if flags else prompt
    letters = [unicodedata.name(char, "") for char in body if char.isalpha()]
    if not letters or sum(name.startswith("LATIN") for name in letters) < 0.8 * len(letters):
        return []
    matches = []
    for pattern, gloss in PATTERNS:
        for match in pattern.finditer(body):
            start = match.start()
            modifier = MODIFIER_TAIL.search(body[:start])
            if modifier:
                start = modifier.start(1)
            before = body[:start]
            if re.search(r"\b(?:no|not|without|excluding)\s+(?:[\w-]+\s+){0,3}$", before, re.I):
                continue
            if re.search(r"(?:https?://|www\.)\S*$", before, re.I):
                continue
            prefix = "".join(MODIFIERS[word.casefold()] for word in modifier[1].split()) if modifier else ""
            matches.append((start, match.end(), prefix + gloss, ROLE_BY_GLOSS[gloss]))
            break
    chosen = []
    for start, end, gloss, role in sorted(matches, key=lambda item: (item[0] - item[1], item[0])):
        if any(start < right and left < end for left, right, _, _ in chosen):
            continue
        chosen.append((start, end, gloss, role))
    return [(body[start:end], body[:start].count(body[start:end]) + 1, gloss, role)
            for start, end, gloss, role in sorted(chosen, key=lambda item: (item[3] != "subject", item[0]))[:16]]


def overlap(a, b):
    area = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return area / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - area)


def detect(image, phrases, processor, model, torch, threshold):
    image.thumbnail((720, 720), Image.Resampling.LANCZOS)
    width, height = image.size
    keys = {" ".join(term.casefold().split()): (term, occurrence, gloss, role)
            for term, occurrence, gloss, role in phrases}
    features = processor(images=image, text=[list(keys)], return_tensors="pt",
                         size={"shortest_edge": 448, "longest_edge": 720}).to(model.device)
    with torch.inference_mode():
        result = model(**features)
    found = processor.post_process_grounded_object_detection(
        result, features.input_ids, threshold=threshold, text_threshold=0.30,
        target_sizes=[(height, width)])[0]
    groups = defaultdict(list)
    kept = []
    for i in found["scores"].argsort(descending=True).tolist():
        label = " ".join(found["text_labels"][i].casefold().strip(" .").split())
        limit = 2 if label.endswith("s") or label in {"people", "men", "women", "children"} else 1
        if label not in keys or len(groups[label]) >= limit:
            continue
        box = [max(0, min(1000, round(1000 * coord / (width if j % 2 == 0 else height))))
               for j, coord in enumerate(found["boxes"][i].tolist())]
        w, h = box[2] - box[0], box[3] - box[1]
        area_limit = 850000 if keys[label][3] == "subject" else 670000
        if w < 22 or h < 22 or w * h > area_limit or any(overlap(box, other) > 0.78 for other in kept):
            continue
        groups[label].append(box)
        kept.append(box)
    ordered = sorted((label for label in groups if groups[label]),
                     key=lambda label: keys[label][3] != "subject")
    return [dict(phrase=keys[label][0], occurrence=keys[label][1],
                 label=keys[label][2], role=keys[label][3], boxes=groups[label])
            for label in ordered[:6]]


def replace(path, original, updated):
    with tempfile.NamedTemporaryFile(dir=path.parent, suffix=".tmp", delete=False) as handle:
        temp = Path(handle.name)
        handle.write(json.dumps(updated, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    try:
        if path.read_bytes() != original:
            raise RuntimeError(f"Case changed while processing: {path.name}")
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path, required=True)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--threshold", type=float, default=0.52)
    parser.add_argument("--limit", type=int)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    import torch
    from transformers import AutoModelForZeroShotObjectDetection, AutoProcessor

    if not torch.cuda.is_available():
        torch.set_num_threads(min(6, os.cpu_count() or 1))
    processor = AutoProcessor.from_pretrained(args.model, local_files_only=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = AutoModelForZeroShotObjectDetection.from_pretrained(
        args.model, local_files_only=True, use_safetensors=True,
        disable_custom_kernels=True).to(device).eval()
    if device == "cuda":
        torch.set_float32_matmul_precision("high")
    print(f"Detector ready on {device}", flush=True)
    counts = Counter()
    with args.report.open("w", encoding="utf-8") as report:
        for path in sorted(args.cases.glob("*.prompt-map.json"), reverse=True):
            original = path.read_bytes()
            case = json.loads(original)
            if case.get("regions") or (case.get("study") or {}).get("grammar") == "reject":
                continue
            if args.limit and counts["inferred"] >= args.limit:
                break
            terms = candidates(case["prompt"])
            if not terms:
                counts["no_candidate"] += 1
                report.write(json.dumps({"file": path.name, "regions": [], "reason": "no_candidate"}) + "\n")
                continue
            counts["inferred"] += 1
            image_data = base64.b64decode(case["image"].split(",", 1)[1], validate=True)
            with Image.open(io.BytesIO(image_data)) as image:
                regions = detect(image.convert("RGB"), terms, processor, model, torch, args.threshold)
            for entry in case.get("wholeImage", []):
                matches = list(re.finditer(re.escape(entry["phrase"]), case["prompt"]))
                occurrence = entry.get("occurrence", 1)
                if not 1 <= occurrence <= len(matches):
                    continue
                left, right = matches[occurrence - 1].span()
                regions = [region for region in regions if not any(
                    hit.start() < right and left < hit.end()
                    for hit in list(re.finditer(re.escape(region["phrase"]), case["prompt"]))[region["occurrence"] - 1:region["occurrence"]]
                )]
            if regions:
                updated = dict(case, regions=regions)
                validate_annotations(case["prompt"], updated)
                if args.apply:
                    replace(path, original, updated)
                counts["annotated"] += 1
                counts["boxes"] += sum(len(group["boxes"]) for group in regions)
            report.write(json.dumps({"file": path.name, "regions": regions}, ensure_ascii=False) + "\n")
            if counts["inferred"] % 50 == 0:
                report.flush()
                print(dict(counts), flush=True)
    print(dict(counts), flush=True)


if __name__ == "__main__":
    main()

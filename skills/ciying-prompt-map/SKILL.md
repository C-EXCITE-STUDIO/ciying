---
name: ciying-prompt-map
description: 用本機圖片和完整 Midjourney 英文提示詞建立詞映對照檔。從同一筆本機熱榜紀錄選出配對素材時也適用。
---

# 為詞映建立圖文對照

參考 OrbitOS 的《05｜提示詞與參數完全指南》中的 V8.2 框選規範。先找可見主體與動作，再考慮道具、衣物、地標、局部光線、材質與實際出現的文字。保留可核對的修飾詞，例如原文中的「red umbrella」。媒材、氣氛、整體色彩、構圖與環境光寫為整圖觀察。局部標註可附 `role`（`subject`、`prop`、`environment`、`localLight`、`material`、`visibleText`）。整圖觀察可附 `role`（`environment`、`lighting`、`medium`、`color`、`mood`、`composition`）。

1. 取得圖片檔和原始英文提示詞。從熱榜收錄時，根據同一筆紀錄的作品 ID 核對圖片與原文。缺原文或圖片時，回報缺哪一項。把來源檔留在原處。
2. 用視覺工具看圖片，以能清楚辨識的局部為主，找 0 至 6 組對應。每組的 `phrase` 要逐字引用英文原文，`occurrence` 從 1 開始，`label` 是繁中短標籤。每組 `boxes` 是 1 至 3 個 `[左, 上, 右, 下]`，以整張圖寬高各自正規化到 0–1000。每邊至少 5。詞組之間不可重疊。
3. `wholeImage` 可選填 0 至 3 個整體畫面觀察，每項使用 `phrase`、`occurrence` 和簡短繁中 `label`。無法確定的詞句留在原文裡。生成參數一併隨原文存檔，略過標註。
4. 如案例要供每日學習，先檢查英文正文。常見的畫面片語、列舉和輕微標點瑕疵可通過。詞序或句法嚴重錯亂、難以理解，或原文無法作為英文教材時，略過該筆並記下原因。合格案例寫入 `study`，用 `grammar: "pass"`、繁中簡短 `note` 及 2 至 8 個 `words`。每個詞用逐字的 `term`、`occurrence` 和與畫面情境吻合的繁中 `gloss`。學習詞彙可以與方框對應詞組不同。
5. 將標註寫成 JSON，格式如下面的範例。用相對於本 Skill 的 `scripts/write_case.py` 連同原圖及提示詞文字檔封裝。從同一資料源引用既有作品時，透過 `--source-id` 帶入原始作品 ID。只匯入素材時，可省略 `--annotations` 並回報這是待審核案例。
6. 檢查腳本回報的案例路徑。詞映的案例庫重新整理後即可載入資料夾內的案例。回報存檔位置、局部對應數，以及任何尚待核對的框。

```json
{"regions":[{"phrase":"a red umbrella","occurrence":1,"label":"紅色雨傘","boxes":[[100,200,340,510]]}],"wholeImage":[],"study":{"grammar":"pass","note":"語意清楚的描述短語。","words":[{"term":"umbrella","occurrence":1,"gloss":"雨傘"}]}}
```

```powershell
python <Skill資料夾>\scripts\write_case.py --image <圖片檔> --prompt <原文.txt> --annotations <標註.json> --name <案例名稱> --out-dir 'E:\詞映\案例'
```

把路徑換成實際路徑並加引號。使用者另指定案例資料夾時，依對方指定。處理整批既有素材前，先確認所選集合和數量。

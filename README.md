# 詞映 · Midjourney 提示詞對照

詞映是用圖片學習 Midjourney 英文提示詞的 Windows 桌面工具。案例庫用正方形縮圖列出作品。點進「圖文對照」可看原圖和完整提示詞，並用同色方框核對對應詞組。

## 開始使用

1. 依下方說明編譯後，在 Windows x64 上雙擊 `desktop\Ciying-1.3.5.exe`。案例庫可瀏覽全部可見圖卡或篩選可學習案例，也能按標題、日期和作品 ID 搜尋。在案例庫底部輸入頁碼，按 Enter 或「跳轉」即可前往指定頁。「批量審核」以本機英文規則和繁中詞表初審。「人工審核」逐張顯示圖片、方框及原文，可編輯詞義後通過、排除或跳過。
2. 選「匯入圖片與提示詞」，加入 JPG、PNG 或 WebP（12 MB 以內），再貼上英文原文。設定視覺模型後，可按「自動分析」。也可以選「匯入並手動標註」。
3. 點選已上色的詞組或方框，可重畫方框或刪除標註。也可選「新增標註」，貼上原文中一個未標註的詞組，再在圖上拖曳。
4. 「複製原文」會複製整段英文與參數。「儲存對照檔」會儲存 JSON 檔，可用匯入視窗中的「開啟對照檔」繼續編輯。自己的圖片會存入該檔，示範檔則引用內建示範圖。

桌面版的存檔與開檔預設資料夾是 `E:\詞映\案例`。沒有 E 盤時，使用 Windows 的「文件」資料夾內的 `詞映\案例`。也可設定 `CIYING_CASE_DIR` 指定資料夾。目前的預設位置可在「分析設定」查看。

桌面版使用系統的 Microsoft Edge WebView2 Runtime 和 .NET Framework 4.8。自帶示範圖與介面，雙擊執行檔即可開啟獨立視窗。首次啟動會在 `%LOCALAPPDATA%\Ciying` 建立 WebView2 使用資料與載入元件。[Microsoft WebView2 說明](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/evergreen-vs-fixed-version)

也可用 Chrome 或 Edge 開啟同資料夾內的 `index.html` 使用網頁版本。

## 畫幅與懸停查詞

- 縮圖、學習卡和圖文對照都會完整呈現原圖。畫幅不同時，空白區用同一張圖的高斯模糊補齊。圖片上的方框跟著原圖邊界定位。
- 懸停或點選英文提示詞中的單詞，可打開詞卡。詞卡會依本機資料顯示詞形、音標、詞性、詞義，也可以朗讀。
- 公開版附空詞庫。可用有權使用的字典資料生成詞庫，以啟用詞義、音標及雅思詞標記。

## 每日學習

- 每天最多安排 10 張不同的圖卡，到期複習優先，其餘名額由新卡補足。每張圖片和它的詞彙為一個複習單位。
- 先看圖片和英文詞組並回想詞義。可點詞組聽發音。按「顯示解答」或空白鍵後，會顯示繁中詞義及標亮詞彙的英文上下文。
- 「朗讀卡片」讀英文正文。若從卡片點「查看圖文對照」，再按「返回今日學習」會回到原卡和翻面狀態。
- 翻面後選「重來」「困難」「記得」或「簡單」。重來的卡片排到本輪尾端。首次選其他三項時，分別在 1、3 或 7 天後複習，以後依前次間隔延長。可用數字鍵 1 至 4 評分。
- 進度保存在目前 Windows 使用者的詞映 WebView2 資料中。案例仍存於案例資料夾。
- 只有語法已通過並有有效詞彙的案例會進入學習。圖像提示詞常用短語和列舉，可以通過。語法嚴重不通、原文非英文或詞彙資料不足的案例會留在學習隊列之外。

## 英文朗讀

- 按「朗讀全文」會從頭朗讀英文正文，略過末尾的 Midjourney 生成參數。朗讀期間可按同一個按鈕停止。顯示、複製及存檔仍保留參數。
- 「點選朗讀詞組」預設開啟。點方框或同色英文詞組會朗讀對應的英文。若正在朗讀其他內容，會切換到剛點選的詞組。關掉開關後仍可點選查看圖文對應。
- 桌面版透過 Windows 本機英文語音朗讀，無須設定視覺模型。若找不到語音，請確認裝置已安裝英文語音。

## 分析原則

- 每張圖片挑選最多六組清楚、可定位的原文詞組。每組可對應同色的一至三個方框。手動重畫會以新方框取代該組的現有方框。
- 如果只適合描述整體氣氛、構圖或色調，放在「整體畫面」區，用一句繁中觀察說明。
- 圖中找不到或無法確定的詞組保留原樣。Midjourney 參數保留在原文裡，供複製和回查。
- 方框表示這張圖裡可以觀察到的對應。分析一張成圖，無法確定是哪個詞造成了某個生成結果。

## 提示詞結構與寫作初評

- 「提示詞結構」以已標註的語意角色及本機英文詞表找出主體、場景、媒材、光線等原文線索。點詞組可定位回原文。
- 「寫作初評」依主體清晰、畫面細節、光線設計、構圖控制、風格與氣氛、表達精簡分項給分。每項最高 5 分，線索不足時留白。英語教材資格由既有語法審核判斷，成圖美學與多張圖的一致性可另行評估。
- 正文共用同一套尺度。「生成設定」列出原文中的參數，對照已知版本差異檢查角色參考、品質及加權等語法。未指定版本時顯示「版本未標明」。[提示詞基礎](https://docs.midjourney.com/hc/en-us/articles/32023408776205-Prompt-Basics) · [版本相容表](https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version)

## 啟用自動分析

桌面版直接連線至支援圖片輸入的 Chat Completions 相容端點。視覺模型必須接受 `image_url` 型別的 Base64 資料網址，並能輸出純 JSON 文字。

在本資料夾開啟 PowerShell，填入自己的端點和模型後啟動。需要驗證時，再在同一個終端機設定 `PROMPT_VISION_KEY`。

```powershell
$env:PROMPT_VISION_URL = 'https://api.openai.com/v1/chat/completions'
$env:PROMPT_VISION_MODEL = '<填入你的帳號可用、支援圖片輸入的模型 ID>'
.\desktop\Ciying-1.1.exe
```

若要使用本機模型，將端點改成該服務的完整 Chat Completions URL，例如 `http://127.0.0.1:<模型服務連接埠>/v1/chat/completions`。模型與圖片格式說明可參考 [OpenAI 圖片輸入文件](https://developers.openai.com/api/docs/guides/images-vision)。

選擇「自動分析」才會向設定的模型端點送出縮小後的圖片與完整英文。金鑰由桌面程式讀取。區域座標由模型估計，可在介面核對和調整。

若使用網頁版，可在同一組環境變數下用 Node.js 22 或更新版本執行 `node .\server.mjs`，再開啟 `http://127.0.0.1:4077`。

## 匯入 Hermes 的本機熱榜素材

`scripts/import_mj_archive.py` 讀取每天的 `manifest.json`、有指明圖片檔名的舊版 `prompts.txt`，以及 `aesthetic_ranking.json` 裡可核對原文的紀錄。排名快取只保留提示詞前 60 字元。到達上限的快取紀錄會跳過，仍可從同期清單匯入完整原文。批次匯入會保留現有案例、去除同圖同文的重複配對，並把新案例放在「待審核」。

Hermes 熱榜會在美學篩選前保存 `manifest.capture-*.json`，並觸發詞映匯入。清單保有採集到的原始提示詞、參數、作品 ID 和圖檔雜湊。用 `--full-only --recent-days 7` 可補匯最近七天的完整採集清單與主清單。

```powershell
python .\scripts\import_mj_archive.py --archive 'C:\path\to\mj-archive' --out-dir 'E:\詞映\案例'
```

## 從 Codex 匯入案例

在 Codex 交付本機圖片與完整英文提示詞，指定使用 `$ciying-prompt-map`。Skill 會檢查英文、選取適合學習的原文詞組和詞義，並將圖像、英文原文及方框座標打包為 `.prompt-map.json`。存入預設案例資料夾後，在案例庫按「重新整理」即可顯示。也能只打包圖文，稍後再做語法審核與詞彙標註。

由已登入 ChatGPT 的 Codex 執行 Skill 時，分析計入該 Codex 工作階段的用量。桌面版「自動分析」按鈕會直接呼叫所配置的視覺端點，使用對應供應商或本機模型的用量。[Codex 用量說明](https://learn.chatgpt.com/docs/pricing#included-usage)

## 分析資料格式

`vision-instructions.txt` 是桌面版與網頁版共用的視覺分析指令。模型傳回精確的英文子字串 `phrase`、從 1 開始的出現次序 `occurrence`、繁中短標籤 `label`、以及 `boxes`。座標使用 `[左, 上, 右, 下]`，依整張圖的寬高各自換算為 0–1000。程式檢查原文、次序、重疊及座標邊界後再畫框。可用這個格式把分析規則放進 Skill，供 Codex 或 Hermes 批次處理。

## 重新編譯桌面版

需有 .NET Framework 4.8 的參考組件，以及 [Microsoft WebView2 SDK](https://www.nuget.org/packages/Microsoft.Web.WebView2) 內的 .NET Framework DLL 與 x64 載入元件。將相應路徑傳給 `desktop\build.ps1` 的 `-WebView2ManagedDir` 與 `-WebView2Loader`，輸出為 `desktop\Ciying-1.3.5.exe`。若案例庫擴充，可用 `scripts/build_lexicon.py` 的 `--reference`、`--cases`、`--output` 參數重建 `lexicon-data.js`。

```json
{
  "regions": [
    {
      "phrase": "a red umbrella",
      "occurrence": 1,
      "label": "紅色雨傘",
      "boxes": [[100, 200, 340, 510]]
    }
  ],
  "wholeImage": []
}
```

## 示範素材

同資料夾的 `demo.webp` 以內建 imagegen 生成。圖下英文保存在 `app.js` 的 `demo.prompt`，是為示範撰寫的 Midjourney 風格提示詞。圖、文和預設方框都封裝進桌面執行檔。

本機另存一份獨立的示範圖及原文於 `E:\詞映\素材\內建示範`，可直接開啟的自含對照檔位於 `E:\詞映\案例`。

生成示範素材時使用以下英文提示詞。

> Create one edge-to-edge panoramic 2.4:1 photoreal architectural photograph for an image annotation software demo. An austere monumental brutalist underground museum hall in slate-gray raw board-formed concrete, huge empty scale, eye-level wide angle and straight architectural lines. Three very distinct localized features and their positions matter: (1) a clearly visible wide narrow rectangular skylight, a glowing horizontal quadrilateral cut into the ceiling in the upper center of the image, around x=47–66%, y=9–23%, with softly diffused pale sunlight descending from it; (2) one small solitary adult seen from behind in a muted burnt-orange coat, deliberately small for scale, placed at x=40–44% y=58–83%, with unimpeded full silhouette; (3) a clearly bounded long shallow rectangular pool of dark jade still reflective water in the right half of the composition, between x=57–95%, y=63–93%, on slightly lower ground. Monolithic shadowed crossbeams and light-washed concrete surfaces. Cool dark gray-green shadows, limited warmly sunlit areas, tactile concrete, sophisticated architectural editorial photography. Keep left edge shadowy; make the image visually legible and contrasty. Full bleed. No labels, no drawn boxes, no borders, no text, no logos, no grid, no multiple panels.


## 授權

自有程式碼採 [MIT](LICENSE) 授權。公開原始碼包包含示範圖，個人案例、模型權重及衍生詞庫由使用者自行管理。

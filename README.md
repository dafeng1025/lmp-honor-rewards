# 榮譽制度兌換物品展示頁面（GitHub＋GAS＋Sheets）

學生打開網址就能看到可兌換物品、所需點數與剩餘數量；老師用管理後台管理物品上架／下架、點數價格、剩餘數量。兌換在線下進行，老師在後台按「兌換 −1」扣庫存，每次異動都有紀錄可查。

- 前端：GitHub Pages（`index.html` 展示頁、`admin.html` 管理頁）
- 後端：Google Apps Script（GAS）Web App API
- 資料庫：Google Sheets（三張表：`Items`／`Settings`／`StockLog`，只限你本人存取）
- 修改物品與庫存**即時生效**，存檔後展示頁重新整理就更新（沒有草稿流程）。

> 本程式包不含任何真密碼、token 或 API 網址。唯一要你填寫的是 `js/config.js` 裡的 GAS Web App 網址。

## 檔案結構（repo 根目錄）

```
index.html          展示頁
admin.html          管理後台
css/                樣式
js/config.js        ★ 部署後填 GAS 網址（唯一 placeholder）
js/seed.js          內建範例資料（後端未連接時展示頁顯示這個）
js/logic.js         展示/管理共用邏輯
js/app.js           展示頁程式
js/admin.js         管理後台程式
gas/Code.gs         後端程式（貼到 Apps Script，不靠 GitHub 執行）
gas/Seed.gs         範例物品種子（貼到 Apps Script）
gas/appsscript.json Apps Script 專案設定參考
seed/seed.json      範例資料單一來源
tools/sync-seed.mjs 改範例後重新同步 seed.js/Seed.gs 用
tests/              本機測試（node tests/run-tests.mjs、node tests/frontend-smoke.mjs）
README.md           本文件
```

`gas/`、`seed/`、`tools/`、`tests/` 放在公開 repo 裡沒關係（不含密碼），好處是程式碼有備份；網站實際執行只用到 `index.html`、`admin.html`、`css/`、`js/`。

## 部署步驟（一步一步做）

> GitHub 與 Google 的按鈕名稱可能與你看到的畫面略有不同，以下名稱不確定處請以畫面為準。

### 第 1 步：建立公開 GitHub repo 並上傳

1. 登入 GitHub，右上角「＋」→「New repository」。
2. Repository name 建議填 `wyf-honor-rewards`（可改），選 **Public**，按「Create repository」。
3. 把程式包 ZIP 解壓縮，**把解壓後的所有檔案與資料夾**上傳到 repo 根目錄（repo 根目錄應直接看到 `index.html`、`admin.html`、`css`、`js`、`gas`、`seed`、`tools`、`tests`、`README.md`，不要多包一層外層資料夾，否則 Pages 會找不到首頁）。
   - 上傳方式：repo 頁面「Add file」→「Upload files」，把檔案拖進去後按「Commit changes」。

### 第 2 步：開啟 GitHub Pages

1. repo 頁面「Settings」→ 左側「Pages」。
2. 「Build and deployment」→ Source 選「Deploy from a branch」，Branch 選 `main`、資料夾選 `/ (root)`，按「Save」。
3. 等 1～2 分鐘，重新整理該頁會出現網站網址，格式約為 `https://你的帳號.github.io/wyf-honor-rewards/`。
4. 打開網址確認：應該看到展示頁與範例物品，頁尾顯示「目前顯示範例資料（後端尚未連接或尚未初始化）」——這是正常的，下一步接後端。

### 第 3 步：建立 Google Sheets 資料庫（保持私人）

1. 到 Google Drive 新建一份 Google 試算表，名稱建議「榮譽制度兌換資料庫」。
2. **不要分享給任何人**，保持只有你本人可存取。密碼雜湊與庫存紀錄都存在這裡。

### 第 4 步：貼上 GAS 程式

1. 在剛建的試算表裡，選單「擴充功能」→「Apps Script」，會開啟綁定這份試算表的 Apps Script 專案（專案名稱可改成「榮譽制度後端」）。
2. 把編輯器裡預設的 `Code.gs` 內容全部刪掉，貼上程式包 `gas/Code.gs` 的全部內容。
3. 左側檔案區按「＋」新增指令碼檔案，命名為 `Seed`（副檔名 `.gs` 系統會自動加），貼上 `gas/Seed.gs` 的全部內容。
4. 按儲存（磁片圖示或 Ctrl+S）。

### 第 5 步：初始化資料表（setup）

1. 回到試算表頁面，重新整理，選單列會多出「榮譽制度」選單。
2. 按「榮譽制度」→「初始化資料表（setup）」。
3. 第一次執行會跳出 Google 授權視窗，依畫面選你的帳號、允許存取（這是授權你自己的程式讀寫你自己的試算表）。
4. 完成後試算表會多出 `Items`、`Settings`、`StockLog` 三張表，`Items` 裡有 8 件範例物品（含上架、下架、已兌換完範例各一）。
   - 重跑 setup 安全：不會覆寫既有物品、設定與密碼。

### 第 6 步：設定管理密碼

1. 試算表選單「榮譽制度」→「設定／重設管理密碼」，輸入密碼（至少 6 個字元）按確定。
2. 密碼只會以「加鹽雜湊」存進 `Settings` 表，不會存明碼，也不要把密碼寫進任何程式碼或 repo。
3. 忘記密碼時，用同一個選單重設即可（重設後舊登入全部失效）。

### 第 7 步：部署 GAS Web App

1. 回到 Apps Script 編輯器，右上角「部署」→「新增部署作業」。
2. 類型選「網頁應用程式」。
3. 設定：
   - 執行身分（Execute as）：**我**（Me）
   - 存取權（Who has access）：**任何人**（Anyone）
   > 選「任何人」是為了讓學生不用登入 Google 就能看展示頁；公開 API 只回傳上架物品，寫入操作仍需管理密碼登入的 token 才能執行。
4. 按「部署」，複製產生的 **Web App 網址**（以 `/exec` 結尾）。
5. 之後若修改 GAS 程式，要再「部署」→「管理部署作業」→ 編輯 → 版本選「新版本」才會生效。

### 第 8 步：把 GAS 網址填入前端

1. 回到 GitHub repo，打開 `js/config.js`，按鉛筆圖示編輯。
2. 把 `PASTE_GAS_WEB_APP_URL_HERE` 換成第 7 步複製的 Web App 網址（保留引號），按「Commit changes」。
3. 等 GitHub Pages 更新（約 1 分鐘），重新整理展示頁：頁尾的「範例資料」提示消失，顯示的就是 Sheets 裡的真資料。

### 第 9 步：驗收清單（上線前實測）

- [ ] 展示頁只看得到上架物品；下架的「神秘小禮物」看不到。
- [ ] 庫存 0 的「優先選座位券」灰階顯示「已兌換完」。
- [ ] 打開 `admin.html`，用管理密碼登入成功；錯密碼被擋。
- [ ] 後台改一件物品的點數，展示頁重新整理即更新。
- [ ] 後台對一件物品按「兌換 −1」，剩餘減少 1，「庫存紀錄」頁籤有新紀錄；庫存扣到 0 後再扣會被擋下。
- [ ] 下架一件物品，展示頁重新整理後消失；重新上架後回來。
- [ ] 手機打開展示頁與管理頁，排版與按鈕都好操作。
- [ ] 編輯物品填一個錯誤的圖片網址，展示頁自動改顯示預設圖示、不破版。
- [ ] 後台「備份與密碼」匯出備份，下載的 JSON 打開看不到密碼資料。

## 日常維護

- **新增/修改物品**：管理頁「物品管理」→「＋ 新增物品」或「編輯」。圖片填 https 圖片網址（可先把照片上傳到你常用的圖床，或放進 repo 的資料夾再用其網址），留空會顯示分類預設圖示；填的時候有即時預覽。
- **兌換扣庫存**：學生兌換後，在物品列按「兌換 −1」（數量可改），備註可填座號，**請勿填學生姓名**。
- **補貨/調整**：按「補貨」加數量；數量對不起來時按「調整數量」直接填正確剩餘，三種操作都會寫入庫存紀錄。
- **上架/下架/封存**：下架只是暫時不顯示；封存是「刪除」的安全版，之後可「還原為下架」。
- **改網站標題/規則/公告**：「網站設定」頁籤，儲存後展示頁重新整理即更新。
- **備份**：「備份與密碼」→「匯出備份」，建議每學期或大改版前匯出存到自己電腦；匯入會取代現有物品與設定，執行前會再確認。
- **改密碼**：「備份與密碼」頁籤修改；改完所有裝置需重新登入。連續輸錯 5 次會鎖定登入 10 分鐘。

## 安全與提醒

- repo 是公開的：程式碼與放進 repo 的照片任何人可下載。照片上傳前留意 EXIF（拍攝地點等資訊），必要時先清除再上傳；已上傳的舊版本留在 repo 歷史裡，換檔案不會自動清除歷史。
- Sheets 保持私人，不要開啟連結分享。
- 展示頁網址知道的人都看得到（GitHub Pages 不能設觀看密碼）。頁面已加 `noindex` 降低被搜尋引擎收錄的機會，但這不是保密措施，不要在物品說明/備註放不想公開的資訊。
- GAS 免費額度適合數十～數百件物品與一般班級瀏覽量；後端冷啟動可能等 1～3 秒，展示頁會先顯示上次快取，不會空白。
- 本版不含學生登入與線上兌換；學生點數與兌換確認仍在線下進行。

## 本機測試（開發用）

```
node tests/run-tests.mjs        # GAS 後端邏輯測試（mock Sheets）
node tests/frontend-smoke.mjs   # 前端邏輯與渲染 smoke 測試
node tools/sync-seed.mjs        # 改 seed/seed.json 後同步產生 js/seed.js 與 gas/Seed.gs
```

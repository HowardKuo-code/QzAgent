# QzAgent 單字學習

背高中英文單字的小網站：內建學測／指考單字表（依 Day 1–148 分好），有選擇題、拼字、字卡三種測驗，並記錄每一次答題。架構見 [Arch.html](Arch.html)。

目前在自己的電腦上執行（不需要 AWS 帳號），之後再部署到 AWS（Lambda + API Gateway + DynamoDB）。

> **單字表出處聲明**
> 內建單字表源自大學入學考試中心《高中英文參考詞彙表》，僅供非營利的學習用途；轉載請註明出處，營利使用須取得大考中心書面同意。
> 本專案使用的文字版取自 [mahavivo/english-wordlists](https://github.com/mahavivo/english-wordlists)，並經過整理、校正。詳見 [seed/README.md](seed/README.md)。

## 安裝（Windows）

1. 安裝需要的軟體（在 PowerShell 執行，裝完後**重新開一個** PowerShell 視窗）：
   ```
   winget install --id Git.Git -e
   winget install --id OpenJS.NodeJS.LTS -e
   winget install --id EclipseAdoptium.Temurin.21.JRE -e
   ```
   其他系統：需要 Git、Node.js 22 以上、Java 17 以上。

2. 下載專案並安裝：
   ```
   git clone https://github.com/HowardKuo-code/QzAgent.git
   cd QzAgent
   npm install
   npm run setup     # 下載 DynamoDB Local（Amazon 免費的離線版資料庫）
   ```

3. 匯入單字表（只需要做一次）：
   ```
   npm run db        # 視窗 1：啟動資料庫，保持開著
   npm run seed      # 視窗 2：匯入 5,653 個單字
   ```

> 如果 Windows Defender 擋住程式（出現 Permission denied 或 ENOENT 錯誤），請把 `node.exe` 和 `java.exe` 加入「受控資料夾存取」的允許清單，或把專案放在「文件」以外的資料夾。

## 每天使用

開兩個終端機視窗，都先 `cd` 到 QzAgent 資料夾：

```
npm run db        # 視窗 1：啟動資料庫，保持開著
npm run dev       # 視窗 2：啟動網站
```

然後用瀏覽器打開 http://localhost:3000

- **單字**：依 Day 範圍、學測／指考、狀態篩選；可以編輯、刪除。
- **新增**：加入自己的單字。
- **小考**：選一天（Day），看英文選中文或看中文選英文（4 選 1）；會把題目和選項唸出來，下方是答題紀錄。

### 語音

小考畫面上按 🔊 才會唸（不會自動播放）：題目旁的 🔊 唸題目的字，上方「🔊 唸題目和選項」（或按 R）唸整題。

Day 1 的 MP3 音檔已經放在 `frontend/audio/`，任何電腦的瀏覽器都能播。其他天還沒有音檔，會改用瀏覽器內建的語音唸。

要產生更多天的音檔（需要 Windows 的內建語音，英文 Zira、中文 Hanhan，以及 ffmpeg）：

```
winget install --id Gyan.FFmpeg -e   # 轉成 MP3 用，只需裝一次
npm run tts -- 2                     # 產生 Day 2 的音檔（需開著 npm run db）
npm run tts -- 1 5                   # 產生 Day 1–5 的音檔
```

目前用的是 Windows 內建語音，音質普通，之後打算換成雲端的自然語音。

學測 3,759 字排在 Day 1–100（每天 37–38 個），指考 1,894 字排在 Day 101–148（每天 40 個）。重複執行 `npm run seed` 不會覆蓋已存在或改過的單字。

你的學習資料存在 `data/` 資料夾，只在自己的電腦上；備份就是複製這個資料夾。

## 測試

```
npm test
```

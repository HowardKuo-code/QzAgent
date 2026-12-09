# QzAgent 單字學習

記錄背過的單字、用字卡複習，並統計學了多少字。架構見 [Arch.html](Arch.html)。

目前在本機執行（不需要 AWS 帳號），之後再部署到 AWS（Lambda + API Gateway + DynamoDB）。

## 需要

- Node.js 22 以上
- Java 17 以上（執行 DynamoDB Local）

## 第一次

```
npm install
npm run setup     # 下載 DynamoDB Local 到 tools/
```

## 每天使用

開兩個終端機視窗：

```
npm run db        # 視窗 1：啟動資料庫，保持開著
npm run dev       # 視窗 2：啟動網站
```

然後打開 http://localhost:3000

資料存在 `data/` 資料夾，備份就是複製這個資料夾。

## 測試

```
npm test
```

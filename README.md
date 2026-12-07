<div align="center">

# HK.ETA

**Hong Kong Real-Time Transit · 香港實時交通到站時間**

A lightweight Progressive Web App (PWA) for near-real-time **MTR**, **Light Rail**, **MTR Bus**, **KMB / LWB**, **Citybus**, **Green Minibus**, and **New Lantao Bus** arrival times in Hong Kong.  
一款輕量級漸進式網頁應用程式（PWA），提供香港**港鐵**、**輕鐵**、**港鐵巴士**、**九巴 / 龍運**、**城巴**、**專線小巴**及**新大嶼山巴士**的實時到站時間資訊。

**[▶ Live Demo / 線上體驗](https://scmlewis.github.io/hk.eta/)**

[English](#english) · [繁體中文](#繁體中文)

</div>

---

## English

### Why HK.ETA?

Commuters shouldn't have to juggle multiple ad-heavy apps just to check when the next train, bus, or minibus leaves. **HK.ETA** brings live MTR, Light Rail, KMB/LWB, Citybus, MTR Bus, Green Minibus, and New Lantao Bus ETAs together in one fast, privacy-first PWA.

### Key Features

- **7 Hong Kong Transit Networks** — Live arrival times (HKT) for **MTR**, **Light Rail**, **MTR Bus**, **KMB / LWB**, **Citybus**, **Green Minibus (HKI / KLN / NT)**, and **New Lantao Bus (NLB)**
- **Unified Cross-Mode Search & Joint Route Badges** — Search across all operators at once, with joint KMB · Citybus route indicators
- **Interchange Line Switching** — Switch between lines directly inside MTR interchange station views
- **MTR Line Status Overview** — Live line-wide service status indicators (normal, delayed, or special arrangements)
- **Favorites** — Star frequently used stations and bus/minibus stops for one-tap access (persisted locally)
- **Nearby Stops (Privacy-First)** — Dedicated Nearby tab finds the closest MTR, Light Rail, MTR Bus, and KMB stops within 3 km locally on your device; location data is never uploaded
- **Bilingual (EN / 繁體中文)** — Instant language switching across the entire interface
- **Adjustable Font Size** — Small, Medium, and Large text options for comfortable reading
- **Installable PWA & Auto-Refresh** — Background refresh every 30 seconds via React Query, lazy-loaded transit catalogs, and Workbox service worker caching

### Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | React 19 + TypeScript |
| Bundler | Vite 7 |
| State Management | Zustand (with `localStorage` persistence) |
| Data Fetching | TanStack React Query |
| Icons | Lucide React |
| PWA / Offline | `vite-plugin-pwa` + Workbox |
| Testing | Vitest + Testing Library |

### Getting Started

```bash
npm install
npm run dev
```

### Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the local Vite dev server |
| `npm run build` | Type-check (`tsc -b`) and build for production into `dist/` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run ESLint across the codebase |
| `npm run test` | Run Vitest in watch mode |
| `npm run test:run` | Run the full test suite once |
| `npm run check:mtr-api` | Run live MTR API smoke check |
| `npm run sync:all` | Sync static route/stop catalogs (KMB, Citybus, GMB, NLB) into `public/data/` |

### Data Sources

Real-time ETA feeds are fetched directly from the Hong Kong Government Open Data APIs (`data.gov.hk`):

- **MTR**: `https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php`
- **Light Rail**: `https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule`
- **MTR Bus**: `https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule`
- **KMB / LWB**: `https://data.etabus.gov.hk/v1/transport/kmb/`
- **Citybus**: `https://rt.data.gov.hk/v2/transport/citybus/`
- **Green Minibus (GMB)**: `https://data.etagmb.gov.hk/`
- **New Lantao Bus (NLB)**: `https://rt.data.gov.hk/v2/transport/nlb/`

### Deployment

Deployed to GitHub Pages via GitHub Actions ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)). Every push to `main` automatically runs lint, tests, build, and deployment. See [DEPLOYMENT.md](DEPLOYMENT.md) for details.

### Contributing & License

Issues and pull requests are welcome! Released under the **MIT License**.

---

## 繁體中文

### 簡介

日常通勤無需在多個應用程式之間來回切換。**HK.ETA** 將**港鐵**、**輕鐵**、**巴士（九巴 / 龍運 / 城巴 / 嶼巴 / 港鐵巴士）**及**專線小巴**的實時到站時間整合於一個快速、專為手機體驗設計的介面之中。

### 主要功能

- **港鐵、輕鐵及港鐵巴士實時到站時間** — 顯示香港時間（HKT）預計到站時間、月台編號、輕鐵卡數及終點站資訊
- **轉車站快速切換路綫** — 於港鐵轉車站頁面內直接切換不同路綫的班次
- **港鐵路綫服務狀態** — 一覽各條港鐵路綫的實時服務狀態（正常、延誤或特別安排）
- **快速搜尋與目的地篩選** — 支援中英文站名、車站代碼及路綫編號搜尋，並可按終點站篩選班次
- **常用車站收藏** — 一鍵收藏常用車站，方便快速查閱（儲存於本機瀏覽器）
- **附近車站（私隱優先）** — 透過瀏覽器定位尋找 3 公里內最近的港鐵、輕鐵及巴士站；所有計算均於裝置本地完成，定位資料絕不會上傳至伺服器
- **中英雙語切換（繁體中文 / EN）** — 全介面即時切換語言
- **字體大小調整** — 提供細、中、大三種字體大小選項
- **支援 PWA 安裝與自動更新** — 透過 React Query 每 30 秒於背景自動刷新班次，並支援安裝至主畫面

### 技術架構

| 層級 | 使用技術 |
|------|----------|
| 前端框架 | React 19 + TypeScript |
| 建置工具 | Vite 7 |
| 狀態管理 | Zustand（支援 `localStorage` 本地儲存） |
| 資料請求與快取 | TanStack React Query |
| 圖示 | Lucide React |
| PWA / 離線支援 | `vite-plugin-pwa` + Workbox |
| 測試框架 | Vitest + Testing Library |

### 本地開發

```bash
npm install
npm run dev
```

### 常用指令

| 指令 | 說明 |
|------|------|
| `npm run dev` | 啟動本地開發伺服器 |
| `npm run build` | 執行 TypeScript 檢查並建置正式版本至 `dist/` |
| `npm run preview` | 於本地預覽正式建置版本 |
| `npm run lint` | 執行 ESLint 程式碼檢查 |
| `npm run test` | 以監聽模式執行 Vitest 單元測試 |
| `npm run test:run` | 單次執行完整測試套件 |
| `npm run check:mtr-api` | 執行港鐵即時 API 連線檢查 |

### 資料來源

所有實時到站資料均直接取自香港政府開放數據 API（`data.gov.hk`）：

- **港鐵**：`https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php`
- **輕鐵**：`https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule`
- **港鐵巴士**：`https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule`
- **九巴 / 龍運**：`https://data.etabus.gov.hk/v1/transport/kmb/`
- **城巴**：`https://rt.data.gov.hk/v2/transport/citybus/`
- **專線小巴**：`https://data.etagmb.gov.hk/`
- **新大嶼山巴士**：`https://rt.data.gov.hk/v2/transport/nlb/`

### 部署方式

本專案透過 GitHub Actions（[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)）自動部署至 GitHub Pages。每次推送至 `main` 分支時，系統會自動執行程式碼檢查、單元測試、建置與發佈。詳情請參閱 [DEPLOYMENT.md](DEPLOYMENT.md)。

### 參與貢獻與授權

歡迎提交 Issue 或 Pull Request 參與改進！本專案採用 **MIT License** 授權。

---

<div align="center">

If this saved you time or gave you an idea, a ⭐ on the repo is appreciated!  
如果這個工具幫到你節省時間，歡迎給專案一個 ⭐ 支持！

</div>

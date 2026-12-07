<div align="center">

# HK.ETA

**Hong Kong Real-Time Transit · 香港實時交通到站時間**

A fast, privacy-first Progressive Web App (PWA) for near-real-time **MTR**, **Light Rail**, **MTR Bus**, **KMB / LWB**, **Citybus**, **Green Minibus**, and **New Lantao Bus** arrival times in Hong Kong.  
一款快速、私隱優先的漸進式網頁應用程式（PWA），提供香港**港鐵**、**輕鐵**、**港鐵巴士**、**九巴 / 龍運**、**城巴**、**專線小巴**及**新大嶼山巴士**的實時到站時間資訊。

**[▶ Live App / 線上體驗](https://scmlewis.github.io/hk.eta/)** · **[GitHub Repository](https://github.com/scmlewis/hk.eta)**

[English](#english) · [繁體中文](#繁體中文)

</div>

---

## English

### Why HK.ETA?

Commuters shouldn't have to juggle multiple ad-heavy apps just to check when the next train, bus, or minibus leaves. **HK.ETA** brings all 7 major Hong Kong public transit networks together in one zero-backend, distraction-free PWA.

### Key Features

- **7 Hong Kong Transit Networks** — Live arrival times (HKT) for **MTR**, **Light Rail**, **MTR Bus**, **KMB / LWB**, **Citybus**, **Green Minibus (HKI / KLN / NT)**, and **New Lantao Bus (NLB)**
- **Unified Bus Experience** — Browse and search all bus operators under one **Bus** tab (with operator badges & optional sub-filters), plus a collapsible **HK Route Keypad** (`0–9` + route suffix letters)
- **Bus Route View with Inline Stop ETAs** — Linear transit spine with multi-stop inline arrival expansion (compare adjacent stops without leaving the route), **1-tap Reverse Direction (`⇄`)**, and **Nearest Stop (`📍`)** GPS snap
- **Merged Joint-Route ETAs** — Jointly operated **KMB · Citybus** cross-harbour routes (e.g. `101`, `102`, `118`, `601`, `905`) merge both operators into a single chronological arrival queue
- **Route-First Nearby (Privacy-First)** — Dedicated **Nearby** tab shows nearby MTR/Light Rail stations and deduplicated nearby bus routes with **live inline countdowns**; all GPS calculations run locally on your device and location data is never uploaded
- **0-Tap Live Favorites** — Star frequently used stations and stops to see live arrival countdowns directly on your **Favorites** dashboard
- **MTR Line Status & Interchange Switching** — Live line-wide service status indicators and one-tap line switching at interchange stations
- **Bilingual (EN / 繁體中文) & Adjustable Font Size** — Instant language toggle and Small / Medium / Large text options
- **Installable PWA & Weekly Catalog Sync** — Auto-refreshes every 30 seconds via React Query, lazy-loads transit catalogs via Workbox, and updates static route data weekly via GitHub Actions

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
| `npm run gen:brand` | Regenerate PWA icons (`192`, `512`) and `og-image.png` |

### Data Sources

Real-time ETA feeds are fetched directly from Hong Kong Government Open Data APIs (`data.gov.hk`):

- **MTR**: `https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php`
- **Light Rail**: `https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule`
- **MTR Bus**: `https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule`
- **KMB / LWB**: `https://data.etabus.gov.hk/v1/transport/kmb/`
- **Citybus**: `https://rt.data.gov.hk/v2/transport/citybus/`
- **Green Minibus (GMB)**: `https://data.etagmb.gov.hk/`
- **New Lantao Bus (NLB)**: `https://rt.data.gov.hk/v2/transport/nlb/`

### Deployment

Deployed to GitHub Pages via GitHub Actions ([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)). Every push to `main` automatically runs lint, tests, build, and deployment, while [`.github/workflows/sync-transit-data.yml`](.github/workflows/sync-transit-data.yml) refreshes static transit catalogs weekly. See [DEPLOYMENT.md](DEPLOYMENT.md) for details.

### Contributing & License

Issues and pull requests are welcome! Released under the **MIT License**.

---

## 繁體中文

### 簡介

日常通勤無需在多個充斥廣告的應用程式之間來回切換。**HK.ETA** 將香港 **7 大公共交通網絡**——**港鐵**、**輕鐵**、**港鐵巴士**、**九巴 / 龍運**、**城巴**、**專線小巴**及**新大嶼山巴士**——的實時到站時間整合於一個零後端、私隱優先的輕量級 PWA 之中。

### 主要功能

- **覆蓋全港 7 大交通網絡** — 實時顯示**港鐵**、**輕鐵**、**港鐵巴士**、**九巴 / 龍運**、**城巴**、**專線小巴（港島 / 九龍 / 新界）**及**新大嶼山巴士**的預計到站時間（HKT）
- **統一巴士搜尋及路線數字鍵盤** — 於單一「巴士」分頁搜尋全港巴士路線（附營辦商標示及篩選），並內建香港巴士路線專用數字及英文字母鍵盤
- **巴士路線視圖與即時展開車站班次** — 線性車站列表支援同時展開多個相鄰車站比較到站時間、一鍵**切換往返方向（⇄）**及 **GPS 跳至最近車站（📍）**
- **九巴 · 城巴聯營路線合併班次** — 聯營過海路線（如 `101`、`102`、`118`、`601`、`905`）自動合併兩間巴士公司的班次並按到達時間排序顯示
- **附近路線即時預報（私隱優先）** — 專屬「附近」分頁顯示附近港鐵/輕鐵站及已去重的附近巴士路線與**即時倒數時間**；所有定位計算均於裝置本地完成，絕不上傳伺服器
- **收藏即時倒數儀表板** — 收藏常用車站及巴士站後，打開「收藏」分頁即可一眼查看所有下班車倒數時間
- **港鐵服務狀態與轉車站切換** — 一覽各條港鐵路線的實時服務狀態，並於轉車站頁內快速切換不同路線
- **中英雙語切換（繁體中文 / EN）及字體大小調整** — 全介面即時切換語言，支援細、中、大三種字體大小
- **PWA 安裝與每週自動同步路線資料** — 每 30 秒於背景自動刷新班次，並透過 GitHub Actions 每週自動更新靜態路線目錄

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
| `npm run sync:all` | 同步九巴、城巴、小巴及嶼巴靜態路線目錄至 `public/data/` |
| `npm run gen:brand` | 重新生成 PWA 圖示（`192`、`512`）及 `og-image.png` |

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

本專案透過 GitHub Actions（[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)）自動部署至 GitHub Pages，並透過 [`.github/workflows/sync-transit-data.yml`](.github/workflows/sync-transit-data.yml) 每週自動更新交通路線目錄。詳情請參閱 [DEPLOYMENT.md](DEPLOYMENT.md)。

### 參與貢獻與授權

歡迎提交 Issue 或 Pull Request 參與改進！本專案採用 **MIT License** 授權。

---

<div align="center">

If this saved you time or gave you an idea, a ⭐ on the repo is appreciated!  
如果這個工具幫到你節省時間，歡迎給專案一個 ⭐ 支持！

</div>

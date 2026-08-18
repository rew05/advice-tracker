# SPECIFICATION: Valorant Tracker AI Analyst (Chrome Extension)

## 1. プロジェクト概要 (Project Overview)
- **プロジェクト名**: Valorant Tracker AI Analyst (仮)
- **概要**: ユーザーが入力したRiot IDをもちに https://tracker.gg/valorant から戦績データを自動取得し、そのデータを事前に定義したプロンプトと共にChatGPTまたはGeminiのWeb UIへ自動挿入して、試合の振り返りやアドバイスを取得するChrome拡張機能 (Manifest V3)。
- **開発方式**: Claude Code を活用した開発を前提とした仕様定義。

---

## 2. システム要件 & 技術スタック (Tech Stack)
- **プラットフォーム**: Google Chrome (Manifest V3 準拠)
- **主要技術**: HTML5, CSS3, JavaScript (ES6+) / TypeScript
- **データ通信・永続化**:
  - `chrome.storage.local`: Riot ID、選択したAIサービス、選択した分析パターンの保持
  - `chrome.tabs` / `chrome.scripting`: タブ制御およびContent Scriptの注入
- **対象サイト**:
  - データ取得元: `https://tracker.gg/valorant/*`
  - 連携先AI: `https://chatgpt.com/*`, `https://gemini.google.com/*`

---

## 3. ディレクトリ構成案 (Directory Structure)

```text
valorant-tracker-ai-extension/
├── manifest.json            # Manifest V3 設定ファイル
├── popup/
│   ├── popup.html           # UI画面 (Riot ID入力, AI選択, パターン選択, 実行ボタン)
│   ├── popup.js             # UIロジック・設定保存
│   └── popup.css            # スタイル定義
├── scripts/
│   ├── background.js        # Service Worker (タブ連携・全体フロー制御)
│   ├── tracker_scraper.js   # tracker.gg 用 Content Script (DOM取得・パース)
│   └── ai_injector.js       # ChatGPT / Gemini 用 Content Script (自動入力)
├── prompts/
│   └── prompts.json         # プロンプトテンプレート定義 (パターン別)
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

---

## 4. 機能要件 (Functional Requirements)

### 4.1. ポップアップ画面 (Popup UI)
1. **Riot ID 入力フィールド**: ユーザーネームとハッシュタグ（例: `Name#TAG`）を入力・保存。
2. **連携先AIの選択**: Radio / Dropdown (`ChatGPT` or `Gemini`)。
3. **分析パターンの選択**: Dropdown。
   - **パターン①: 1マッチ深掘り分析** (直近または指定の1試合の詳細データ)
   - **パターン②: 直近マッチ概況分析** (直近5〜10試合の勝率・傾向データ)
   - **パターン③: マップ/エージェント特化分析** (特定マップでのパフォーマンスデータ)
4. **解析実行ボタン**: クリックでバックグラウンドスクリプトへ処理要求を送信。

### 4.2. データ取得 (Tracker Scraper)
- バックグラウンドからの指令に基づき、`tracker.gg/valorant/profile/riot/{Name}%23{TAG}/overview` または対象マッチページへアクセス/通信。
- DOM要素から以下の情報をパースし、JSON形式で返す。

#### データモデル例 (パターン①: 1マッチ詳細)
```json
{
  "match_info": {
    "map": "Haven",
    "agent": "Jett",
    "result": "Defeat (11-13)",
    "score": "265",
    "kda": "20/17/4",
    "kd_ratio": 1.18,
    "adr": 168.5,
    "hs_percent": "24%",
    "first_bloods": 5,
    "first_deaths": 4,
    "econ_rating": 62
  },
  "team_composition": {
    "allies": ["Jett", "Omen", "Sova", "Killjoy", "Breach"],
    "opponents": ["Reyna", "Clove", "Fade", "Cypher", "KAY/O"]
  }
}
```

### 4.3. AI自動入力 (AI Injector - 方式A)
1. バックグラウンドスクリプトが選択されたAIサービス（`chatgpt.com` または `gemini.google.com`）の新しいタブを開く。
2. 対象タブのDOM読み込み完了を待機し、`ai_injector.js` を実行。
3. 入力エリア (`textarea` や `contenteditable` 要素) を特定し、組み立てた「プロンプト + JSONデータ」を自動入力。
4. （オプション）送信ボタンを自動発火、またはユーザーが内容を確認して手動で送信できるようにフォーカスをセット。

### 4.4. プロンプトテンプレート (Prompt Management)
`prompts/prompts.json` にてパターン毎のメッセージを管理。

```json
{
  "pattern_1": {
    "title": "1マッチ深掘り分析",
    "template": "あなたはValorantのプロコーチです。以下の1マッチのスタッツを元に、撃ち合い・立ち回り・改善点（具体的に1〜2点）をアドバイスしてください。\n\n【マッチデータ】\n{{MATCH_DATA}}"
  },
  "pattern_2": {
    "title": "直近マッチ概況分析",
    "template": "あなたはValorantのデータアナリストです。直近の複数マッチの傾向から、現在の調子や強み・弱みを分析してください。\n\n【直近データ】\n{{MATCH_DATA}}"
  }
}
```

---

## 5. データフロー (Data Flow Architecture)

1. **[User]** Popupで Riot ID・AI・パターンを選択し「解析開始」をクリック。
2. **[Popup]** 入力値を `chrome.storage.local` に保存し、`background.js` にメッセージ送信 (`action: "START_ANALYSIS"`).
3. **[Background]** Tracker.gg の対象URL（例: `https://tracker.gg/valorant/profile/riot/...`）のタブを開く（またはバックグラウンド通信）。
4. **[Tracker Scraper]** DOMから戦績を抽出して `background.js` へ返却。
5. **[Background]** `prompts.json` からテンプレートを取得し、抽出データを埋め込んでプロンプト文字列を作成。
6. **[Background]** 選択されたAI (ChatGPT/Gemini) のタブを開き、URLへ遷移。
7. **[AI Injector]** AIページの入力フォームにプロンプトテキストを挿入・フォーカス設定。

---

## 6. Manifest.json 仕様要件

```json
{
  "manifest_version": 3,
  "name": "Valorant Tracker AI Analyst",
  "version": "1.0.0",
  "description": "Valorant Trackerのデータを取得し、ChatGPT/Geminiに分析を依頼する拡張機能",
  "permissions": [
    "storage",
    "activeTab",
    "scripting",
    "tabs"
  ],
  "host_permissions": [
    "https://tracker.gg/*",
    "https://chatgpt.com/*",
    "https://gemini.google.com/*"
  ],
  "action": {
    "default_popup": "popup/popup.html",
    "default_icon": "icons/icon48.png"
  },
  "background": {
    "service_worker": "scripts/background.js"
  }
}
```

---

## 7. Claude Code での実装ロードマップ (Instructions for Claude Code)

Claude Code で実装を進める際は、以下のステップ順にプロンプトを出して段階的に構築してください。

- **Phase 1**: `manifest.json` と基本ディレクトリ構造、`popup.html` / `popup.js` (設定値の保存と読み込み機能) の作成。
- **Phase 2**: `scripts/tracker_scraper.js` の実装。Tracker.gg のDOM構造解析とJSON出力ロジック作成。
- **Phase 3**: `prompts/prompts.json` の用意と `background.js` でのデータ統合・テンプレート置換ロジックの構築。
- **Phase 4**: `scripts/ai_injector.js` の実装。ChatGPT (chatgpt.com) および Gemini (gemini.google.com) の入力要素（DOM Selector）へのテキスト挿入とイベン発火の実装。
- **Phase 5**: 全体の疎通テスト・エラーハンドリング（DOM要素が見つからない場合のフォールバック等）。

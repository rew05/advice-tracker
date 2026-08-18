const TRACKER_URL_PATTERN = /^https:\/\/tracker\.gg\/valorant\//;

const PATTERN_HINTS = {
  pattern_1: "対象ページ: 1試合の詳細（マッチ）ページを開いた状態にしてください。",
  pattern_2: "対象ページ: プロフィールの試合履歴（Matches）一覧ページを開いた状態にしてください。",
  pattern_3: "対象ページ: プロフィールのOverviewページ（「Top Maps」ウィジェットが表示されるページ）を開いた状態にしてください。",
};

const STAGE_MESSAGES = {
  scraping: "tracker.gg から戦績データを取得しています…",
  scrape_error: "戦績データの取得に失敗しました。ページの内容をご確認ください。",
  building_prompt: "プロンプトを生成しています…",
  opening_ai_tab: "AIサービスのタブを開いています…",
  waiting_ai_load: "AIサービスの読み込みを待っています…",
  injecting: "プロンプトを入力しています…",
  done: "送信が完了しました。",
  send_failed: "入力は完了しましたが、送信ボタンが見つかりませんでした。AIタブで手動送信してください。",
  inject_failed: "入力欄が見つかりませんでした。下のプロンプトを手動で貼り付けてください。",
};

const tabCheckEl = document.getElementById("tab-check");
const formEl = document.getElementById("analysis-form");
const runButton = document.getElementById("run-button");
const riotIdInput = document.getElementById("riot-id");
const patternSelect = document.getElementById("pattern");
const patternHintEl = document.getElementById("pattern-hint");
const statusEl = document.getElementById("status");
const statusTextEl = document.getElementById("status-text");
const fallbackEl = document.getElementById("fallback");
const fallbackTextEl = document.getElementById("fallback-text");
const copyButton = document.getElementById("copy-button");

let activeTabId = null;

function updatePatternHint() {
  patternHintEl.textContent = PATTERN_HINTS[patternSelect.value] || "";
}

function renderStatus(status) {
  if (!status || !status.stage || status.stage === "idle") {
    statusEl.hidden = true;
    fallbackEl.hidden = true;
    return;
  }

  statusEl.hidden = false;
  const detailMessage = status.detail && typeof status.detail === "object" ? status.detail.detail : null;
  statusTextEl.textContent =
    detailMessage || STAGE_MESSAGES[status.stage] || status.message || status.stage;

  const needsFallback = (status.stage === "inject_failed" || status.stage === "send_failed") && status.promptText;
  if (needsFallback) {
    fallbackEl.hidden = false;
    fallbackTextEl.value = status.promptText;
  } else {
    fallbackEl.hidden = true;
  }
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const isTrackerTab = !!tab && TRACKER_URL_PATTERN.test(tab.url || "");

  if (!isTrackerTab) {
    tabCheckEl.hidden = false;
    runButton.disabled = true;
  } else {
    activeTabId = tab.id;
  }

  const stored = await chrome.storage.local.get("riotId");
  if (stored.riotId) {
    riotIdInput.value = stored.riotId;
  }

  const session = await chrome.storage.session.get("analysisStatus");
  renderStatus(session.analysisStatus);

  updatePatternHint();
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "session" && changes.analysisStatus) {
    renderStatus(changes.analysisStatus.newValue);
  }
});

patternSelect.addEventListener("change", updatePatternHint);

copyButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(fallbackTextEl.value);
  copyButton.textContent = "コピーしました";
  setTimeout(() => {
    copyButton.textContent = "コピー";
  }, 1500);
});

formEl.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (activeTabId == null) return;

  const riotId = riotIdInput.value.trim();
  await chrome.storage.local.set({ riotId });

  const aiService = formEl.querySelector('input[name="aiService"]:checked').value;
  const pattern = patternSelect.value;

  await chrome.storage.session.set({
    analysisStatus: {
      stage: "scraping",
      updatedAt: Date.now(),
    },
  });

  chrome.runtime.sendMessage({
    action: "START_ANALYSIS",
    tabId: activeTabId,
    pattern,
    aiService,
  });
});

init();

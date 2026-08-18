import {
  MAP_NAMES,
  AGENT_NAMES,
  STAT_LABEL_PATTERNS,
  RESULT_PATTERN,
  SCORE_LINE_PATTERN,
  KDA_TRIPLET_PATTERN,
  PERCENT_PATTERN,
  MATCH_COUNT_PATTERN,
  TOP_MAPS_WIDGET_SELECTORS,
  MATCH_DETAIL_SELECTORS,
  MATCHES_LIST_SELECTORS,
  AI_SELECTORS,
} from "./selectors.js";
import { scrapeTrackerPage } from "./tracker_scraper.js";
import { injectPrompt } from "./ai_injector.js";

const AI_URLS = {
  chatgpt: "https://chatgpt.com/",
  gemini: "https://gemini.google.com/app",
};

const AI_HOSTS = {
  chatgpt: "chatgpt.com",
  gemini: "gemini.google.com",
};

const TRACKER_SELECTOR_PAYLOAD = {
  mapNames: MAP_NAMES,
  agentNames: AGENT_NAMES,
  statLabelPatterns: STAT_LABEL_PATTERNS,
  resultPattern: RESULT_PATTERN,
  scoreLinePattern: SCORE_LINE_PATTERN,
  kdaTripletPattern: KDA_TRIPLET_PATTERN,
  percentPattern: PERCENT_PATTERN,
  matchCountPattern: MATCH_COUNT_PATTERN,
  topMapsWidget: TOP_MAPS_WIDGET_SELECTORS,
  matchDetail: MATCH_DETAIL_SELECTORS,
  matchesList: MATCHES_LIST_SELECTORS,
};

function pendingKey(tabId) {
  return `pending_${tabId}`;
}

async function setStatus(status) {
  await chrome.storage.session.set({
    analysisStatus: { ...status, updatedAt: Date.now() },
  });
}

async function buildPrompt(pattern, data) {
  const url = chrome.runtime.getURL("prompts/prompts.json");
  const templates = await fetch(url).then((r) => r.json());
  const entry = templates[pattern];
  if (!entry) throw new Error(`Unknown prompt pattern: ${pattern}`);
  return entry.template.replace("{{MATCH_DATA}}", JSON.stringify(data, null, 2));
}

async function handleStartAnalysis({ tabId, pattern, aiService }) {
  try {
    await setStatus({ stage: "scraping", pattern, aiService });

    const { riotId } = await chrome.storage.local.get("riotId");

    const [scrapeInjection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: scrapeTrackerPage,
      args: [pattern, TRACKER_SELECTOR_PAYLOAD, riotId || null],
    });
    const data = scrapeInjection && scrapeInjection.result;

    if (!data || data.error) {
      await setStatus({ stage: "scrape_error", pattern, aiService, detail: data });
      return;
    }

    await setStatus({ stage: "building_prompt", pattern, aiService });
    const promptText = await buildPrompt(pattern, data);

    await setStatus({ stage: "opening_ai_tab", pattern, aiService });
    const newTab = await chrome.tabs.create({ url: AI_URLS[aiService], active: true });

    await chrome.storage.session.set({
      [pendingKey(newTab.id)]: { promptText, aiService },
    });
    await setStatus({ stage: "waiting_ai_load", pattern, aiService });
  } catch (err) {
    await setStatus({
      stage: "scrape_error",
      pattern,
      aiService,
      detail: String((err && err.message) || err),
    });
  }
}

async function handlePendingAiTab(tabId) {
  const key = pendingKey(tabId);
  const store = await chrome.storage.session.get(key);
  const pending = store[key];
  if (!pending) return;
  await chrome.storage.session.remove(key);

  await setStatus({ stage: "injecting", aiService: pending.aiService });

  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId },
      func: injectPrompt,
      args: [pending.promptText, AI_SELECTORS[pending.aiService], true],
    });
    const result = injection && injection.result;

    if (result && result.success && result.sent) {
      await setStatus({ stage: "done", aiService: pending.aiService });
    } else if (result && result.success) {
      await setStatus({
        stage: "send_failed",
        aiService: pending.aiService,
        promptText: pending.promptText,
      });
    } else {
      await setStatus({
        stage: "inject_failed",
        aiService: pending.aiService,
        promptText: pending.promptText,
      });
    }
  } catch (err) {
    await setStatus({
      stage: "inject_failed",
      aiService: pending.aiService,
      promptText: pending.promptText,
      detail: String((err && err.message) || err),
    });
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.action === "START_ANALYSIS") {
    handleStartAnalysis(message);
  }
  return false;
});

// Registered at module load (not inside the request handler) so it survives service-worker
// restarts between tab creation and the AI site finishing its load — the actual wait for the
// SPA's composer to mount happens inside the injected content-script function, not here.
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete") return;
  if (!tab.url) return;
  const isAiHost = Object.values(AI_HOSTS).some((host) => tab.url.includes(host));
  if (!isAiHost) return;
  handlePendingAiTab(tabId).catch((err) => console.error("AI tab injection failed", err));
});

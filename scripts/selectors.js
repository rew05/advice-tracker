// tracker.gg is a React app with hashed/obfuscated CSS class names that churn on every
// deploy, and automated fetches are blocked by Cloudflare (403) so the live DOM can't be
// pre-inspected from this environment. Rather than guessing class names, scraping matches
// on human-readable label text, map names, and agent names, which are far more stable.

export const MAP_NAMES = [
  "Ascent", "Bind", "Breeze", "Fracture", "Haven", "Icebox",
  "Lotus", "Pearl", "Split", "Sunset", "Abyss", "Corrode", "Summit",
];

// Confirmed via live DOM inspection (2026-08-18): the profile Overview page's "Top Maps"
// widget. Structure is stable and specific, so it's tried first; the generic label/text
// heuristics below remain as a fallback for pages where this widget isn't present.
export const TOP_MAPS_WIDGET_SELECTORS = {
  row: ".top-maps__maps-map",
  name: ".name",
  winRateValue: ".info .value",
  recordLabel: ".info .label",
};

// Confirmed via live DOM inspection (2026-08-18): an individual match detail page
// (tracker.gg/valorant/match/{id}). The scoreboard (".vm-table") renders one ".st" block
// per team; each block's ".st-header" columns line up positionally with each player row's
// ".st-content__item-value" columns (Match Rank, TRS, ACS, K, D, A, +/-, K/D, DDΔ, ADR,
// HS%, KAST, FK, FD, MK), so columns are read by label rather than assumed index order.
export const MATCH_DETAIL_SELECTORS = {
  mapName: ".vm-header-info .trn-match-drawer__header-value",
  teamScoreBlocks: ".vm-header-score .trn-match-drawer__header-block--center",
  teamScoreLabel: ".trn-match-drawer__header-label",
  teamScoreValue: ".trn-match-drawer__header-value",
  teamContainers: ".vm-table .st",
  headerItems: ".st-header > .st__item",
  headerLabel: ".label",
  teamNameFirstSpan: ".label > span:first-child",
  playerRows: ".st-content__item",
  playerColumnItems: ":scope > .st__item.st-content__item-value",
  playerUsername: ".trn-ign__username",
  playerDiscriminator: ".trn-ign__discriminator",
  playerAgentImg: "img[alt]",
  columnValue: ".value",
};

// Confirmed via live DOM inspection (2026-08-18): the profile "Matches" list page. Each
// row carries its own win/loss/draw result as a CSS modifier class ("v3-match-row--loss"),
// which is more reliable than text-pattern matching.
export const MATCHES_LIST_SELECTORS = {
  row: ".v3-match-row",
  resultClassPrefix: "v3-match-row--",
  mapNameSpan: "span.capitalize",
  chip: ".v3-chip",
  agentImg: "img[alt]",
  statBlock: ".stat-ver",
  statLabel: ".stat-name, .name",
  statList: ".stat-list",
  statListValue: ".value",
  statValue: ".stat-value, .value",
  teamValueSpan: "[class*='text-valorant-team-']",
};

export const AGENT_NAMES = [
  "Astra", "Breach", "Brimstone", "Chamber", "Clove", "Cypher", "Deadlock",
  "Fade", "Gekko", "Harbor", "Iso", "Jett", "KAY/O", "Killjoy", "Neon",
  "Omen", "Phoenix", "Raze", "Reyna", "Sage", "Skye", "Sova", "Tejo",
  "Viper", "Vyse", "Waylay", "Yoru",
];

// Regex *source strings* (no literal /slashes/ or flags) — chrome.scripting.executeScript
// passes these as `args`, and reconstructing `new RegExp(source, "i")` inside the injected
// function is more predictable across the structured-clone boundary than passing RegExp
// instances directly.
export const STAT_LABEL_PATTERNS = {
  kda: ["^k\\/d\\/a$", "^kda$"],
  kdRatio: ["^k\\/d$"],
  adr: ["^adr$", "^damage\\/round$"],
  hsPercent: ["^hs%$", "^headshot%?$"],
  score: ["^score$", "^combat score$", "^acs$"],
  firstBloods: ["^first bloods?$", "^fb$"],
  firstDeaths: ["^first deaths?$", "^fd$"],
  econRating: ["^econ(\\s*rating)?$"],
};

export const RESULT_PATTERN = "\\b(victory|defeat|draw)\\b";
export const SCORE_LINE_PATTERN = "\\b(\\d{1,2})\\s*[-:]\\s*(\\d{1,2})\\b";
export const KDA_TRIPLET_PATTERN = "\\b(\\d{1,3})\\s*\\/\\s*(\\d{1,3})\\s*\\/\\s*(\\d{1,3})\\b";
export const PERCENT_PATTERN = "\\b(\\d{1,3}(?:\\.\\d+)?)\\s*%";
export const MATCH_COUNT_PATTERN = "\\b(\\d+)\\s*(matches|games)\\b";

// AI chat input/send-button candidates, ordered most-specific to most-generic.
// Prefer stable semantic attributes (role, aria-label, data-testid) over CSS-in-JS class names.
export const AI_SELECTORS = {
  chatgpt: {
    input: [
      "#prompt-textarea",
      'div[contenteditable="true"][id="prompt-textarea"]',
      'div[contenteditable="true"][data-testid*="prompt" i]',
      'form div[contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    sendButton: [
      'button[data-testid="send-button"]',
      'button[aria-label*="send" i]',
      'form button[type="submit"]',
    ],
  },
  gemini: {
    input: [
      "rich-textarea .ql-editor",
      'div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][aria-label*="prompt" i]',
      'div[contenteditable="true"]',
    ],
    sendButton: [
      'button[aria-label*="send" i]',
      'button[aria-label*="submit" i]',
      'button[mattooltip*="send" i]',
    ],
  },
};

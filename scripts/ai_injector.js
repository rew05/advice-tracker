// Injected via chrome.scripting.executeScript({ func: injectPrompt }) into the ChatGPT/Gemini
// tab. Must stay self-contained for the same reason as tracker_scraper.js: no closures over
// background.js state, only the args passed in.
export async function injectPrompt(promptText, selectors, autoSend) {
  function queryDeep(selectorList) {
    for (const sel of selectorList) {
      const found = document.querySelector(sel);
      if (found) return found;
    }
    // Gemini's rich-textarea can live behind shadow DOM; a light-DOM query alone may miss it.
    for (const host of document.querySelectorAll("*")) {
      if (!host.shadowRoot) continue;
      for (const sel of selectorList) {
        const found = host.shadowRoot.querySelector(sel);
        if (found) return found;
      }
    }
    return null;
  }

  async function waitFor(selectorList, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const el = queryDeep(selectorList);
      if (el) return el;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return null;
  }

  async function waitUntilEnabled(button, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const disabled = button.disabled || button.getAttribute("aria-disabled") === "true";
      if (!disabled) return true;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return false;
  }

  // ChatGPT (ProseMirror) and Gemini (Angular) both keep editor state separate from raw
  // DOM, so writing textContent directly desyncs it and the send button stays disabled.
  // execCommand('insertText', ...) drives the real browser text-insertion pipeline, which
  // is what these editors' input handling actually listens to.
  function insertText(el, text) {
    el.focus();
    document.execCommand("selectAll", false, undefined);
    const inserted = document.execCommand("insertText", false, text);
    if (!inserted) {
      el.textContent = text;
      el.dispatchEvent(
        new InputEvent("beforeinput", { bubbles: true, composed: true, inputType: "insertText", data: text })
      );
      el.dispatchEvent(
        new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: text })
      );
    }
  }

  const inputEl = await waitFor(selectors.input, 15000);
  if (!inputEl) return { success: false, reason: "INPUT_NOT_FOUND" };

  insertText(inputEl, promptText);

  if (!autoSend) return { success: true, sent: false };

  const sendBtn = await waitFor(selectors.sendButton, 5000);
  if (!sendBtn) return { success: true, sent: false, reason: "SEND_BUTTON_NOT_FOUND" };

  await waitUntilEnabled(sendBtn, 5000);
  sendBtn.click();
  return { success: true, sent: true };
}

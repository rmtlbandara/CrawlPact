/* global chrome */
// Runs only when a person clicks the button. The address goes after "#", so the browser does not
// send it to a server. The page fills in its form and the person decides to start the check.
chrome.action.onClicked.addListener((tab) => {
  let site = "";
  try {
    const url = new URL(tab.url ?? "");
    if (url.protocol === "https:" || url.protocol === "http:")
      site = `#site=${encodeURIComponent(url.origin)}`;
  } catch {
    // A tab without a web address opens the empty form.
  }
  chrome.tabs.create({ url: `https://crawlpact.com/check/${site}` });
});

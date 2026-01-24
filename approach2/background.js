// background.js - Service worker that relays messages between popup and content script

// Forward progress/complete/error messages from content script to popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.tab && (message.type === 'progress' || message.type === 'complete' || message.type === 'error')) {
    // Broadcast to popup (if open)
    chrome.runtime.sendMessage(message).catch(() => {
      // Popup not open, ignore
    });
  }
  return false;
});
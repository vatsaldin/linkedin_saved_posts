/**
 * LinkedIn Saved Posts Exporter - Background Service Worker
 * Version: 2.9.5
 * 
 * Uses shared extraction.js for all extraction logic
 * Only handles auto-resume after page reload
 */

// Track which tabs are currently extracting to prevent duplicates
const extractingTabs = new Set();

// Listen for tab updates (page load complete)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // Only act when page is fully loaded
  if (changeInfo.status !== 'complete') return;
  
  // Only act on LinkedIn saved posts page
  if (!tab.url || !tab.url.includes('linkedin.com/my-items/saved-posts')) return;
  
  // Prevent duplicate extractions
  if (extractingTabs.has(tabId)) {
    console.log('Auto-resume skipped: Extraction already running on tab ' + tabId);
    return;
  }
  
  try {
    // Check if auto-extract was active AND user didn't manually stop
    const result = await chrome.storage.local.get(['autoExtractActive', 'userStopped']);
    
    if (result.userStopped) {
      console.log('Auto-resume skipped: User manually stopped extraction');
      await chrome.storage.local.set({ 
        autoExtractActive: false, 
        userStopped: false 
      });
      return;
    }
    
    if (result.autoExtractActive) {
      console.log('Auto-resume: Page reloaded, resuming extraction on tab ' + tabId);
      
      // Mark this tab as extracting
      extractingTabs.add(tabId);
      
      // Wait for page to fully render and extraction.js to load
      await new Promise(r => setTimeout(r, 3000));
      
      // Clean up existing controls using shared function
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tabId },
          func: () => {
            if (window.LinkedInExtractor && window.LinkedInExtractor.cleanup) {
              window.LinkedInExtractor.cleanup();
            }
          }
        });
      } catch (e) {
        console.log('Cleanup skipped:', e.message);
      }
      
      // Inject floating controls using shared function
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: () => {
          if (window.LinkedInExtractor && window.LinkedInExtractor.injectUI) {
            window.LinkedInExtractor.injectUI();
          } else {
            console.error('LinkedInExtractor not found - extraction.js may not be loaded');
          }
        }
      });
      
      // Run extraction using shared function
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: () => {
          if (window.LinkedInExtractor && window.LinkedInExtractor.run) {
            return window.LinkedInExtractor.run();
          } else {
            console.error('LinkedInExtractor.run not found');
            return null;
          }
        }
      });
      
      // Remove from extracting set when done
      extractingTabs.delete(tabId);
    }
  } catch (error) {
    extractingTabs.delete(tabId);
    
    const errorMsg = error.message || '';
    
    // These errors are EXPECTED during hard page refresh
    if (errorMsg.includes('Frame with ID') || 
        errorMsg.includes('removed') ||
        errorMsg.includes('No frame') ||
        errorMsg.includes('target closed') ||
        errorMsg.includes('Cannot access')) {
      console.log('Frame context lost (expected during page reload) - will retry on next load');
      return;
    }
    
    console.error('Auto-resume error:', error);
    chrome.storage.local.set({ autoExtractActive: false, userStopped: false });
  }
});

// Clean up when tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  extractingTabs.delete(tabId);
});

console.log('LinkedIn Saved Posts Exporter background.js loaded (v2.9.5)');

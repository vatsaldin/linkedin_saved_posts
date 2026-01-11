/**
 * LinkedIn Saved Posts Exporter - Popup Script
 * Version: 2.5.0
 * 
 * IMPORTANT: Uses chrome.storage.local for data sharing between popup and content script.
 * IndexedDB cannot be shared between extension popup (chrome-extension:// origin) and 
 * content scripts (linkedin.com origin).
 */

let extractedPosts = [];
let isExtracting = false;

// Initialize and load data on popup open
async function initializePopup() {
  try {
    // Initialize extension's IndexedDB for local caching
    await postsDB.init();
    
    // Sync from chrome.storage (where content script saves data)
    await syncFromChromeStorage();
    
    // Load posts from extension's IndexedDB
    extractedPosts = await postsDB.getAllPosts();
    const stats = await postsDB.getStats();
    
    updateStats();
    
    if (stats.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(stats.lastExtraction).toLocaleString();
    }
    
    // Load log statistics (non-blocking - don't let failures stop initialization)
    try {
      await updateLogStats();
    } catch (logError) {
      console.warn('Log stats loading failed (non-critical):', logError);
    }
    
    console.log(`Loaded ${extractedPosts.length} posts from cache`);
    
  } catch (error) {
    console.error('Error initializing popup:', error);
    fallbackToChromeStorage();
  }
}

// Sync posts from chrome.storage (content script saves here)
async function syncFromChromeStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts', 'lastExtraction'], async (result) => {
      if (result.linkedinPosts && result.linkedinPosts.length > 0) {
        console.log(`Found ${result.linkedinPosts.length} posts in chrome.storage`);
        
        // Add to extension's IndexedDB
        const dbResult = await postsDB.addPosts(result.linkedinPosts);
        console.log('Synced to IndexedDB:', dbResult);
        
        if (result.lastExtraction) {
          await postsDB.setMetadata('lastExtraction', result.lastExtraction);
        }
      }
      resolve();
    });
  });
}

// Fallback to chrome.storage if IndexedDB fails
function fallbackToChromeStorage() {
  chrome.storage.local.get(['linkedinPosts', 'lastExtraction'], (result) => {
    extractedPosts = result.linkedinPosts || [];
    updateStats();
    
    if (result.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(result.lastExtraction).toLocaleString();
    }
  });
}

// Check if on correct page
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs[0];
  if (!tab.url.includes('linkedin.com/my-items/saved-posts')) {
    document.getElementById('warning').classList.add('show');
    disableButtons();
  }
});

// Event listeners
document.getElementById('extractBtn').addEventListener('click', extractPosts);
document.getElementById('autoScrollBtn').addEventListener('click', autoScrollAndExtract);
document.getElementById('exportJsonBtn').addEventListener('click', () => exportData('json'));
document.getElementById('exportCsvBtn').addEventListener('click', () => exportData('csv'));
document.getElementById('exportMdBtn').addEventListener('click', () => exportData('md'));
document.getElementById('clearBtn').addEventListener('click', clearData);
document.getElementById('viewLogsBtn').addEventListener('click', toggleLogsPanel);
document.getElementById('exportLogsBtn').addEventListener('click', exportLogs);
document.getElementById('clearLogsBtn').addEventListener('click', clearLogs);

// Tab filtering for logs
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', (e) => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    e.target.classList.add('active');
    loadLogs(e.target.dataset.filter);
  });
});

// Initialize on load
initializePopup();

function disableButtons() {
  document.querySelectorAll('.button').forEach(btn => {
    if (btn.id !== 'clearBtn' && btn.id !== 'exportJsonBtn' && 
        btn.id !== 'exportCsvBtn' && btn.id !== 'exportMdBtn') {
      btn.disabled = true;
    }
  });
}

function showStatus(message, type) {
  const status = document.getElementById('status');
  status.textContent = message;
  status.className = `status ${type} show`;
}

function showProgress(show) {
  const progress = document.getElementById('progress');
  progress.classList.toggle('show', show);
}

function updateStats() {
  document.getElementById('postCount').textContent = extractedPosts.length;
}

// Refresh stats from chrome.storage and IndexedDB
async function refreshStats() {
  try {
    await syncFromChromeStorage();
    extractedPosts = await postsDB.getAllPosts();
    const stats = await postsDB.getStats();
    
    document.getElementById('postCount').textContent = stats.totalPosts;
    
    if (stats.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(stats.lastExtraction).toLocaleString();
    }
    
    console.log(`Stats refreshed: ${stats.totalPosts} posts`);
  } catch (error) {
    console.error('Error refreshing stats:', error);
  }
}

async function extractPosts() {
  showStatus('Extracting posts from page...', 'info');
  showProgress(true);
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractAndSavePosts
    });
    
    showProgress(false);
    
    if (results && results[0] && results[0].result) {
      const result = results[0].result;
      console.log('Extraction result:', result);
      
      // Sync and refresh stats
      await refreshStats();
      
      showStatus(`✅ Extracted ${result.newCount} new posts! (${result.duplicateCount} duplicates) Total: ${extractedPosts.length}`, 'success');
    } else {
      showStatus('❌ No posts found. Make sure you\'re on the saved posts page.', 'error');
    }
  } catch (error) {
    showProgress(false);
    console.error('Extraction error:', error);
    showStatus('❌ Error: ' + error.message, 'error');
  }
}

async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'info');
    return;
  }
  
  isExtracting = true;
  showStatus('Auto-scrolling and extracting...', 'info');
  showProgress(true);
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    // Set flag that we're in auto-extract mode (for auto-resume after reload)
    // Do this FIRST before any potentially failing operations
    await chrome.storage.local.set({ 
      autoExtractActive: true,
      autoExtractTabId: tab.id 
    });
    
    // Try to log (non-blocking - don't let logging failures stop extraction)
    try {
      await postsDB.startNewSession();
      await postsDB.logInfo('Auto-scroll extraction started', { tabId: tab.id, url: tab.url });
    } catch (logError) {
      console.warn('Logging failed (non-critical):', logError);
    }
    
    // Inject floating controls first
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectFloatingControls
    });
    
    // Run auto-scroll extraction
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: autoScrollAndExtractAll
    });
    
    isExtracting = false;
    showProgress(false);
    
    // Clear auto-extract flag on successful completion
    await chrome.storage.local.set({ autoExtractActive: false });
    
    // Sync and refresh stats
    await refreshStats();
    
    if (results && results[0] && results[0].result) {
      const result = results[0].result;
      
      // Log extraction result (non-blocking)
      try {
        await postsDB.logExtraction('Extraction completed', {
          newPosts: result.newCount,
          totalPosts: result.total
        });
      } catch (logError) {
        console.warn('Logging failed (non-critical):', logError);
      }
      
      showStatus(`✅ Done! ${result.newCount} new posts. Total: ${extractedPosts.length}`, 'success');
    } else {
      showStatus(`✅ Done! Total: ${extractedPosts.length} posts`, 'success');
    }
  } catch (error) {
    isExtracting = false;
    showProgress(false);
    
    // Always try to sync - data may have been saved before crash
    await refreshStats();
    
    console.error('Auto-scroll error:', error);
    
    // Handle page crash - trigger auto-reload
    if (error.message.includes('Frame with ID') || 
        error.message.includes('removed') ||
        error.message.includes('No frame') ||
        error.message.includes('target closed') ||
        error.message.includes('Receiving end does not exist')) {
      
      // Log the crash (non-blocking)
      try {
        await postsDB.logCrash('Page crashed during extraction', {
          errorMessage: error.message,
          postCount: extractedPosts.length
        });
      } catch (logError) {
        console.warn('Crash logging failed (non-critical):', logError);
      }
      
      showStatus(`🔄 Page crashed. Reloading to continue... (${extractedPosts.length} saved)`, 'info');
      
      // Auto-reload the tab
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url.includes('linkedin.com/my-items/saved-posts')) {
          // Keep auto-extract flag active for resume
          await chrome.storage.local.set({ autoExtractActive: true });
          
          // Log the auto-reload (non-blocking)
          try {
            await postsDB.logReload('Auto-reload after crash', {
              postsSaved: extractedPosts.length
            });
          } catch (logError) {
            console.warn('Reload logging failed (non-critical):', logError);
          }
          
          chrome.tabs.reload(tab.id);
        }
      } catch (reloadError) {
        try {
          await postsDB.logError('Failed to auto-reload', reloadError);
        } catch (logError) {
          console.warn('Error logging failed (non-critical):', logError);
        }
        console.error('Could not auto-reload:', reloadError);
        showStatus(`⚠️ ${extractedPosts.length} posts saved. Please reload page manually.`, 'info');
      }
    } else {
      // Log other errors (non-blocking)
      try {
        await postsDB.logError('Extraction error', error);
      } catch (logError) {
        console.warn('Error logging failed (non-critical):', logError);
      }
      showStatus('❌ Error: ' + error.message, 'error');
    }
  }
}

// Check if we should auto-resume extraction after page load
async function checkAutoResume() {
  try {
    const result = await chrome.storage.local.get(['autoExtractActive', 'linkedinPosts']);
    
    if (result.autoExtractActive) {
      const postCount = (result.linkedinPosts || []).length;
      console.log(`Auto-resume: Found ${postCount} posts, continuing extraction...`);
      
      // Small delay to let page fully load
      showStatus(`🔄 Resuming extraction... (${postCount} posts saved)`, 'info');
      
      setTimeout(() => {
        autoScrollAndExtract();
      }, 2000);
    }
  } catch (error) {
    console.error('Auto-resume check failed:', error);
  }
}

// Call auto-resume check on popup load
checkAutoResume();

// =====================================================
// URL EXTRACTION FUNCTIONS
// =====================================================

function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  const matches = text.match(urlPattern) || [];
  return [...new Set(matches.map(url => url.replace(/[.,;:!?)}\]]+$/, '')))];
}

function enrichPostsWithUrls(posts) {
  return posts.map(post => ({
    ...post,
    extractedUrls: extractUrlsFromText(post.postText)
  }));
}

// =====================================================
// EXPORT FUNCTIONS
// =====================================================

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('⚠️ No posts to export', 'error');
    return;
  }

  let content, mimeType, filename;
  const timestamp = new Date().toISOString().split('T')[0];

  switch(format) {
    case 'json':
      const enrichedPostsJson = enrichPostsWithUrls(extractedPosts);
      content = JSON.stringify(enrichedPostsJson, null, 2);
      mimeType = 'application/json';
      filename = `linkedin_saved_posts_${timestamp}.json`;
      break;
    
    case 'csv':
      content = convertToCSV(extractedPosts);
      mimeType = 'text/csv';
      filename = `linkedin_saved_posts_${timestamp}.csv`;
      break;
    
    case 'md':
      content = convertToMarkdown(extractedPosts);
      mimeType = 'text/markdown';
      filename = `linkedin_saved_posts_${timestamp}.md`;
      break;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);

  showStatus(`✅ Exported ${extractedPosts.length} posts as ${format.toUpperCase()}`, 'success');
}

function convertToCSV(posts) {
  const enrichedPosts = enrichPostsWithUrls(posts);
  
  const headers = ['Author', 'Author Title', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Likes', 'Comments', 'Reposts', 'Hashtags', 'Image URLs', 'Extracted URLs', 'Extracted Date'];
  
  const escape = (str) => {
    if (str === null || str === undefined) return '';
    return `"${String(str).replace(/"/g, '""')}"`;
  };

  const rows = enrichedPosts.map(post => [
    escape(post.author),
    escape(post.authorTitle),
    escape(post.authorUrl),
    escape(post.postText),
    escape(post.postUrl),
    escape(post.timestamp),
    escape(post.likes),
    escape(post.comments),
    escape(post.reposts),
    escape(post.hashtags ? post.hashtags.join(', ') : ''),
    escape(post.imageUrls ? post.imageUrls.join(', ') : ''),
    escape(post.extractedUrls ? post.extractedUrls.join(', ') : ''),
    escape(new Date(post.extractedAt).toLocaleString())
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}

function convertToMarkdown(posts) {
  const enrichedPosts = enrichPostsWithUrls(posts);
  
  let md = `# LinkedIn Saved Posts Export\n\n`;
  md += `**Exported:** ${new Date().toLocaleString()}\n`;
  md += `**Total Posts:** ${posts.length}\n\n`;
  md += `---\n\n`;

  enrichedPosts.forEach((post, index) => {
    md += `## Post ${index + 1}\n\n`;
    md += `**Author:** [${post.author || 'Unknown'}](${post.authorUrl || '#'})\n\n`;
    if (post.authorTitle) md += `**Title:** ${post.authorTitle}\n\n`;
    if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
    if (post.postUrl) md += `**Link:** ${post.postUrl}\n\n`;
    
    md += `### Content\n\n`;
    md += `${post.postText || 'No content'}\n\n`;
    
    if (post.hashtags && post.hashtags.length > 0) {
      md += `**Hashtags:** ${post.hashtags.join(' ')}\n\n`;
    }
    
    if (post.extractedUrls && post.extractedUrls.length > 0) {
      md += `**Extracted URLs:**\n`;
      post.extractedUrls.forEach(url => {
        md += `- ${url}\n`;
      });
      md += `\n`;
    }
    
    if (post.likes || post.comments || post.reposts) {
      md += `**Engagement:** `;
      if (post.likes) md += `👍 ${post.likes} `;
      if (post.comments) md += `💬 ${post.comments} `;
      if (post.reposts) md += `🔄 ${post.reposts}`;
      md += `\n\n`;
    }
    
    if (post.imageUrls && post.imageUrls.length > 0) {
      md += `**Images:**\n`;
      post.imageUrls.forEach(url => {
        md += `- ![Image](${url})\n`;
      });
      md += `\n`;
    }
    
    md += `---\n\n`;
  });

  return md;
}

async function clearData() {
  const count = extractedPosts.length;
  if (confirm(`Are you sure you want to clear all ${count} saved posts?`)) {
    try {
      await postsDB.clearAllPosts();
      chrome.storage.local.set({ linkedinPosts: [], lastExtraction: null });
      
      extractedPosts = [];
      updateStats();
      document.getElementById('lastExtraction').textContent = 'Never';
      showStatus('✅ All data cleared', 'success');
    } catch (error) {
      console.error('Error clearing data:', error);
      showStatus('❌ Error clearing data: ' + error.message, 'error');
    }
  }
}

// =====================================================
// FLOATING CONTROLS - INJECTED INTO LINKEDIN PAGE
// =====================================================

function injectFloatingControls() {
  const existing = document.getElementById('linkedin-scroll-controls');
  if (existing) existing.remove();
  
  const controls = document.createElement('div');
  controls.id = 'linkedin-scroll-controls';
  controls.innerHTML = `
    <style>
      #linkedin-scroll-controls {
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 999999;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
      }
      .scroll-controls-container {
        background: white;
        border-radius: 12px;
        box-shadow: 0 4px 20px rgba(0, 0, 0, 0.2);
        padding: 15px;
        min-width: 220px;
      }
      .scroll-status {
        background: #e3f2fd;
        color: #1976d2;
        padding: 10px;
        border-radius: 8px;
        margin-bottom: 12px;
        font-size: 13px;
        text-align: center;
        font-weight: 500;
      }
      .scroll-stats {
        display: flex;
        justify-content: space-between;
        margin-bottom: 12px;
        padding: 8px;
        background: #f5f5f5;
        border-radius: 6px;
      }
      .scroll-stat { text-align: center; }
      .scroll-stat-value { font-size: 18px; font-weight: 700; color: #0077b5; }
      .scroll-stat-label { color: #666; font-size: 10px; }
      .scroll-buttons { display: flex; gap: 8px; }
      .scroll-btn {
        flex: 1; padding: 10px; border: none; border-radius: 6px;
        font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.2s;
      }
      .scroll-btn:hover { transform: translateY(-1px); box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
      .scroll-btn.pause { background: #ff9800; color: white; }
      .scroll-btn.resume { background: #4caf50; color: white; }
      .scroll-btn.stop { background: #f44336; color: white; }
      .scroll-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .scroll-progress { height: 4px; background: #e0e0e0; border-radius: 2px; margin-top: 12px; overflow: hidden; }
      .scroll-progress-bar { height: 100%; background: linear-gradient(90deg, #0077b5, #00a0dc); width: 0%; transition: width 0.3s; }
    </style>
    <div class="scroll-controls-container">
      <div class="scroll-status" id="scrollStatus">🔄 Initializing...</div>
      <div class="scroll-stats">
        <div class="scroll-stat">
          <div class="scroll-stat-value" id="scrollPostCount">0</div>
          <div class="scroll-stat-label">Posts Found</div>
        </div>
        <div class="scroll-stat">
          <div class="scroll-stat-value" id="scrollNewCount">0</div>
          <div class="scroll-stat-label">New This Scroll</div>
        </div>
        <div class="scroll-stat">
          <div class="scroll-stat-value" id="scrollAttempts">0</div>
          <div class="scroll-stat-label">Scrolls</div>
        </div>
      </div>
      <div class="scroll-buttons">
        <button class="scroll-btn pause" id="scrollPauseBtn">⏸️ Pause</button>
        <button class="scroll-btn stop" id="scrollStopBtn">⏹️ Stop</button>
      </div>
      <div class="scroll-progress">
        <div class="scroll-progress-bar" id="scrollProgressBar"></div>
      </div>
    </div>
  `;
  
  document.body.appendChild(controls);
  
  window.linkedInScrollState = { isPaused: false, shouldStop: false };
  
  document.getElementById('scrollPauseBtn').addEventListener('click', function() {
    const state = window.linkedInScrollState;
    state.isPaused = !state.isPaused;
    
    if (state.isPaused) {
      this.textContent = '▶️ Resume';
      this.classList.replace('pause', 'resume');
      document.getElementById('scrollStatus').textContent = '⏸️ Paused';
      document.getElementById('scrollStatus').style.background = '#fff3e0';
      document.getElementById('scrollStatus').style.color = '#f57c00';
    } else {
      this.textContent = '⏸️ Pause';
      this.classList.replace('resume', 'pause');
      document.getElementById('scrollStatus').textContent = '🔄 Resuming...';
      document.getElementById('scrollStatus').style.background = '#e3f2fd';
      document.getElementById('scrollStatus').style.color = '#1976d2';
    }
  });
  
  document.getElementById('scrollStopBtn').addEventListener('click', function() {
    window.linkedInScrollState.shouldStop = true;
    document.getElementById('scrollStatus').textContent = '⏹️ Stopping...';
    document.getElementById('scrollStatus').style.background = '#ffebee';
    document.getElementById('scrollStatus').style.color = '#c62828';
    document.getElementById('scrollPauseBtn').disabled = true;
    this.disabled = true;
  });
}

// =====================================================
// EXTRACT AND SAVE TO CHROME.STORAGE (SINGLE EXTRACT)
// =====================================================

function extractAndSavePosts() {
  return new Promise((resolve) => {
    // Get existing posts from chrome.storage
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      const existingPosts = result.linkedinPosts || [];
      const existingKeys = new Set(existingPosts.map(p => 
        `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
      ));
      
      // Extract posts from page
      const posts = [];
      const postSelectors = [
        'li.reusable-search__result-container', 
        '.entity-result', 
        'ul[role="list"] > li'
      ];
      
      let postElements = [];
      for (const selector of postSelectors) {
        postElements = document.querySelectorAll(selector);
        if (postElements.length > 0) {
          console.log(`Found ${postElements.length} posts using: ${selector}`);
          break;
        }
      }
      
      postElements.forEach((postElement) => {
        try {
          const data = {
            extractedAt: new Date().toISOString(),
            author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
            timestamp: '', likes: '', comments: '', reposts: '', hashtags: [], imageUrls: []
          };

          // Extract author from entity-result__content-actor
          const contentActorElement = postElement.querySelector('.entity-result__content-actor');
          if (contentActorElement) {
            const actorText = contentActorElement.textContent.trim();
            if (actorText) {
              const parts = actorText.split(/[•·|]/);
              if (parts.length >= 1) data.author = parts[0].trim();
              if (parts.length >= 2) data.authorTitle = parts.slice(1).join(' ').trim();
            }
            const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
            if (actorLink) data.authorUrl = actorLink.href;
          }
          
          // Fallback author extraction
          if (!data.author) {
            const titleTextContainer = postElement.querySelector('.entity-result__title-text');
            if (titleTextContainer) {
              const authorLink = titleTextContainer.querySelector('a');
              if (authorLink) {
                data.authorUrl = authorLink.href;
                const authorNameSpan = authorLink.querySelector('span[aria-hidden="true"]');
                if (authorNameSpan) data.author = authorNameSpan.textContent.trim();
              }
            }
          }

          // Extract author title
          if (!data.authorTitle) {
            const subtitleEl = postElement.querySelector('.entity-result__primary-subtitle');
            if (subtitleEl) data.authorTitle = subtitleEl.textContent.trim();
          }

          // Extract post text
          const contentSummary = postElement.querySelector('.entity-result__content-summary');
          if (contentSummary) {
            const textParagraph = contentSummary.querySelector('p');
            data.postText = textParagraph ? textParagraph.textContent.trim() : contentSummary.textContent.trim();
          }

          // Extract post URL
          const postLink = postElement.querySelector('a[href*="/feed/update/"]') || 
                          postElement.querySelector('a[href*="/posts/"]');
          if (postLink) data.postUrl = postLink.href.split('?')[0];

          // Extract hashtags
          const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
          hashtagElements.forEach(tag => {
            const hashtag = tag.textContent.trim();
            if (hashtag && !data.hashtags.includes(hashtag)) data.hashtags.push(hashtag);
          });

          // Clean author name
          if (data.author) {
            data.author = data.author
              .replace(/Status is (offline|online|reachable|busy)/gi, '')
              .replace(/View.*profile/gi, '')
              .replace(/\s+/g, ' ')
              .trim();
          }

          if (data.author || data.postText) {
            posts.push(data);
          }
        } catch (error) {
          console.error('Error extracting post:', error);
        }
      });
      
      // Filter duplicates
      const newPosts = posts.filter(post => {
        const key = `${post.postUrl || ''}|${post.author || ''}|${(post.postText || '').substring(0, 100)}`;
        return !existingKeys.has(key);
      });
      
      // Merge and save to chrome.storage
      const allPosts = [...existingPosts, ...newPosts];
      
      chrome.storage.local.set({ 
        linkedinPosts: allPosts,
        lastExtraction: new Date().toISOString()
      }, () => {
        console.log(`Saved ${allPosts.length} posts (${newPosts.length} new)`);
        resolve({
          newCount: newPosts.length,
          duplicateCount: posts.length - newPosts.length,
          total: allPosts.length
        });
      });
    });
  });
}

// =====================================================
// AUTO-SCROLL AND SAVE TO CHROME.STORAGE
// =====================================================

async function autoScrollAndExtractAll() {
  // Load existing posts from chrome.storage
  const existingPosts = await new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      resolve(result.linkedinPosts || []);
    });
  });
  
  const seenKeys = new Set(existingPosts.map(p => 
    `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
  ));
  const allPosts = [...existingPosts];
  
  let totalNew = 0;
  let scrollAttempts = 0;
  let noNewCount = 0;
  let sameHeightCount = 0; // Track when page stops growing
  let lastHeight = 0;
  const maxNoNew = 15; // Stop after 15 consecutive scrolls with no new posts AND page not growing
  const maxSameHeight = 20; // Stop after 20 scrolls where page height doesn't change
  
  function updateUI(status, total, newThisScroll, attempts) {
    const el = id => document.getElementById(id);
    if (el('scrollStatus')) el('scrollStatus').textContent = status;
    if (el('scrollPostCount')) el('scrollPostCount').textContent = total;
    if (el('scrollNewCount')) el('scrollNewCount').textContent = newThisScroll;
    if (el('scrollAttempts')) el('scrollAttempts').textContent = attempts;
    if (el('scrollProgressBar')) el('scrollProgressBar').style.width = '100%';
  }
  
  async function waitWhilePaused() {
    while (window.linkedInScrollState?.isPaused && !window.linkedInScrollState?.shouldStop) {
      await new Promise(r => setTimeout(r, 300));
    }
  }
  
  function saveToChromeStorage() {
    return new Promise((resolve) => {
      chrome.storage.local.set({ 
        linkedinPosts: allPosts,
        lastExtraction: new Date().toISOString()
      }, resolve);
    });
  }
  
  function extractPostFromElement(postElement) {
    const data = {
      extractedAt: new Date().toISOString(),
      author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
      timestamp: '', likes: '', comments: '', reposts: '', hashtags: [], imageUrls: []
    };

    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      if (actorText) {
        const parts = actorText.split(/[•·|]/);
        if (parts.length >= 1) data.author = parts[0].trim();
        if (parts.length >= 2) data.authorTitle = parts.slice(1).join(' ').trim();
      }
      const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
      if (actorLink) data.authorUrl = actorLink.href;
    }
    
    if (!data.author) {
      const titleTextContainer = postElement.querySelector('.entity-result__title-text');
      if (titleTextContainer) {
        const authorLink = titleTextContainer.querySelector('a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          const authorNameSpan = authorLink.querySelector('span[aria-hidden="true"]');
          if (authorNameSpan) data.author = authorNameSpan.textContent.trim();
        }
      }
    }

    if (!data.authorTitle) {
      const subtitleEl = postElement.querySelector('.entity-result__primary-subtitle');
      if (subtitleEl) data.authorTitle = subtitleEl.textContent.trim();
    }

    const contentSummary = postElement.querySelector('.entity-result__content-summary');
    if (contentSummary) {
      const textParagraph = contentSummary.querySelector('p');
      data.postText = textParagraph ? textParagraph.textContent.trim() : contentSummary.textContent.trim();
    }

    const postLink = postElement.querySelector('a[href*="/feed/update/"]') || 
                    postElement.querySelector('a[href*="/posts/"]');
    if (postLink) data.postUrl = postLink.href.split('?')[0];

    const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
    hashtagElements.forEach(tag => {
      const hashtag = tag.textContent.trim();
      if (hashtag && !data.hashtags.includes(hashtag)) data.hashtags.push(hashtag);
    });

    if (data.author) {
      data.author = data.author
        .replace(/Status is (offline|online|reachable|busy)/gi, '')
        .replace(/View.*profile/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return data;
  }
  
  console.log('Starting auto-scroll extraction...');
  console.log(`Starting with ${allPosts.length} existing posts`);
  updateUI('🔄 Starting...', allPosts.length, 0, 0);
  
  while (true) {
    if (window.linkedInScrollState?.shouldStop) {
      updateUI(`⏹️ Stopped`, allPosts.length, 0, scrollAttempts);
      chrome.storage.local.set({ autoExtractActive: false });
      break;
    }
    
    await waitWhilePaused();
    scrollAttempts++;
    
    // Find post elements using original selectors that work
    const postSelectors = ['li.reusable-search__result-container', '.entity-result', 'ul[role="list"] > li'];
    let postElements = [];
    for (const sel of postSelectors) {
      postElements = document.querySelectorAll(sel);
      if (postElements.length > 0) break;
    }
    
    let newThisRound = 0;
    
    postElements.forEach((postElement) => {
      try {
        const data = extractPostFromElement(postElement);
        
        if (data.author || data.postText) {
          const key = `${data.postUrl || ''}|${data.author || ''}|${(data.postText || '').substring(0, 100)}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            allPosts.push(data);
            newThisRound++;
            totalNew++;
          }
        }
      } catch (error) {
        console.error('Error:', error);
      }
    });
    
    await saveToChromeStorage();
    
    console.log(`Scroll ${scrollAttempts}: +${newThisRound} new, total ${allPosts.length}, height: ${document.body.scrollHeight}`);
    updateUI(`🔄 Scrolling... (${scrollAttempts})`, allPosts.length, newThisRound, scrollAttempts);
    
    // Track no new posts
    if (newThisRound === 0) {
      noNewCount++;
    } else {
      noNewCount = 0;
    }
    
    // SCROLL DOWN - this is the key part
    window.scrollTo(0, document.body.scrollHeight);
    
    // Also scroll any container elements
    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight;
    
    const scaffoldMain = document.querySelector('.scaffold-layout__main');
    if (scaffoldMain) scaffoldMain.scrollTop = scaffoldMain.scrollHeight;
    
    // Click "Show more" buttons if they exist
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const text = btn.textContent.toLowerCase();
      if ((text.includes('show more') || text.includes('load more')) && !btn.disabled && btn.offsetParent !== null) {
        btn.click();
        console.log('Clicked load more button');
        break;
      }
    }
    
    // Wait for content to load
    await new Promise(r => setTimeout(r, 2000));
    
    // Check if page height changed (indicates new content loaded)
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      sameHeightCount++;
      console.log(`Page height unchanged (${sameHeightCount}/${maxSameHeight})`);
      
      // Try harder to trigger new content
      window.scrollBy(0, -500);
      await new Promise(r => setTimeout(r, 500));
      window.scrollTo(0, document.body.scrollHeight);
      await new Promise(r => setTimeout(r, 1500));
      
      // Check again after the scroll trick
      const newHeight = document.body.scrollHeight;
      if (newHeight > currentHeight) {
        sameHeightCount = 0; // Reset if we got new content
      }
    } else {
      sameHeightCount = 0;
    }
    lastHeight = document.body.scrollHeight;
    
    // STOP CONDITIONS - only stop if BOTH:
    // 1. Page height hasn't changed for several scrolls (no more content loading)
    // 2. We haven't found new posts for several scrolls
    if (sameHeightCount >= maxSameHeight && noNewCount >= maxNoNew) {
      console.log(`Stopping: Page stopped growing (${sameHeightCount} same heights) and no new posts (${noNewCount})`);
      updateUI('✅ Complete!', allPosts.length, 0, scrollAttempts);
      chrome.storage.local.set({ autoExtractActive: false });
      break;
    }
    
    // Also stop if page height unchanged for a very long time
    if (sameHeightCount >= maxSameHeight + 10) {
      console.log(`Stopping: Page completely stopped loading new content`);
      updateUI('✅ Complete!', allPosts.length, 0, scrollAttempts);
      chrome.storage.local.set({ autoExtractActive: false });
      break;
    }
    
    // Brief pause every 20 scrolls to prevent rate limiting
    if (scrollAttempts % 20 === 0) {
      updateUI(`🔄 Brief pause... (${scrollAttempts})`, allPosts.length, 0, scrollAttempts);
      await new Promise(r => setTimeout(r, 3000));
    }
  }
  
  await saveToChromeStorage();
  
  setTimeout(() => {
    const ctrl = document.getElementById('linkedin-scroll-controls');
    if (ctrl) {
      const status = ctrl.querySelector('.scroll-status');
      if (status) {
        status.textContent = `✅ Saved ${totalNew} new posts!`;
        status.style.background = '#e8f5e9';
        status.style.color = '#2e7d32';
      }
      setTimeout(() => ctrl.remove(), 5000);
    }
  }, 500);
  
  console.log(`Complete. Total: ${allPosts.length}, New: ${totalNew}`);
  
  return { newCount: totalNew, total: allPosts.length, needsReload: false };
}

// =====================================================
// LOGS UI FUNCTIONS
// =====================================================

async function updateLogStats() {
  try {
    const logStats = await postsDB.getLogStats();
    
    // Update error count (last 24 hours)
    const errorCount = document.getElementById('errorCount');
    const crashCount = document.getElementById('crashCount');
    
    if (errorCount) {
      const errors24h = logStats.byType?.error || 0;
      errorCount.textContent = errors24h;
      if (errors24h > 0) errorCount.classList.add('error');
    }
    
    if (crashCount) {
      const crashes24h = logStats.byType?.crash || 0;
      crashCount.textContent = crashes24h;
      if (crashes24h > 0) crashCount.classList.add('warning');
    }
  } catch (error) {
    console.error('Error loading log stats:', error);
  }
}

function toggleLogsPanel() {
  const panel = document.getElementById('logsPanel');
  const isShowing = panel.classList.toggle('show');
  
  if (isShowing) {
    loadLogs('all');
    document.getElementById('viewLogsBtn').textContent = '📋 Hide Logs';
  } else {
    document.getElementById('viewLogsBtn').textContent = '📋 View Logs';
  }
}

async function loadLogs(filter = 'all') {
  const logsList = document.getElementById('logsList');
  
  try {
    const options = filter !== 'all' ? { type: filter } : {};
    options.limit = 50; // Show last 50 logs
    
    const logs = await postsDB.getLogs(options);
    
    if (logs.length === 0) {
      logsList.innerHTML = '<div class="no-logs">No logs found</div>';
      return;
    }
    
    logsList.innerHTML = logs.map(log => `
      <div class="log-entry ${log.type}">
        <span class="log-time">${formatLogTime(log.timestamp)}</span>
        <span class="log-type">${log.type}</span>
        <div class="log-message">${escapeHtml(log.message)}</div>
        ${log.data && Object.keys(log.data).length > 0 ? 
          `<div class="log-data">${formatLogData(log.data)}</div>` : ''}
      </div>
    `).join('');
    
  } catch (error) {
    console.error('Error loading logs:', error);
    logsList.innerHTML = '<div class="no-logs">Error loading logs</div>';
  }
}

function formatLogTime(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  
  return date.toLocaleDateString();
}

function formatLogData(data) {
  const filtered = { ...data };
  // Remove verbose fields
  delete filtered.errorStack;
  delete filtered.userAgent;
  
  const parts = [];
  for (const [key, value] of Object.entries(filtered)) {
    if (value !== null && value !== undefined && value !== '') {
      parts.push(`${key}: ${typeof value === 'object' ? JSON.stringify(value) : value}`);
    }
  }
  return parts.join(' | ');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

async function exportLogs() {
  try {
    const logsExport = await postsDB.exportLogs();
    const content = JSON.stringify(logsExport, null, 2);
    const timestamp = new Date().toISOString().split('T')[0];
    
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `linkedin_exporter_logs_${timestamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    
    showStatus(`✅ Exported ${logsExport.logs.length} log entries`, 'success');
  } catch (error) {
    console.error('Error exporting logs:', error);
    showStatus('❌ Error exporting logs', 'error');
  }
}

async function clearLogs() {
  if (confirm('Are you sure you want to clear all logs?')) {
    try {
      await postsDB.clearAllLogs();
      loadLogs('all');
      await updateLogStats();
      showStatus('✅ All logs cleared', 'success');
    } catch (error) {
      console.error('Error clearing logs:', error);
      showStatus('❌ Error clearing logs', 'error');
    }
  }
}

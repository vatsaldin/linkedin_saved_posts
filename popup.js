/**
 * LinkedIn Saved Posts Exporter - Popup Script
 * Version: 2.8.0 - SCROLL POSITION RESTORATION UPDATE
 * 
 * NEW: Stores scroll position before soft refresh and scrolls back to it after cleanup
 * This prevents re-scrolling through already-seen posts and significantly improves efficiency
 */

let extractedPosts = [];
let isExtracting = false;

// =====================================================
// INITIALIZATION
// =====================================================

async function initializePopup() {
  try {
    await postsDB.init();
    await syncFromChromeStorage();
    
    extractedPosts = await postsDB.getAllPosts();
    const stats = await postsDB.getStats();
    
    updateStats();
    
    if (stats.lastExtraction) {
      const lastExtractionEl = document.getElementById('lastExtraction');
      if (lastExtractionEl) {
        lastExtractionEl.textContent = new Date(stats.lastExtraction).toLocaleString();
      }
    }
    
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

async function syncFromChromeStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts', 'lastExtraction'], async (result) => {
      if (result.linkedinPosts && result.linkedinPosts.length > 0) {
        console.log(`Found ${result.linkedinPosts.length} posts in chrome.storage`);
        
        const dbResult = await postsDB.addPostsChunked(result.linkedinPosts);
        console.log('Synced to IndexedDB:', dbResult);
        
        if (result.lastExtraction) {
          await postsDB.setMetadata('lastExtraction', result.lastExtraction);
        }
      }
      resolve();
    });
  });
}

function fallbackToChromeStorage() {
  console.warn('Using fallback chrome.storage mode');
  chrome.storage.local.get(['linkedinPosts'], (result) => {
    extractedPosts = result.linkedinPosts || [];
    updateStats();
  });
}

// =====================================================
// EVENT LISTENERS
// =====================================================

document.addEventListener('DOMContentLoaded', async () => {
  await initializePopup();
  
  const addListener = (id, handler) => {
    const element = document.getElementById(id);
    if (element) {
      element.addEventListener('click', handler);
    } else {
      console.log(`Optional element not found: ${id}`);
    }
  };
  
  addListener('extractBtn', extractPosts);
  addListener('autoScrollBtn', autoScrollAndExtract);
  addListener('exportJsonBtn', exportToJSON);
  addListener('exportCsvBtn', exportToCSV);
  addListener('exportMdBtn', exportToMarkdown);
  addListener('clearBtn', clearAllData);
  addListener('viewLogsBtn', toggleLogsPanel);
  addListener('exportLogsBtn', exportLogs);
  addListener('clearLogsBtn', clearLogs);
  
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      displayLogs(tab.dataset.filter);
    });
  });
});

// =====================================================
// UI HELPER FUNCTIONS
// =====================================================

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
  const postCountEl = document.getElementById('postCount');
  if (postCountEl) {
    postCountEl.textContent = extractedPosts.length;
  }
}

async function refreshStats() {
  try {
    await syncFromChromeStorage();
    extractedPosts = await postsDB.getAllPosts();
    const stats = await postsDB.getStats();
    
    const postCountEl = document.getElementById('postCount');
    if (postCountEl) {
      postCountEl.textContent = stats.totalPosts;
    }
    
    if (stats.lastExtraction) {
      const lastExtractionEl = document.getElementById('lastExtraction');
      if (lastExtractionEl) {
        lastExtractionEl.textContent = new Date(stats.lastExtraction).toLocaleString();
      }
    }
    
    console.log(`Stats refreshed: ${stats.totalPosts} posts`);
  } catch (error) {
    console.error('Error refreshing stats:', error);
  }
}

// =====================================================
// SINGLE EXTRACTION
// =====================================================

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

// =====================================================
// AUTO-SCROLL EXTRACTION WITH SOFT REFRESH
// =====================================================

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
    
    await chrome.storage.local.set({ 
      autoExtractActive: true,
      autoExtractTabId: tab.id 
    });
    
    try {
      await postsDB.startNewSession();
      await postsDB.logInfo('Auto-scroll extraction started (Scroll Restoration Mode)', { tabId: tab.id, url: tab.url });
    } catch (logError) {
      console.warn('Logging failed (non-critical):', logError);
    }
    
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectFloatingControls
    });
    
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: autoScrollAndExtractWithSoftRefresh
    });
    
    isExtracting = false;
    showProgress(false);
    
    await chrome.storage.local.set({ autoExtractActive: false });
    await refreshStats();
    
    if (results && results[0] && results[0].result) {
      const result = results[0].result;
      
      try {
        await postsDB.logExtraction('Extraction completed (Scroll Restoration)', {
          newPosts: result.newCount,
          totalPosts: result.total,
          refreshCount: result.refreshCount
        });
      } catch (logError) {
        console.warn('Logging failed (non-critical):', logError);
      }
      
      showStatus(`✅ Done! ${result.newCount} new posts. Total: ${extractedPosts.length} (${result.refreshCount} refreshes)`, 'success');
    } else {
      showStatus(`✅ Done! Total: ${extractedPosts.length} posts`, 'success');
    }
  } catch (error) {
    isExtracting = false;
    showProgress(false);
    
    await refreshStats();
    
    console.error('Auto-scroll error:', error);
    
    if (error.message.includes('Frame with ID') || 
        error.message.includes('removed') ||
        error.message.includes('No frame') ||
        error.message.includes('target closed') ||
        error.message.includes('Receiving end does not exist')) {
      
      try {
        await postsDB.logCrash('Page crashed during extraction', {
          errorMessage: error.message,
          postCount: extractedPosts.length
        });
      } catch (logError) {
        console.warn('Crash logging failed (non-critical):', logError);
      }
      
      showStatus(`🔄 Page crashed. Reloading to continue... (${extractedPosts.length} saved)`, 'info');
      
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.url.includes('linkedin.com/my-items/saved-posts')) {
          await chrome.storage.local.set({ autoExtractActive: true });
          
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
        console.error('Could not auto-reload:', reloadError);
        showStatus(`⚠️ ${extractedPosts.length} posts saved. Please reload page manually.`, 'info');
      }
    } else {
      try {
        await postsDB.logError('Extraction error', error);
      } catch (logError) {
        console.warn('Error logging failed (non-critical):', logError);
      }
      showStatus('❌ Error: ' + error.message, 'error');
    }
  }
}

async function checkAutoResume() {
  try {
    const result = await chrome.storage.local.get(['autoExtractActive', 'linkedinPosts']);
    
    if (result.autoExtractActive) {
      const postCount = (result.linkedinPosts || []).length;
      console.log(`Auto-resume: Found ${postCount} posts, continuing extraction...`);
      
      showStatus(`🔄 Resuming extraction... (${postCount} posts saved)`, 'info');
      
      setTimeout(() => {
        autoScrollAndExtract();
      }, 2000);
    }
  } catch (error) {
    console.error('Auto-resume check failed:', error);
  }
}

checkAutoResume();

// =====================================================
// MEMORY MONITORING
// =====================================================

function getMemoryUsage() {
  if (performance.memory) {
    return {
      usedJSHeapSize: performance.memory.usedJSHeapSize,
      totalJSHeapSize: performance.memory.totalJSHeapSize,
      jsHeapSizeLimit: performance.memory.jsHeapSizeLimit,
      usedMB: (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2),
      totalMB: (performance.memory.totalJSHeapSize / 1024 / 1024).toFixed(2),
      limitMB: (performance.memory.jsHeapSizeLimit / 1024 / 1024).toFixed(2)
    };
  }
  return null;
}

async function logMemoryUsage(context = 'periodic') {
  try {
    const memInfo = getMemoryUsage();
    if (memInfo) {
      await postsDB.logPerformance('Memory usage', memInfo.usedMB, {
        context: context,
        usedMB: memInfo.usedMB,
        totalMB: memInfo.totalMB,
        limitMB: memInfo.limitMB,
        percentUsed: ((memInfo.usedJSHeapSize / memInfo.totalJSHeapSize) * 100).toFixed(1)
      });
      console.log(`💾 Memory: ${memInfo.usedMB}MB used of ${memInfo.totalMB}MB (${context})`);
    }
  } catch (error) {
    console.warn('Could not log memory:', error);
  }
}

// =====================================================
// EXPORT FUNCTIONS
// =====================================================

function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  const matches = text.match(urlPattern) || [];
  return [...new Set(matches.map(url => url.replace(/[.,;:!?]+$/, '')))];
}

async function exportToJSON() {
  if (extractedPosts.length === 0) {
    showStatus('No posts to export', 'error');
    return;
  }

  const postsWithUrls = extractedPosts.map(post => ({
    ...post,
    urlsInPost: post.urlsInPost || extractUrlsFromText(post.postText || post.text)
  }));

  const dataStr = JSON.stringify(postsWithUrls, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  await chrome.downloads.download({
    url: url,
    filename: `linkedin_posts_${new Date().toISOString().split('T')[0]}.json`,
    saveAs: true
  });
  
  showStatus('✅ Exported as JSON', 'success');
}

async function exportToCSV() {
  if (extractedPosts.length === 0) {
    showStatus('No posts to export', 'error');
    return;
  }

  const headers = ['Author', 'Title', 'Post Text', 'Post URL', 'Timestamp', 'URLs in Post', 'Hashtags'];
  const rows = extractedPosts.map(post => {
    const urls = post.urlsInPost || extractUrlsFromText(post.postText || post.text);
    return [
      post.author || '',
      post.authorTitle || '',
      (post.postText || post.text || '').replace(/"/g, '""'),
      post.postUrl || '',
      post.timestamp || post.extractedAt || '',
      urls.join('; '),
      (post.hashtags || []).join('; ')
    ];
  });

  const csv = [
    headers.join(','),
    ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  
  await chrome.downloads.download({
    url: url,
    filename: `linkedin_posts_${new Date().toISOString().split('T')[0]}.csv`,
    saveAs: true
  });
  
  showStatus('✅ Exported as CSV', 'success');
}

async function exportToMarkdown() {
  if (extractedPosts.length === 0) {
    showStatus('No posts to export', 'error');
    return;
  }

  let markdown = `# LinkedIn Saved Posts Export\n\nExported: ${new Date().toLocaleString()}\nTotal Posts: ${extractedPosts.length}\n\n---\n\n`;

  extractedPosts.forEach((post, index) => {
    const urls = post.urlsInPost || extractUrlsFromText(post.postText || post.text);
    
    markdown += `## Post ${index + 1}\n\n`;
    
    if (post.author) markdown += `**Author:** ${post.author}\n`;
    if (post.authorTitle) markdown += `**Title:** ${post.authorTitle}\n`;
    if (post.postUrl) markdown += `**Post URL:** [View on LinkedIn](${post.postUrl})\n`;
    if (post.timestamp || post.extractedAt) markdown += `**Timestamp:** ${post.timestamp || post.extractedAt}\n`;
    
    markdown += `\n**Content:**\n\n${post.postText || post.text || 'No content'}\n\n`;
    
    if (urls.length > 0) {
      markdown += `**URLs in Post:**\n${urls.map(url => `- ${url}`).join('\n')}\n\n`;
    }
    
    if (post.hashtags && post.hashtags.length > 0) {
      markdown += `**Hashtags:** ${post.hashtags.join(', ')}\n\n`;
    }
    
    markdown += `---\n\n`;
  });

  const blob = new Blob([markdown], { type: 'text/markdown' });
  const url = URL.createObjectURL(blob);
  
  await chrome.downloads.download({
    url: url,
    filename: `linkedin_posts_${new Date().toISOString().split('T')[0]}.md`,
    saveAs: true
  });
  
  showStatus('✅ Exported as Markdown', 'success');
}

// =====================================================
// CLEAR DATA
// =====================================================

async function clearAllData() {
  if (!confirm('Are you sure you want to clear all extracted posts? This cannot be undone.')) {
    return;
  }

  try {
    await postsDB.clearAllPosts();
    await chrome.storage.local.remove(['linkedinPosts', 'lastExtraction', 'autoExtractActive']);
    
    extractedPosts = [];
    updateStats();
    
    showStatus('✅ All data cleared', 'success');
  } catch (error) {
    console.error('Error clearing data:', error);
    showStatus('❌ Error clearing data', 'error');
  }
}

// =====================================================
// LOGGING UI
// =====================================================

async function updateLogStats() {
  try {
    const stats = await postsDB.getLogStats(24);
    
    const errorCount = document.getElementById('errorCount');
    const crashCount = document.getElementById('crashCount');
    
    if (errorCount) errorCount.textContent = stats.errors || 0;
    if (crashCount) crashCount.textContent = stats.crashes || 0;
  } catch (error) {
    console.warn('Could not load log stats:', error);
  }
}

async function toggleLogsPanel() {
  const panel = document.getElementById('logsPanel');
  if (!panel) {
    console.log('Logs panel not available in this UI version');
    return;
  }
  
  const isVisible = panel.classList.contains('show');
  
  if (isVisible) {
    panel.classList.remove('show');
  } else {
    panel.classList.add('show');
    await displayLogs('all');
  }
}

async function displayLogs(filter = 'all') {
  const logsList = document.getElementById('logsList');
  if (!logsList) {
    console.log('Logs list not available in this UI version');
    return;
  }
  
  try {
    const logs = filter === 'all' 
      ? await postsDB.getLogs({ limit: 100 })
      : await postsDB.getLogs({ type: filter, limit: 100 });
    
    if (logs.length === 0) {
      logsList.innerHTML = '<div class="log-item">No logs found</div>';
      return;
    }
    
    logsList.innerHTML = logs.map(log => `
      <div class="log-item log-${log.type}">
        <div class="log-header">
          <span class="log-type">${log.type.toUpperCase()}</span>
          <span class="log-time">${new Date(log.timestamp).toLocaleString()}</span>
        </div>
        <div class="log-message">${log.message}</div>
        ${log.data && Object.keys(log.data).length > 0 ? `
          <div class="log-data">${JSON.stringify(log.data, null, 2)}</div>
        ` : ''}
      </div>
    `).join('');
  } catch (error) {
    console.error('Error displaying logs:', error);
    logsList.innerHTML = '<div class="log-item">Error loading logs</div>';
  }
}

async function exportLogs() {
  const logs = await postsDB.getLogs({ limit: 1000 });
  const dataStr = JSON.stringify(logs, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  
  await chrome.downloads.download({
    url: url,
    filename: `linkedin_exporter_logs_${new Date().toISOString().split('T')[0]}.json`,
    saveAs: true
  });
  
  showStatus('✅ Logs exported', 'success');
}

async function clearLogs() {
  if (!confirm('Clear all logs?')) return;
  
  await postsDB.clearAllLogs();
  await displayLogs('all');
  await updateLogStats();
  
  showStatus('✅ Logs cleared', 'success');
}

// =====================================================
// FLOATING CONTROLS (INJECTED INTO PAGE)
// =====================================================

function injectFloatingControls() {
  const existing = document.getElementById('linkedin-scroll-controls');
  if (existing) existing.remove();
  
  const controls = document.createElement('div');
  controls.id = 'linkedin-scroll-controls';
  controls.innerHTML = `
    <style>
      #linkedin-scroll-controls {
        position: fixed; bottom: 20px; right: 20px; z-index: 999999;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
      }
      .scroll-control-box {
        background: white; border: 2px solid #0a66c2; border-radius: 12px;
        box-shadow: 0 4px 20px rgba(0,0,0,0.15); padding: 16px; min-width: 300px;
      }
      .scroll-status {
        font-size: 14px; font-weight: 600; margin-bottom: 12px; padding: 8px 12px;
        background: #e3f2fd; color: #1976d2; border-radius: 6px; text-align: center;
      }
      .scroll-stats { margin: 12px 0; font-size: 13px; }
      .scroll-stats div { display: flex; justify-content: space-between; margin: 6px 0; }
      .scroll-stats label { color: #666; }
      .scroll-stats span { font-weight: 600; color: #333; }
      .scroll-button {
        background: #0a66c2; color: white; border: none; padding: 10px 16px;
        border-radius: 6px; font-size: 13px; font-weight: 600; cursor: pointer;
        margin: 4px; transition: all 0.2s;
      }
      .scroll-button:hover { background: #004182; }
      .scroll-button.pause { background: #f57c00; }
      .scroll-button.pause:hover { background: #ef6c00; }
      .scroll-button.resume { background: #2e7d32; }
      .scroll-button.resume:hover { background: #1b5e20; }
      .scroll-button.stop { background: #c62828; }
      .scroll-button.stop:hover { background: #b71c1c; }
      .scroll-button:disabled { opacity: 0.5; cursor: not-allowed; }
      .scroll-progress { width: 100%; height: 4px; background: #e0e0e0;
        border-radius: 2px; margin: 8px 0; overflow: hidden; }
      .scroll-progress-bar { height: 100%; background: linear-gradient(90deg, #0a66c2, #2196f3);
        animation: pulse 2s ease-in-out infinite; }
      @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.7; } }
      .refresh-indicator {
        background: #fff3e0; color: #f57c00; padding: 6px 12px;
        border-radius: 6px; font-size: 12px; margin-top: 8px; text-align: center;
        display: none;
      }
      .refresh-indicator.show { display: block; }
      .memory-indicator {
        background: #f3e5f5; color: #7b1fa2; padding: 6px 12px;
        border-radius: 6px; font-size: 11px; margin-top: 8px; text-align: center;
        font-family: monospace;
      }
    </style>
    <div class="scroll-control-box">
      <div class="scroll-status" id="scrollStatus">🔄 Scrolling...</div>
      <div class="scroll-stats">
        <div><label>Posts Extracted:</label> <span id="scrollPostCount">0</span></div>
        <div><label>New This Scroll:</label> <span id="scrollNewCount">0</span></div>
        <div><label>Scroll Attempts:</label> <span id="scrollAttempts">0</span></div>
        <div><label>Memory Refreshes:</label> <span id="scrollRefreshCount">0</span></div>
      </div>
      <div class="scroll-progress">
        <div class="scroll-progress-bar" id="scrollProgressBar"></div>
      </div>
      <div class="memory-indicator" id="memoryIndicator">
        💾 Memory: --MB
      </div>
      <div class="refresh-indicator" id="refreshIndicator">
        🔄 Optimizing memory...
      </div>
      <div style="display: flex; gap: 8px;">
        <button id="scrollPauseBtn" class="scroll-button pause">⏸️ Pause</button>
        <button id="scrollStopBtn" class="scroll-button stop">⏹️ Stop</button>
      </div>
    </div>
  `;
  
  document.body.appendChild(controls);
  
  window.linkedInScrollState = { isPaused: false, shouldStop: false };
  
  document.getElementById('scrollPauseBtn').addEventListener('click', function() {
    window.linkedInScrollState.isPaused = !window.linkedInScrollState.isPaused;
    
    if (window.linkedInScrollState.isPaused) {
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
    chrome.storage.local.set({ autoExtractActive: false });
  });
}

// =====================================================
// SINGLE EXTRACT (INJECTED INTO PAGE)
// =====================================================

function extractAndSavePosts() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      const existingPosts = result.linkedinPosts || [];
      const existingKeys = new Set(existingPosts.map(p => 
        `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
      ));
      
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

      postElements.forEach((postElement, index) => {
        try {
          const data = {
            extractedAt: new Date().toISOString(),
            author: '',
            authorTitle: '',
            authorUrl: '',
            postText: '',
            postUrl: '',
            timestamp: '',
            hashtags: []
          };

          const contentActorElement = postElement.querySelector('.entity-result__content-actor');
          if (contentActorElement) {
            const actorText = contentActorElement.textContent.trim();
            const parts = actorText.split(/[•·|]/);
            data.author = parts[0]?.trim() || '';
            data.authorTitle = parts.slice(1).join(' ').trim();
          }

          const contentSummary = postElement.querySelector('p.entity-result__content-summary');
          if (contentSummary) {
            const textParagraph = contentSummary.querySelector('span[aria-hidden="true"]');
            data.postText = textParagraph ? 
              textParagraph.textContent.trim() : contentSummary.textContent.trim();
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

          if (data.author || data.postText) {
            posts.push(data);
          }
        } catch (error) {
          console.error('Error extracting post:', error);
        }
      });
      
      const newPosts = posts.filter(post => {
        const key = `${post.postUrl || ''}|${post.author || ''}|${(post.postText || '').substring(0, 100)}`;
        return !existingKeys.has(key);
      });
      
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
// AUTO-SCROLL WITH SOFT REFRESH AND SCROLL RESTORATION (INJECTED INTO PAGE)
// =====================================================

async function autoScrollAndExtractWithSoftRefresh() {
  // Load existing posts from storage
  const existingPosts = await new Promise((resolve) => {
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      resolve(result.linkedinPosts || []);
    });
  });
  
  const seenKeys = new Set(existingPosts.map(p => 
    `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`
  ));
  const allPosts = [...existingPosts];
  let totalPostsExtracted = existingPosts.length;
  
  // SOFT REFRESH SETTINGS
  const CLEANUP_EVERY = 250;
  const KEEP_LAST_N = 50;
  const KEEP_IN_MEMORY = 100;
  const SAVE_CHUNK_SIZE = 150;
  const EMERGENCY_MEMORY_MB = 600;
  const EMERGENCY_COOLDOWN_SCROLLS = 20;
  
  // NEW: Scroll position tracking for restoration
  let scrollPositionBeforeRefresh = 0;  // Store DOM post count before refresh
  
  let totalNew = 0;
  let scrollAttempts = 0;
  let refreshCount = 0;
  let lastSaveCount = totalPostsExtracted;
  let lastCleanupCount = totalPostsExtracted;
  let lastEmergencyScroll = -999;
  let noNewCount = 0;
  let sameHeightCount = 0;
  let lastHeight = 0;
  const maxNoNew = 15;
  const maxSameHeight = 20;
  
  function updateUI(status, total, newThisScroll, attempts, refreshes = 0) {
    const el = id => document.getElementById(id);
    if (el('scrollStatus')) el('scrollStatus').textContent = status;
    
    chrome.storage.local.get(['linkedinPosts'], (result) => {
      const actualTotal = (result.linkedinPosts || []).length;
      if (el('scrollPostCount')) el('scrollPostCount').textContent = actualTotal;
    });
    
    if (el('scrollNewCount')) el('scrollNewCount').textContent = newThisScroll;
    if (el('scrollAttempts')) el('scrollAttempts').textContent = attempts;
    if (el('scrollRefreshCount')) el('scrollRefreshCount').textContent = refreshes;
    if (el('scrollProgressBar')) el('scrollProgressBar').style.width = '100%';
    
    if (performance.memory && el('memoryIndicator')) {
      const memMB = (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(1);
      const totalMB = (performance.memory.totalJSHeapSize / 1024 / 1024).toFixed(1);
      el('memoryIndicator').textContent = `💾 Memory: ${memMB}MB / ${totalMB}MB`;
    }
  }
  
  async function waitWhilePaused() {
    while (window.linkedInScrollState?.isPaused && !window.linkedInScrollState?.shouldStop) {
      await new Promise(r => setTimeout(r, 300));
    }
  }
  
  function savePosts() {
    return new Promise((resolve) => {
      chrome.storage.local.set({ 
        linkedinPosts: allPosts,
        lastExtraction: new Date().toISOString()
      }, () => {
        console.log(`💾 Saved ${allPosts.length} posts`);
        resolve();
      });
    });
  }
  
  // NEW: Function to count currently visible posts in DOM (for scroll restoration)
  function countVisiblePosts() {
    const postSelectors = ['li.reusable-search__result-container', '.entity-result', 'ul[role="list"] > li'];
    for (const sel of postSelectors) {
      const elements = document.querySelectorAll(sel);
      if (elements.length > 0) {
        return elements.length;
      }
    }
    return 0;
  }
  
  // NEW: Function to scroll back to approximate position after refresh
  async function scrollBackToPosition(targetPostCount) {
    console.log(`📍 Attempting to scroll back to position (target: ~${targetPostCount} posts in DOM)...`);
    
    const indicator = document.getElementById('refreshIndicator');
    if (indicator) {
      indicator.classList.add('show');
      indicator.textContent = `📍 Scrolling back to position...`;
    }
    
    let currentPostCount = 0;
    let scrollAttemptCount = 0;
    const maxScrollAttempts = 50; // Prevent infinite loop
    
    // Scroll down gradually until we reach approximately the same number of posts
    while (currentPostCount < targetPostCount && scrollAttemptCount < maxScrollAttempts) {
      // Scroll down by viewport height
      window.scrollBy(0, window.innerHeight);
      
      // Also scroll main containers
      const main = document.querySelector('main');
      if (main) main.scrollTop += window.innerHeight;
      
      const scaffoldMain = document.querySelector('.scaffold-layout__main');
      if (scaffoldMain) scaffoldMain.scrollTop += window.innerHeight;
      
      // Wait for content to load
      await new Promise(r => setTimeout(r, 300));
      
      currentPostCount = countVisiblePosts();
      scrollAttemptCount++;
      
      // Update UI to show progress
      if (indicator) {
        const progress = Math.min(100, Math.round((currentPostCount / targetPostCount) * 100));
        indicator.textContent = `📍 Scrolling back... ${progress}% (${currentPostCount}/${targetPostCount})`;
      }
    }
    
    console.log(`✅ Scrolled back: found ${currentPostCount} posts (target was ${targetPostCount}) in ${scrollAttemptCount} attempts`);
    
    if (indicator) {
      indicator.textContent = `✅ Position restored! Continuing...`;
      setTimeout(() => indicator.classList.remove('show'), 1500);
    }
    
    // Small pause to stabilize
    await new Promise(r => setTimeout(r, 500));
  }
  
  // SOFT REFRESH FUNCTION - Now with scroll position restoration!
  async function performSoftRefresh() {
    console.log('🔄 Starting soft refresh with scroll restoration...');
    refreshCount++;
    
    const memBefore = performance.memory ? 
      (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) : null;
    
    const indicator = document.getElementById('refreshIndicator');
    if (indicator) {
      indicator.classList.add('show');
      indicator.textContent = '🔄 Optimizing memory... (saving position)';
    }
    
    // NEW: CRITICAL - Store current DOM post count BEFORE scrolling to top
    scrollPositionBeforeRefresh = countVisiblePosts();
    console.log(`📍 Storing scroll position: ${scrollPositionBeforeRefresh} posts in DOM`);
    
    try {
      history.replaceState(
        { extracting: true, cleaned: true },
        '',
        '/my-items/saved-posts/linkedin-exporter'
      );
    } catch (e) {
      console.warn('Could not update URL:', e);
    }
    
    // Scroll to top smoothly
    window.scrollTo({ top: 0, behavior: 'smooth' });
    await new Promise(r => setTimeout(r, 1000));
    
    // Remove old posts from DOM to free memory
    const allPostElements = document.querySelectorAll('ul[role="list"] > li');
    const toRemove = Math.max(0, allPostElements.length - KEEP_LAST_N);
    
    for (let i = 0; i < toRemove; i++) {
      try {
        allPostElements[i].remove();
      } catch (e) {
        // Element already removed or not removable
      }
    }
    
    console.log(`🗑️ Removed ${toRemove} old posts from DOM (kept ${KEEP_LAST_N})`);
    
    const currentCount = totalPostsExtracted;
    await savePosts();
    
    // Clear in-memory array, keep only recent posts
    const recentPosts = allPosts.slice(-KEEP_IN_MEMORY);
    allPosts.length = 0;
    allPosts.push(...recentPosts);
    
    seenKeys.clear();
    recentPosts.forEach(p => {
      const key = `${p.postUrl || ''}|${p.author || ''}|${(p.postText || '').substring(0, 100)}`;
      seenKeys.add(key);
    });
    
    console.log(`💾 Memory freed: keeping ${allPosts.length} of ${currentCount} in RAM`);
    
    const memAfter = performance.memory ? 
      (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) : null;
    
    if (memBefore && memAfter) {
      const freed = (parseFloat(memBefore) - parseFloat(memAfter)).toFixed(2);
      console.log(`📉 Memory: ${memBefore}MB → ${memAfter}MB (freed ${freed}MB)`);
      
      try {
        chrome.storage.local.get(['linkedinPosts'], async (result) => {
          await window.postsDB.logPerformance('Soft refresh memory', memAfter, {
            context: 'soft_refresh',
            beforeMB: memBefore,
            afterMB: memAfter,
            freedMB: freed,
            postsTotal: currentCount,
            postsInRAM: allPosts.length,
            postsCleared: currentCount - allPosts.length,
            domNodesRemoved: toRemove,
            refreshNumber: refreshCount,
            scrollPositionStored: scrollPositionBeforeRefresh  // Log the position we saved
          });
        });
      } catch (error) {
        console.warn('Could not log memory:', error);
      }
    }
    
    updateUI(`✅ Refreshed (${refreshCount})`, allPosts.length, 0, scrollAttempts, refreshCount);
    
    // Wait for garbage collection
    await new Promise(r => setTimeout(r, 1500));
    
    // NEW: SCROLL BACK TO POSITION!
    // This is the magic - we scroll back to approximately where we were
    if (scrollPositionBeforeRefresh > 0) {
      await scrollBackToPosition(scrollPositionBeforeRefresh);
    }
    
    console.log('✅ Soft refresh complete with scroll restoration, continuing extraction...');
  }
  
  function extractPostFromElement(postElement) {
    const data = {
      extractedAt: new Date().toISOString(),
      author: '', authorTitle: '', authorUrl: '', postText: '', postUrl: '',
      timestamp: '', hashtags: []
    };

    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      const parts = actorText.split(/[•·|]/);
      data.author = parts[0]?.trim() || '';
      data.authorTitle = parts.slice(1).join(' ').trim();
    }

    const contentSummary = postElement.querySelector('p.entity-result__content-summary');
    if (contentSummary) {
      const textParagraph = contentSummary.querySelector('span[aria-hidden="true"]');
      data.postText = textParagraph ? 
        textParagraph.textContent.trim() : contentSummary.textContent.trim();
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
  
  console.log('🚀 Starting auto-scroll extraction (Scroll Restoration Mode)...');
  console.log(`📊 Starting with ${totalPostsExtracted} existing posts`);
  console.log(`⚙️ Settings: Cleanup every ${CLEANUP_EVERY} posts (or ${EMERGENCY_MEMORY_MB}MB), with scroll position restoration`);
  updateUI('🔄 Starting...', totalPostsExtracted, 0, 0, 0);
  
  try {
    const initialMem = performance.memory ? 
      (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) : null;
    if (initialMem) {
      console.log(`💾 Initial memory: ${initialMem}MB`);
      chrome.storage.local.get(['linkedinPosts'], async (result) => {
        await window.postsDB.logPerformance('Extraction started', initialMem, {
          context: 'extraction_start',
          usedMB: initialMem,
          existingPosts: totalPostsExtracted
        });
      });
    }
  } catch (error) {
    console.warn('Could not log initial memory:', error);
  }
  
  while (true) {
    if (window.linkedInScrollState?.shouldStop) {
      await savePosts();
      updateUI(`⏹️ Stopped`, totalPostsExtracted, 0, scrollAttempts, refreshCount);
      chrome.storage.local.set({ autoExtractActive: false });
      break;
    }
    
    await waitWhilePaused();
    scrollAttempts++;
    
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
            totalPostsExtracted++;
            newThisRound++;
            totalNew++;
          }
        }
      } catch (error) {
        console.error('Error:', error);
      }
    });
    
    // EMERGENCY: Check if memory is critically high
    let needsEmergencyRefresh = false;
    if (performance.memory) {
      const currentMemoryMB = performance.memory.usedJSHeapSize / 1024 / 1024;
      const scrollsSinceLastEmergency = scrollAttempts - lastEmergencyScroll;
      
      if (currentMemoryMB > EMERGENCY_MEMORY_MB && scrollsSinceLastEmergency >= EMERGENCY_COOLDOWN_SCROLLS) {
        console.warn(`⚠️ EMERGENCY: Memory at ${currentMemoryMB.toFixed(1)}MB, triggering refresh!`);
        needsEmergencyRefresh = true;
        lastEmergencyScroll = scrollAttempts;
      }
    }
    
    // Check if it's time for SOFT REFRESH with SCROLL RESTORATION
    if (needsEmergencyRefresh) {
      updateUI(`⚠️ Emergency refresh (high memory)`, totalPostsExtracted, newThisRound, scrollAttempts, refreshCount);
      await performSoftRefresh();  // This now includes scroll restoration!
    } else if (totalPostsExtracted - lastCleanupCount >= CLEANUP_EVERY) {
      await performSoftRefresh();  // This now includes scroll restoration!
      lastCleanupCount = totalPostsExtracted;
      lastSaveCount = totalPostsExtracted;
    } else if (totalPostsExtracted - lastSaveCount >= SAVE_CHUNK_SIZE) {
      await savePosts();
      lastSaveCount = totalPostsExtracted;
    }
    
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      sameHeightCount++;
    } else {
      sameHeightCount = 0;
      lastHeight = currentHeight;
    }
    
    console.log(`Scroll ${scrollAttempts}: +${newThisRound} new, total ${totalPostsExtracted}, height: ${currentHeight}`);
    updateUI(`🔄 Scrolling... (${scrollAttempts})`, totalPostsExtracted, newThisRound, scrollAttempts, refreshCount);
    
    if (scrollAttempts % 20 === 0) {
      try {
        const currentMem = performance.memory ? 
          (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) : null;
        if (currentMem) {
          console.log(`💾 Memory check (scroll ${scrollAttempts}): ${currentMem}MB`);
          chrome.storage.local.get(['linkedinPosts'], async (result) => {
            await window.postsDB.logPerformance('Periodic memory check', currentMem, {
              context: 'periodic_check',
              usedMB: currentMem,
              scrollAttempt: scrollAttempts,
              postsExtracted: allPosts.length,
              refreshesSoFar: refreshCount
            });
          });
        }
      } catch (error) {
        // Non-critical
      }
    }
    
    if (newThisRound === 0) noNewCount++;
    else noNewCount = 0;
    
    // Check for completion
    if (noNewCount >= maxNoNew && sameHeightCount >= maxSameHeight) {
      await savePosts();
      
      try {
        const finalMem = performance.memory ? 
          (performance.memory.usedJSHeapSize / 1024 / 1024).toFixed(2) : null;
        if (finalMem) {
          console.log(`💾 Final memory: ${finalMem}MB`);
          chrome.storage.local.get(['linkedinPosts'], async (result) => {
            await window.postsDB.logPerformance('Extraction completed', finalMem, {
              context: 'extraction_complete',
              usedMB: finalMem,
              totalPosts: totalPostsExtracted,
              totalRefreshes: refreshCount,
              totalScrolls: scrollAttempts
            });
          });
        }
      } catch (error) {
        console.warn('Could not log final memory:', error);
      }
      
      updateUI('✅ Complete!', totalPostsExtracted, 0, scrollAttempts, refreshCount);
      chrome.storage.local.set({ autoExtractActive: false });
      
      setTimeout(() => {
        const ctrl = document.getElementById('linkedin-scroll-controls');
        if (ctrl) {
          const status = ctrl.querySelector('.scroll-status');
          if (status) {
            status.textContent = `✅ Done! ${totalPostsExtracted} posts (${refreshCount} refreshes)`;
            status.style.background = '#c8e6c9';
            status.style.color = '#2e7d32';
          }
        }
      }, 1000);
      
      break;
    }
    
    // Scroll down
    window.scrollTo(0, document.body.scrollHeight);
    
    const main = document.querySelector('main');
    if (main) main.scrollTop = main.scrollHeight;
    
    const scaffoldMain = document.querySelector('.scaffold-layout__main');
    if (scaffoldMain) scaffoldMain.scrollTop = scaffoldMain.scrollHeight;
    
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const text = btn.textContent.toLowerCase();
      if (text.includes('show more') || text.includes('see more')) {
        btn.click();
      }
    }
    
    await new Promise(r => setTimeout(r, 2000));
  }
  
  await savePosts();
  
  return {
    newCount: totalNew,
    total: totalPostsExtracted,
    refreshCount: refreshCount
  };
}

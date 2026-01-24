/**
 * LinkedIn Saved Posts Exporter - Content Script
 * Version: 2.8.0
 * 
 * This script provides a manual "Export Posts" floating button on the LinkedIn saved posts page.
 * It coexists with the popup-based extraction by:
 * 1. Hiding itself when popup extraction is running
 * 2. Checking extraction state before showing
 * 3. Using distinct IDs to avoid conflicts
 * 
 * NOTE: The popup.js injects its own floating controls (linkedin-scroll-controls)
 * which will hide this button during extraction.
 */

let extractedPosts = [];
let isExtracting = false;

// Inject styles inline
function injectStyles() {
  if (document.getElementById('linkedin-export-styles')) return;

  const style = document.createElement('style');
  style.id = 'linkedin-export-styles';
  style.textContent = `
    #linkedin-export-btn {
      position: fixed;
      top: 100px;
      right: 20px;
      z-index: 999999;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
    }

    /* FIX: Hide this button when popup extraction controls are visible */
    #linkedin-export-btn.hidden-during-extraction {
      display: none !important;
    }

    .export-btn-container {
      background: white;
      border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.15);
      overflow: hidden;
    }
    
    .export-main-btn {
      background: linear-gradient(135deg, #0077b5 0%, #00a0dc 100%);
      color: white;
      border: none;
      padding: 14px 20px;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      transition: all 0.3s;
    }
    
    .export-main-btn:hover {
      background: linear-gradient(135deg, #006399 0%, #0077b5 100%);
      transform: translateY(-1px);
    }
    
    .export-menu {
      background: white;
      padding: 10px;
      min-width: 260px;
      max-width: 300px;
    }
    
    .menu-btn {
      width: 100%;
      padding: 12px 16px;
      margin-bottom: 6px;
      border: none;
      background: #f3f6f8;
      color: #333;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      border-radius: 8px;
      text-align: left;
      transition: all 0.2s;
    }
    
    .menu-btn:hover {
      background: #e8eef2;
      transform: translateX(2px);
    }
    
    .menu-btn.danger {
      background: #fee;
      color: #c00;
    }
    
    .menu-btn.danger:hover {
      background: #fdd;
    }
    
    .divider {
      height: 1px;
      background: #e0e0e0;
      margin: 8px 0;
    }
    
    .export-status {
      padding: 10px;
      margin-bottom: 10px;
      border-radius: 6px;
      font-size: 12px;
      text-align: center;
      font-weight: 500;
      display: none;
    }
    
    .export-status.info {
      background: #e3f2fd;
      color: #1976d2;
    }
    
    .export-status.success {
      background: #e8f5e9;
      color: #2e7d32;
    }
    
    .export-status.warning {
      background: #fff3e0;
      color: #f57c00;
    }
    
    .export-status.error {
      background: #ffebee;
      color: #c62828;
    }
    
    #postCount {
      background: #0077b5;
      color: white;
      padding: 2px 8px;
      border-radius: 10px;
      font-size: 11px;
      font-weight: 700;
    }
  `;
  document.head.appendChild(style);
}

// FIX: Check if popup extraction is running
function isPopupExtractionRunning() {
  // Check if the popup's floating controls exist
  return document.getElementById('linkedin-scroll-controls') !== null;
}

// Create the floating export button
function createExportButton() {
  // FIX: Don't create if already exists
  if (document.getElementById('linkedin-export-btn')) return;
  
  // FIX: Don't create if popup extraction is running
  if (isPopupExtractionRunning()) {
    console.log('Popup extraction running, not creating content.js export button');
    return;
  }

  const button = document.createElement('div');
  button.id = 'linkedin-export-btn';
  button.innerHTML = `
    <div class="export-btn-container">
      <button class="export-main-btn" id="exportMainBtn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
          <polyline points="7 10 12 15 17 10"></polyline>
          <line x1="12" y1="15" x2="12" y2="3"></line>
        </svg>
        <span>Export Posts</span>
      </button>
      <div class="export-menu" id="exportMenu" style="display: none;">
        <div class="export-status" id="exportStatus"></div>
        <button class="menu-btn" id="extractBtn">
          📊 Extract Posts (<span id="postCount">0</span>)
        </button>
        <button class="menu-btn" id="autoScrollBtn">
          🔄 Auto-scroll & Extract All
        </button>
        <div class="divider"></div>
        <button class="menu-btn" id="exportJsonBtn">💾 Export as JSON</button>
        <button class="menu-btn" id="exportCsvBtn">📊 Export as CSV</button>
        <button class="menu-btn" id="exportMdBtn">📝 Export as Markdown</button>
        <div class="divider"></div>
        <button class="menu-btn danger" id="clearBtn">🗑️ Clear Data</button>
      </div>
    </div>
  `;

  document.body.appendChild(button);

  // Event listeners
  document.getElementById('exportMainBtn').addEventListener('click', toggleMenu);
  document.getElementById('extractBtn').addEventListener('click', extractPosts);
  document.getElementById('autoScrollBtn').addEventListener('click', autoScrollAndExtract);
  document.getElementById('exportJsonBtn').addEventListener('click', () => exportData('json'));
  document.getElementById('exportCsvBtn').addEventListener('click', () => exportData('csv'));
  document.getElementById('exportMdBtn').addEventListener('click', () => exportData('md'));
  document.getElementById('clearBtn').addEventListener('click', clearData);

  // Load saved posts
  chrome.storage.local.get(['linkedinPosts'], (result) => {
    // FIX: Use linkedinPosts (consistent with popup.js) instead of savedPosts
    if (result.linkedinPosts) {
      extractedPosts = result.linkedinPosts;
      updatePostCount();
    }
  });
}

function toggleMenu() {
  const menu = document.getElementById('exportMenu');
  menu.style.display = menu.style.display === 'none' ? 'block' : 'none';
}

function showStatus(message, type = 'info') {
  const status = document.getElementById('exportStatus');
  if (status) {
    status.textContent = message;
    status.className = `export-status ${type}`;
    status.style.display = 'block';
    setTimeout(() => {
      status.style.display = 'none';
    }, 3000);
  }
}

function updatePostCount() {
  const countElement = document.getElementById('postCount');
  if (countElement) {
    countElement.textContent = extractedPosts.length;
  }
}

function extractPosts() {
  showStatus('Extracting posts...', 'info');

  // Select the <li> elements first to get ALL posts
  let postElements = document.querySelectorAll('ul[role="list"] > li');
  let usedSelector = 'ul[role="list"] > li';
  console.log(`Found ${postElements.length} posts using selector: ${usedSelector}`);
  
  // Fallback selectors if primary doesn't work
  if (postElements.length === 0) {
    const fallbackSelectors = [
      'li.reusable-search__result-container',
      '.entity-result',
      'a[href*="/feed/update"]',
      '.entity-result__content-container',
      '[data-update-id]'
    ];
    
    for (const selector of fallbackSelectors) {
      postElements = document.querySelectorAll(selector);
      if (postElements.length > 0) {
        usedSelector = selector;
        console.log(`Found ${postElements.length} posts using fallback selector: ${selector}`);
        break;
      }
    }
  }

  let newPostsCount = 0;

  postElements.forEach((element, index) => {
    // For link elements, get the parent LI
    let postElement = element;
    if (element.tagName === 'A') {
      postElement = element.closest('li');
    }
    if (!postElement) return;

    const postData = extractPostData(postElement);
    if (postData && !isDuplicate(postData)) {
      extractedPosts.push(postData);
      newPostsCount++;
    }
  });

  // FIX: Save to storage with consistent key (linkedinPosts)
  chrome.storage.local.set({ 
    linkedinPosts: extractedPosts,
    lastExtraction: new Date().toISOString()
  });
  updatePostCount();

  showStatus(`Extracted ${newPostsCount} new posts! Total: ${extractedPosts.length}`, 'success');
}

function extractPostData(postElement) {
  try {
    const data = {
      extractedAt: new Date().toISOString(),
      author: '',
      authorTitle: '',
      authorUrl: '',
      postText: '',
      postUrl: '',
      timestamp: '',
      likes: '',
      comments: '',
      reposts: '',
      imageUrls: [],
      hashtags: [],
      mentions: []
    };

    // Extract author from entity-result__content-actor
    const contentActorElement = postElement.querySelector('.entity-result__content-actor');
    if (contentActorElement) {
      const actorText = contentActorElement.textContent.trim();
      console.log(`Found content actor text: ${actorText}`);
      
      if (actorText) {
        const parts = actorText.split(/[•·|]/);
        if (parts.length >= 1) {
          data.author = parts[0].trim();
        }
        if (parts.length >= 2) {
          data.authorTitle = parts.slice(1).join(' ').trim();
        }
      }
      
      const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
      if (actorLink) {
        data.authorUrl = actorLink.href;
      }
    }
    
    // Get the content container
    let contentContainer = postElement;
    const linkedArea = postElement.querySelector('div.linked-area.flex-1');
    if (linkedArea) {
      contentContainer = linkedArea;
    }
    
    // Fallback author extraction
    if (!data.author) {
      const titleTextContainer = postElement.querySelector('.entity-result__title-text');
      if (titleTextContainer) {
        const authorLink = titleTextContainer.querySelector('a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          const authorNameSpan = authorLink.querySelector('span[aria-hidden="true"]');
          if (authorNameSpan) {
            data.author = authorNameSpan.textContent.trim();
          } else {
            const firstSpan = authorLink.querySelector('span');
            if (firstSpan) {
              data.author = firstSpan.textContent.trim();
            }
          }
        }
      }
    }
    
    // If author still not found, try alternative selectors
    if (!data.author) {
      const authorSelectors = [
        'a.app-aware-link[href*="/in/"]',
        'a[href*="/company/"]',
        '.feed-shared-actor__name a',
        'a[href*="/in/"]'
      ];
      
      let authorLink = null;
      for (const selector of authorSelectors) {
        authorLink = postElement.querySelector(selector);
        if (authorLink) break;
      }
      
      if (authorLink) {
        data.authorUrl = authorLink.href;
        const authorNameEl = authorLink.querySelector('.entity-result__title-line span') ||
                            authorLink.querySelector('.visually-hidden');
        if (authorNameEl) {
          data.author = authorNameEl.textContent.replace(/View.*profile/gi, '').trim();
        } else {
          data.author = authorLink.textContent.replace(/View.*profile/gi, '').trim();
        }
      }
    }

    // Extract author title if not already extracted
    if (!data.authorTitle) {
      const subtitleSelectors = [
        '.entity-result__primary-subtitle',
        '.entity-result__secondary-subtitle', 
        '.feed-shared-actor__description'
      ];
      
      for (const selector of subtitleSelectors) {
        const subtitle = postElement.querySelector(selector);
        if (subtitle && subtitle.textContent.trim()) {
          data.authorTitle = subtitle.textContent.trim();
          break;
        }
      }
    }

    // Extract post text
    const paragraphElement = contentContainer.querySelector('p.entity-result__content-summary');
    if (paragraphElement) {
      data.postText = paragraphElement.innerText.trim();
    } else {
      const textElement = contentContainer.querySelector('.entity-result__summary') ||
                         contentContainer.querySelector('[dir="ltr"]') ||
                         contentContainer.querySelector('.break-words') ||
                         contentContainer.querySelector('.update-components-text');
      if (textElement) {
        data.postText = textElement.innerText.trim();
      } else {
        const fullText = contentContainer.innerText.trim();
        data.postText = fullText.substring(0, 1000);
      }
    }

    // Extract post URL
    const postLinkSelectors = [
      'a[href*="/feed/update/"]',
      'a[href*="/posts/"]',
      '.entity-result__title-text a[href*="/feed/"]'
    ];
    
    for (const selector of postLinkSelectors) {
      const postLink = postElement.querySelector(selector);
      if (postLink && postLink.href) {
        data.postUrl = postLink.href.split('?')[0];
        break;
      }
    }

    // Extract timestamp
    const timeElement = postElement.querySelector('time');
    if (timeElement) {
      data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();
    }

    // Extract hashtags
    const hashtagLinks = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
    hashtagLinks.forEach(tag => {
      const hashtag = tag.textContent.trim();
      if (hashtag && !data.hashtags.includes(hashtag)) {
        data.hashtags.push(hashtag);
      }
    });

    // Extract images
    const images = postElement.querySelectorAll('img[src]:not([src*="static"]):not([src*="ghost"])');
    images.forEach(img => {
      if (img.src && !data.imageUrls.includes(img.src)) {
        data.imageUrls.push(img.src);
      }
    });

    // Extract engagement metrics
    const socialCounts = postElement.querySelector('.social-details-social-counts');
    if (socialCounts) {
      const likesEl = socialCounts.querySelector('.social-details-social-counts__reactions-count');
      if (likesEl) data.likes = likesEl.textContent.trim();
      
      const commentsEl = socialCounts.querySelector('.social-details-social-counts__item--comments');
      if (commentsEl) data.comments = commentsEl.textContent.trim();
      
      const repostsEl = socialCounts.querySelector('.social-details-social-counts__item--reposts');
      if (repostsEl) data.reposts = repostsEl.textContent.trim();
    }

    // Clean up author name
    if (data.author) {
      data.author = data.author
        .replace(/Status is (offline|online|reachable|busy)/gi, '')
        .replace(/View.*profile/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return data;
  } catch (error) {
    console.error('Error extracting post:', error);
    return null;
  }
}

function isDuplicate(newPost) {
  return extractedPosts.some(post =>
    post.postUrl === newPost.postUrl ||
    (post.author === newPost.author && post.postText === newPost.postText)
  );
}

async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'warning');
    return;
  }

  isExtracting = true;
  showStatus('Auto-scrolling and extracting...', 'info');

  const initialCount = extractedPosts.length;
  let scrollAttempts = 0;
  const maxScrollAttempts = 200;  // Increased limit
  let noNewPostsCount = 0;
  let sameHeightCount = 0;
  let lastHeight = document.body.scrollHeight;

  while (scrollAttempts < maxScrollAttempts) {
    const beforeCount = extractedPosts.length;
    const beforeHeight = document.body.scrollHeight;

    extractPosts();

    window.scrollTo(0, document.body.scrollHeight);
    await sleep(2000);

    scrollAttempts++;

    // Track no new posts
    if (extractedPosts.length === beforeCount) {
      noNewPostsCount++;
    } else {
      noNewPostsCount = 0;
    }
    
    // Track same height
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === beforeHeight) {
      sameHeightCount++;
    } else {
      sameHeightCount = 0;
      lastHeight = currentHeight;
    }

    showStatus(`Scrolling... Found ${extractedPosts.length} posts (scroll ${scrollAttempts})`, 'info');
    
    // Use AND logic - BOTH conditions must be true to stop
    if (noNewPostsCount >= 8 && sameHeightCount >= 8) {
      showStatus('No more new posts found, stopping...', 'info');
      break;
    }
  }

  isExtracting = false;
  const newPosts = extractedPosts.length - initialCount;
  showStatus(`Complete! Extracted ${newPosts} new posts. Total: ${extractedPosts.length}`, 'success');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('No posts to export', 'warning');
    return;
  }

  let content, mimeType, filename;
  const timestamp = new Date().toISOString().split('T')[0];

  switch(format) {
    case 'json':
      content = JSON.stringify(extractedPosts, null, 2);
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

  showStatus(`Exported ${extractedPosts.length} posts as ${format.toUpperCase()}`, 'success');
}

function convertToCSV(posts) {
  const headers = ['Author', 'Author Title', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Likes', 'Comments', 'Reposts', 'Hashtags', 'Extracted Date'];

  const escape = (str) => {
    if (!str) return '';
    return `"${String(str).replace(/"/g, '""')}"`;
  };

  const rows = posts.map(post => [
    escape(post.author),
    escape(post.authorTitle),
    escape(post.authorUrl),
    escape(post.postText),
    escape(post.postUrl),
    escape(post.timestamp),
    escape(post.likes),
    escape(post.comments),
    escape(post.reposts),
    escape(post.hashtags.join(', ')),
    escape(new Date(post.extractedAt).toLocaleString())
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}

function convertToMarkdown(posts) {
  let md = `# LinkedIn Saved Posts Export\n\n`;
  md += `**Exported:** ${new Date().toLocaleString()}\n`;
  md += `**Total Posts:** ${posts.length}\n\n`;
  md += `---\n\n`;

  posts.forEach((post, index) => {
    md += `## Post ${index + 1}\n\n`;
    if (post.author) md += `**Author:** [${post.author}](${post.authorUrl})\n\n`;
    if (post.authorTitle) md += `**Title:** ${post.authorTitle}\n\n`;
    if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
    if (post.postUrl) md += `**Link:** [View on LinkedIn](${post.postUrl})\n\n`;
    md += `### Content\n\n${post.postText}\n\n`;
    if (post.hashtags.length > 0) md += `**Tags:** ${post.hashtags.join(' ')}\n\n`;
    if (post.likes || post.comments || post.reposts) {
      md += `**Engagement:** `;
      if (post.likes) md += `👍 ${post.likes} `;
      if (post.comments) md += `💬 ${post.comments} `;
      if (post.reposts) md += `🔄 ${post.reposts}`;
      md += `\n\n`;
    }
    md += `---\n\n`;
  });

  return md;
}

function clearData() {
  if (confirm(`Clear all ${extractedPosts.length} posts?`)) {
    extractedPosts = [];
    // FIX: Clear the correct storage key
    chrome.storage.local.set({ linkedinPosts: [] });
    updatePostCount();
    showStatus('All data cleared', 'success');
  }
}

// FIX: Watch for popup extraction controls appearing/disappearing
function setupExtractionWatcher() {
  // Check periodically if popup extraction is running
  setInterval(() => {
    const exportBtn = document.getElementById('linkedin-export-btn');
    const popupControls = document.getElementById('linkedin-scroll-controls');
    
    if (exportBtn) {
      if (popupControls) {
        // Hide our button when popup controls are visible
        exportBtn.classList.add('hidden-during-extraction');
      } else {
        // Show our button when popup controls are gone
        exportBtn.classList.remove('hidden-during-extraction');
      }
    }
  }, 1000);
}

// Initialize
function init() {
  if (window.location.href.includes('/my-items/saved-posts')) {
    // Always inject styles and create button
    injectStyles();
    createExportButton();
    setupExtractionWatcher();
    console.log('LinkedIn Export Extension (content.js) initialized v2.8.1');
    
    // Hide if popup extraction is running
    chrome.storage.local.get(['autoExtractActive'], (result) => {
      if (result.autoExtractActive) {
        const exportBtn = document.getElementById('linkedin-export-btn');
        if (exportBtn) {
          exportBtn.style.display = 'none';
        }
      }
    });
  }
}

// FIX: Don't initialize immediately if popup extraction might be running
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  // Small delay to let popup.js cleanup run first if needed
  setTimeout(init, 500);
}

// Reinitialize after URL changes (SPA navigation)
let lastUrl = location.href;
new MutationObserver(() => {
  const url = location.href;
  if (url !== lastUrl) {
    lastUrl = url;
    setTimeout(init, 1000);
  }
}).observe(document, { subtree: true, childList: true });

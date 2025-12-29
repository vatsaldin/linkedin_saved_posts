let extractedPosts = [];
let isExtracting = false;

// Initialize database and load data on popup open
async function initializePopup() {
  try {
    // Initialize database
    await postsDB.init();
    
    // Load posts from IndexedDB
    extractedPosts = await postsDB.getAllPosts();
    
    // Get stats
    const stats = await postsDB.getStats();
    
    updateStats();
    
    if (stats.lastExtraction) {
      document.getElementById('lastExtraction').textContent = 
        new Date(stats.lastExtraction).toLocaleString();
    }
    
    console.log(`Loaded ${extractedPosts.length} posts from IndexedDB cache`);
    
    // Migrate from chrome.storage if needed (backward compatibility)
    await migrateFromChromeStorage();
    
  } catch (error) {
    console.error('Error initializing popup:', error);
    // Fallback to chrome.storage if IndexedDB fails
    fallbackToChromeStorage();
  }
}

// Migrate data from chrome.storage to IndexedDB (one-time migration)
async function migrateFromChromeStorage() {
  chrome.storage.local.get(['savedPosts', 'lastExtraction'], async (result) => {
    if (result.savedPosts && result.savedPosts.length > 0) {
      const importResult = await postsDB.addPosts(result.savedPosts);
      
      if (importResult.addedCount > 0) {
        console.log(`Migrated ${importResult.addedCount} posts from chrome.storage to IndexedDB`);
        extractedPosts = await postsDB.getAllPosts();
        updateStats();
        
        // Clear chrome.storage after successful migration
        // chrome.storage.local.remove(['savedPosts']);
      }
    }
  });
}

// Fallback to chrome.storage if IndexedDB is not available
function fallbackToChromeStorage() {
  chrome.storage.local.get(['savedPosts', 'lastExtraction'], (result) => {
    extractedPosts = result.savedPosts || [];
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

async function extractPosts() {
  showStatus('Extracting posts from page...', 'info');
  showProgress(true);
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPostsFromPage
    });
    
    showProgress(false);
    
    if (results && results[0] && results[0].result) {
      const newPosts = results[0].result;
      console.log('Extracted posts:', newPosts);
      
      // Add posts to IndexedDB (handles deduplication internally)
      const dbResult = await postsDB.addPosts(newPosts);
      
      // Reload posts from DB
      extractedPosts = await postsDB.getAllPosts();
      
      updateStats();
      document.getElementById('lastExtraction').textContent = new Date().toLocaleString();
      
      showStatus(`✅ Extracted ${dbResult.addedCount} new posts! (${dbResult.duplicateCount} duplicates skipped) Total: ${dbResult.total}`, 'success');
    } else {
      showStatus('❌ No posts found. Make sure you\'re on the saved posts page.', 'error');
    }
  } catch (error) {
    showProgress(false);
    console.error('Extraction error:', error);
    showStatus('❌ Error extracting posts: ' + error.message, 'error');
  }
}

async function autoScrollAndExtract() {
  if (isExtracting) {
    showStatus('Already extracting...', 'info');
    return;
  }
  
  isExtracting = true;
  showStatus('Auto-scrolling and extracting all posts...', 'info');
  showProgress(true);
  
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: autoScrollAndExtractAll
    });
    
    isExtracting = false;
    showProgress(false);
    
    if (results && results[0] && results[0].result) {
      const newPosts = results[0].result;
      console.log('Extracted posts after scrolling:', newPosts);
      
      // Add posts to IndexedDB (handles deduplication internally)
      const dbResult = await postsDB.addPosts(newPosts);
      
      // Reload posts from DB
      extractedPosts = await postsDB.getAllPosts();
      
      updateStats();
      document.getElementById('lastExtraction').textContent = new Date().toLocaleString();
      
      showStatus(`✅ Completed! Extracted ${dbResult.addedCount} new posts. (${dbResult.duplicateCount} duplicates skipped) Total: ${dbResult.total}`, 'success');
    }
  } catch (error) {
    isExtracting = false;
    showProgress(false);
    console.error('Auto-scroll error:', error);
    showStatus('❌ Error during auto-scroll: ' + error.message, 'error');
  }
}

// =====================================================
// URL EXTRACTION FUNCTIONS (from v2.2.0)
// =====================================================

function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  const matches = text.match(urlPattern) || [];
  
  const cleanedUrls = matches.map(url => {
    return url.replace(/[.,;:!?)}\]]+$/, '');
  });
  
  return [...new Set(cleanedUrls)];
}

function enrichPostsWithUrls(posts) {
  return posts.map(post => {
    const extractedUrls = extractUrlsFromText(post.postText);
    return {
      ...post,
      extractedUrls: extractedUrls
    };
  });
}

// =====================================================
<<<<<<< HEAD
=======
// URL EXTRACTION FUNCTIONS
// =====================================================

// Function to extract URLs from postText
function extractUrlsFromText(text) {
  if (!text || typeof text !== 'string') return [];
  
  // Regex pattern to match URLs (including lnkd.in short links)
  const urlPattern = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;
  
  const matches = text.match(urlPattern) || [];
  
  // Clean up URLs (remove trailing punctuation)
  const cleanedUrls = matches.map(url => {
    return url.replace(/[.,;:!?)}\]]+$/, '');
  });
  
  // Remove duplicates
  return [...new Set(cleanedUrls)];
}

// Function to add extracted URLs to posts
function enrichPostsWithUrls(posts) {
  return posts.map(post => {
    const extractedUrls = extractUrlsFromText(post.postText);
    return {
      ...post,
      extractedUrls: extractedUrls
    };
  });
}

// =====================================================
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('⚠️ No posts to export', 'error');
    return;
  }

  let content, mimeType, filename;
  const timestamp = new Date().toISOString().split('T')[0];

  switch(format) {
    case 'json':
<<<<<<< HEAD
=======
      // Enrich posts with extracted URLs before JSON export
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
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
<<<<<<< HEAD
=======
  // Enrich posts with extracted URLs
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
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
<<<<<<< HEAD
    escape(post.hashtags ? post.hashtags.join(', ') : ''),
    escape(post.imageUrls ? post.imageUrls.join(', ') : ''),
    escape(post.extractedUrls ? post.extractedUrls.join(', ') : ''),
=======
    escape(post.hashtags.join(', ')),
    escape(post.imageUrls.join(', ')),
    escape(post.extractedUrls.join(', ')),
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
    escape(new Date(post.extractedAt).toLocaleString())
  ].join(','));

  return [headers.join(','), ...rows].join('\n');
}

function convertToMarkdown(posts) {
<<<<<<< HEAD
=======
  // Enrich posts with extracted URLs
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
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
    
<<<<<<< HEAD
=======
    // Add extracted URLs section
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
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
      chrome.storage.local.set({ savedPosts: [], lastExtraction: null });
      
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
// FUNCTIONS TO INJECT INTO PAGE (from v2.2.0)
// =====================================================

function extractPostsFromPage() {
  const posts = [];
  
<<<<<<< HEAD
=======
  // For LinkedIn Saved Posts page, find the list items containing saved posts
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
  const postSelectors = [
    'li.reusable-search__result-container',
    '.entity-result',
    '.entity-result__content-container',
    '[data-update-id]',
    'ul[role="list"] > li',
    '.feed-shared-update-v2',
    '.occludable-update',
    'div[data-id^="urn:li:activity"]',
    '.reusable-search__result-container'
  ];
  
  let postElements = [];
  for (const selector of postSelectors) {
    postElements = document.querySelectorAll(selector);
    if (postElements.length > 0) {
      console.log(`Found ${postElements.length} posts using selector: ${selector}`);
      break;
    }
  }
  
  console.log(`Total post elements found: ${postElements.length}`);
  
  postElements.forEach((postElement, index) => {
    try {
      // Try to expand "See more" buttons before extraction
      const seeMoreButtons = postElement.querySelectorAll('button');
      seeMoreButtons.forEach(btn => {
        const btnText = btn.textContent.toLowerCase();
        if (btnText.includes('see more') || btnText.includes('…more') || btnText.includes('show more')) {
          try {
            btn.click();
          } catch (e) {}
        }
      });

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
        hashtags: []
      };

      const isSavedPostsPage = postElement.classList.contains('entity-result__content-container') ||
                               postElement.classList.contains('entity-result') ||
                               postElement.classList.contains('reusable-search__result-container') ||
                               postElement.querySelector('.entity-result__content-container');
      
      const hasUpdateId = postElement.hasAttribute('data-update-id');
      const isListItem = postElement.tagName === 'LI';
      
      if (isSavedPostsPage) {
<<<<<<< HEAD
        // Extract author from entity-result__content-actor (v2.2.0 feature)
        const contentActorElement = postElement.querySelector('.entity-result__content-actor');
        if (contentActorElement) {
          const actorText = contentActorElement.textContent.trim();
          console.log(`Found content actor text: ${actorText}`);
          
          if (actorText) {
=======
        // ============================================================
        // NEW: Extract author from entity-result__content-actor
        // Target: entity-result__content-actor pt0 t-12 t-black--light
        // ============================================================
        const contentActorElement = postElement.querySelector('.entity-result__content-actor');
        if (contentActorElement) {
          // The content actor contains the original post author info
          // Usually formatted like "Author Name • Title/Description"
          const actorText = contentActorElement.textContent.trim();
          console.log(`Found content actor text: ${actorText}`);
          
          // Parse the actor text - typically "Name • Title" or just text
          if (actorText) {
            // Split by bullet point or other separators
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
            const parts = actorText.split(/[•·|]/);
            if (parts.length >= 1) {
              data.author = parts[0].trim();
            }
            if (parts.length >= 2) {
              data.authorTitle = parts.slice(1).join(' ').trim();
            }
          }
          
<<<<<<< HEAD
=======
          // Try to find author URL within the content actor
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
          const actorLink = contentActorElement.querySelector('a[href*="/in/"], a[href*="/company/"]');
          if (actorLink) {
            data.authorUrl = actorLink.href;
          }
        }
        
<<<<<<< HEAD
        // Fallback author extraction
=======
        // Fallback: Extract author name from the title link if content-actor didn't work
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
        if (!data.author) {
          const titleTextContainer = postElement.querySelector('.entity-result__title-text');
          if (titleTextContainer) {
            const authorLink = titleTextContainer.querySelector('a');
            if (authorLink) {
              data.authorUrl = authorLink.href;
<<<<<<< HEAD
=======
              // Get the visible author name from aria-hidden span (avoids "View profile" text)
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
              const authorNameSpan = authorLink.querySelector('span[aria-hidden="true"]');
              if (authorNameSpan) {
                data.author = authorNameSpan.textContent.trim();
              } else {
<<<<<<< HEAD
=======
                // Fallback: get first text node or span
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
                const firstSpan = authorLink.querySelector('span');
                if (firstSpan) {
                  data.author = firstSpan.textContent.trim();
                }
              }
            }
          }
        }
        
        if (!data.author) {
          const authorLink = postElement.querySelector('a.app-aware-link[href*="/in/"]') ||
                            postElement.querySelector('a[href*="/company/"]');
          if (authorLink) {
            data.authorUrl = authorLink.href;
            const visibleName = authorLink.querySelector('span[aria-hidden="true"]');
            data.author = visibleName ? visibleName.textContent.trim() : '';
          }
        }

<<<<<<< HEAD
=======
        // Extract author title/subtitle if not already extracted from content-actor
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
        if (!data.authorTitle) {
          const subtitleEl = postElement.querySelector('.entity-result__primary-subtitle');
          if (subtitleEl) {
            data.authorTitle = subtitleEl.textContent.trim();
          }
        }

<<<<<<< HEAD
        // Extract post text
=======
        // Extract post text from entity-result__content-summary
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
        const contentSummary = postElement.querySelector('.entity-result__content-summary');
        if (contentSummary) {
          const textParagraph = contentSummary.querySelector('p');
          if (textParagraph) {
            data.postText = textParagraph.textContent.trim();
          } else {
            data.postText = contentSummary.textContent.trim();
          }
        }
        
        if (!data.postText) {
          const altTextSelectors = [
            '.entity-result__summary',
            '.entity-result__content p',
            '[dir="ltr"]'
          ];
          for (const sel of altTextSelectors) {
            const el = postElement.querySelector(sel);
            if (el && el.textContent.trim()) {
              data.postText = el.textContent.trim();
              break;
            }
          }
        }

<<<<<<< HEAD
        // Extract post URL
=======
        // Extract post URL from saved posts
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
        const postLinkSelectors = [
          'a[href*="/feed/update/"]',
          'a[href*="/posts/"]',
          '.entity-result__content a[href*="linkedin.com"]'
        ];
        
        for (const sel of postLinkSelectors) {
          const postLink = postElement.querySelector(sel);
          if (postLink && postLink.href) {
            data.postUrl = postLink.href.split('?')[0];
            break;
          }
        }

        const timeEl = postElement.querySelector('time');
        if (timeEl) {
          data.timestamp = timeEl.getAttribute('datetime') || timeEl.textContent.trim();
        }
        
      } else if (hasUpdateId || isListItem) {
        // Feed posts extraction
        const authorLink = postElement.querySelector('a.app-aware-link[href*="/in/"]') ||
                          postElement.querySelector('a[href*="/company/"]') ||
                          postElement.querySelector('.feed-shared-actor__container-link') ||
                          postElement.querySelector('.update-components-actor__container a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          const authorNameEl = authorLink.querySelector('.feed-shared-actor__name') ||
                              authorLink.querySelector('.update-components-actor__name') ||
                              postElement.querySelector('.feed-shared-actor__name') ||
                              postElement.querySelector('.update-components-actor__name') ||
                              authorLink.querySelector('span[aria-hidden="true"]');
          if (authorNameEl) {
            data.author = authorNameEl.textContent.trim();
          } else {
            data.author = authorLink.textContent.trim();
          }
        }

        const authorTitle = postElement.querySelector('.feed-shared-actor__description') ||
                           postElement.querySelector('.update-components-actor__description');
        if (authorTitle) data.authorTitle = authorTitle.textContent.trim();

        const timeElement = postElement.querySelector('time') ||
                           postElement.querySelector('.feed-shared-actor__sub-description time');
        if (timeElement) data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();

        const textSelectors = [
          '[data-update-id] [class*="update-components-text"]',
          '.update-components-text',
          '.feed-shared-inline-show-more-text',
          '.feed-shared-text',
          '.break-words',
          '[dir="ltr"]'
        ];
        
        let postTextElement = null;
        for (const selector of textSelectors) {
          postTextElement = postElement.querySelector(selector);
          if (postTextElement && postTextElement.textContent.trim()) break;
        }
        
        if (postTextElement) {
          const visibleSpan = postTextElement.querySelector('span[dir="ltr"]');
          data.postText = (visibleSpan || postTextElement).textContent.trim();
        }

        const images = postElement.querySelectorAll('img.feed-shared-image__image, img[alt]');
        images.forEach(img => {
          if (img.src && !img.src.includes('static') && !img.src.includes('ghost')) {
            data.imageUrls.push(img.src);
          }
        });

        const socialCountsElement = postElement.querySelector('.social-details-social-counts');
        if (socialCountsElement) {
          const likesElement = socialCountsElement.querySelector('.social-details-social-counts__reactions-count');
          if (likesElement) data.likes = likesElement.textContent.trim();

          const commentsElement = socialCountsElement.querySelector('.social-details-social-counts__item--comments');
          if (commentsElement) data.comments = commentsElement.textContent.trim();

          const repostsElement = socialCountsElement.querySelector('.social-details-social-counts__item--reposts');
          if (repostsElement) data.reposts = repostsElement.textContent.trim();
        }

        const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                        postElement.querySelector('a[href*="/activity-"]') ||
                        postElement.querySelector('a[href*="/feed/update/"]');
        if (postLink) {
          data.postUrl = postLink.href ? postLink.href.split('?')[0] : '';
        }
      } else {
        // Original feed post extraction
        const authorLink = postElement.querySelector('.feed-shared-actor__container-link') ||
                          postElement.querySelector('a.app-aware-link[href*="/in/"]');
        if (authorLink) data.authorUrl = authorLink.href;

        const authorName = postElement.querySelector('.feed-shared-actor__name') ||
                          postElement.querySelector('.update-components-actor__name');
        if (authorName) data.author = authorName.textContent.trim();

        const authorTitle = postElement.querySelector('.feed-shared-actor__description') ||
                           postElement.querySelector('.update-components-actor__description');
        if (authorTitle) data.authorTitle = authorTitle.textContent.trim();

        const timeElement = postElement.querySelector('.feed-shared-actor__sub-description time') ||
                           postElement.querySelector('time');
        if (timeElement) data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();

        const textSelectors = [
          '.feed-shared-inline-show-more-text',
          '.feed-shared-text',
          '.break-words',
          '.update-components-text',
          '[dir="ltr"]'
        ];
        
        let postTextElement = null;
        for (const selector of textSelectors) {
          postTextElement = postElement.querySelector(selector);
          if (postTextElement && postTextElement.textContent.trim()) break;
        }
        
        if (postTextElement) {
          const visibleSpan = postTextElement.querySelector('span[dir="ltr"]');
          data.postText = (visibleSpan || postTextElement).textContent.trim();
        }

        const images = postElement.querySelectorAll('img.feed-shared-image__image, img[alt]');
        images.forEach(img => {
          if (img.src && !img.src.includes('static') && !img.src.includes('ghost')) {
            data.imageUrls.push(img.src);
          }
        });

        const socialCountsElement = postElement.querySelector('.social-details-social-counts');
        if (socialCountsElement) {
          const likesElement = socialCountsElement.querySelector('.social-details-social-counts__reactions-count');
          if (likesElement) data.likes = likesElement.textContent.trim();

          const commentsElement = socialCountsElement.querySelector('.social-details-social-counts__item--comments');
          if (commentsElement) data.comments = commentsElement.textContent.trim();

          const repostsElement = socialCountsElement.querySelector('.social-details-social-counts__item--reposts');
          if (repostsElement) data.reposts = repostsElement.textContent.trim();
        }

        const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                        postElement.querySelector('a[href*="/activity-"]') ||
                        postElement.querySelector('[data-urn]');
        if (postLink) {
          data.postUrl = postLink.href ? postLink.href.split('?')[0] : '';
        }
      }

      // Extract hashtags
      const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
      hashtagElements.forEach(tag => {
        const hashtag = tag.textContent.trim();
        if (hashtag && !data.hashtags.includes(hashtag)) {
          data.hashtags.push(hashtag);
        }
      });

      // Clean up author name
      if (data.author) {
        data.author = data.author
          .replace(/Status is (offline|online|reachable|busy)/gi, '')
          .replace(/View.*profile/gi, '')
          .replace(/\s+/g, ' ')
          .trim();
      }

      if (data.author || data.postText) {
        console.log(`Post ${index + 1} extracted:`, data.author, data.postText.substring(0, 50));
        posts.push(data);
      }
    } catch (error) {
      console.error('Error extracting post:', error);
    }
  });
  
  console.log(`Total posts extracted: ${posts.length}`);
  return posts;
}

async function autoScrollAndExtractAll() {
  const allPosts = [];
  let lastHeight = 0;
  let noChangeCount = 0;
  
  for (let i = 0; i < 30; i++) {
    const posts = extractPostsFromPage();
    posts.forEach(post => {
      if (!allPosts.some(p => p.postUrl === post.postUrl || 
          (p.author === post.author && p.postText === post.postText))) {
        allPosts.push(post);
      }
    });
    
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      noChangeCount++;
      if (noChangeCount >= 3) break;
    } else {
      noChangeCount = 0;
    }
    lastHeight = currentHeight;
  }
  
  return allPosts;
}

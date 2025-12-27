let extractedPosts = [];
let isExtracting = false;

// Load saved data on popup open
chrome.storage.local.get(['savedPosts', 'lastExtraction'], (result) => {
  extractedPosts = result.savedPosts || [];
  updateStats();
  
  if (result.lastExtraction) {
    document.getElementById('lastExtraction').textContent = 
      new Date(result.lastExtraction).toLocaleString();
  }
});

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
      let addedCount = 0;
      
      newPosts.forEach(post => {
        if (!isDuplicate(post)) {
          extractedPosts.push(post);
          addedCount++;
        }
      });
      
      chrome.storage.local.set({ 
        savedPosts: extractedPosts,
        lastExtraction: new Date().toISOString()
      });
      
      updateStats();
      document.getElementById('lastExtraction').textContent = new Date().toLocaleString();
      
      showStatus(`✅ Extracted ${addedCount} new posts! Total: ${extractedPosts.length}`, 'success');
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
      let addedCount = 0;
      
      newPosts.forEach(post => {
        if (!isDuplicate(post)) {
          extractedPosts.push(post);
          addedCount++;
        }
      });
      
      chrome.storage.local.set({ 
        savedPosts: extractedPosts,
        lastExtraction: new Date().toISOString()
      });
      
      updateStats();
      document.getElementById('lastExtraction').textContent = new Date().toLocaleString();
      
      showStatus(`✅ Completed! Extracted ${addedCount} new posts. Total: ${extractedPosts.length}`, 'success');
    }
  } catch (error) {
    isExtracting = false;
    showProgress(false);
    console.error('Auto-scroll error:', error);
    showStatus('❌ Error during auto-scroll: ' + error.message, 'error');
  }
}

function isDuplicate(newPost) {
  return extractedPosts.some(post => 
    post.postUrl === newPost.postUrl || 
    (post.author === newPost.author && post.postText === newPost.postText)
  );
}

function exportData(format) {
  if (extractedPosts.length === 0) {
    showStatus('⚠️ No posts to export', 'error');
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

  showStatus(`✅ Exported ${extractedPosts.length} posts as ${format.toUpperCase()}`, 'success');
}

function convertToCSV(posts) {
  const headers = ['Author', 'Author Title', 'Author URL', 'Post Text', 'Post URL', 'Timestamp', 'Likes', 'Comments', 'Reposts', 'Hashtags', 'Image URLs', 'Extracted Date'];
  
  const escape = (str) => {
    if (str === null || str === undefined) return '';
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
    escape(post.imageUrls.join(', ')),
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
    md += `**Author:** [${post.author}](${post.authorUrl})\n\n`;
    if (post.authorTitle) md += `**Title:** ${post.authorTitle}\n\n`;
    if (post.timestamp) md += `**Posted:** ${post.timestamp}\n\n`;
    if (post.postUrl) md += `**Link:** ${post.postUrl}\n\n`;
    
    md += `### Content\n\n`;
    md += `${post.postText}\n\n`;
    
    if (post.hashtags.length > 0) {
      md += `**Hashtags:** ${post.hashtags.join(' ')}\n\n`;
    }
    
    if (post.likes || post.comments || post.reposts) {
      md += `**Engagement:** `;
      if (post.likes) md += `👍 ${post.likes} `;
      if (post.comments) md += `💬 ${post.comments} `;
      if (post.reposts) md += `🔄 ${post.reposts}`;
      md += `\n\n`;
    }
    
    if (post.imageUrls.length > 0) {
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

function clearData() {
  if (confirm(`Are you sure you want to clear all ${extractedPosts.length} saved posts?`)) {
    extractedPosts = [];
    chrome.storage.local.set({ savedPosts: [], lastExtraction: null });
    updateStats();
    document.getElementById('lastExtraction').textContent = 'Never';
    showStatus('✅ All data cleared', 'success');
  }
}

// Functions to inject into page
function extractPostsFromPage() {
  const posts = [];
  
  // Try multiple selectors for LinkedIn posts
  const postSelectors = [
    '.entity-result__content-container',  // Saved posts page
    '[data-update-id]',  // Posts with update ID attribute
    'ul[role="list"] > li',  // List items in main feed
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
          } catch (e) {
            // Button click might fail, that's ok
          }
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

      // Check what type of post element this is
      const isSavedPostsPage = postElement.classList.contains('entity-result__content-container');
      const hasUpdateId = postElement.hasAttribute('data-update-id');
      const isListItem = postElement.tagName === 'LI';
      
      if (isSavedPostsPage) {
        // Extract author info from saved posts
        const authorLink = postElement.querySelector('.entity-result__title-text a') ||
                          postElement.querySelector('a.app-aware-link[href*="/in/"]') ||
                          postElement.querySelector('a[href*="/company/"]');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          data.author = authorLink.textContent.trim();
        }

        // Extract subtitle/description
        const subtitle = postElement.querySelector('.entity-result__primary-subtitle') ||
                        postElement.querySelector('.entity-result__summary');
        if (subtitle) data.authorTitle = subtitle.textContent.trim();

        // Extract post text from saved posts
        const postTextElement = postElement.querySelector('.entity-result__summary') ||
                               postElement.querySelector('.entity-result__content') ||
                               postElement.querySelector('[dir="ltr"]');
        if (postTextElement) {
          data.postText = postTextElement.textContent.trim();
        }

        // Extract post URL from saved posts
        const postLink = postElement.querySelector('a[href*="/posts/"]') ||
                        postElement.querySelector('a[href*="/feed/update/"]') ||
                        postElement.querySelector('.entity-result__title-text a');
        if (postLink) {
          data.postUrl = postLink.href.split('?')[0];
        }
      } else if (hasUpdateId || isListItem) {
        // Handle posts with data-update-id or list items
        
        // Extract author info
        const authorLink = postElement.querySelector('a.app-aware-link[href*="/in/"]') ||
                          postElement.querySelector('a[href*="/company/"]') ||
                          postElement.querySelector('.feed-shared-actor__container-link') ||
                          postElement.querySelector('.update-components-actor__container a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
          // Get author name from link or nearby element
          const authorNameEl = authorLink.querySelector('.feed-shared-actor__name') ||
                              authorLink.querySelector('.update-components-actor__name') ||
                              postElement.querySelector('.feed-shared-actor__name') ||
                              postElement.querySelector('.update-components-actor__name');
          if (authorNameEl) {
            data.author = authorNameEl.textContent.trim();
          } else {
            data.author = authorLink.textContent.trim();
          }
        }

        const authorTitle = postElement.querySelector('.feed-shared-actor__description') ||
                           postElement.querySelector('.update-components-actor__description');
        if (authorTitle) data.authorTitle = authorTitle.textContent.trim();

        // Extract timestamp
        const timeElement = postElement.querySelector('time') ||
                           postElement.querySelector('.feed-shared-actor__sub-description time');
        if (timeElement) data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();

        // Extract post text - prioritize update-components-text for data-update-id posts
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

        // Extract images
        const images = postElement.querySelectorAll('img.feed-shared-image__image, img[alt]');
        images.forEach(img => {
          if (img.src && !img.src.includes('static') && !img.src.includes('ghost')) {
            data.imageUrls.push(img.src);
          }
        });

        // Extract engagement metrics
        const socialCountsElement = postElement.querySelector('.social-details-social-counts');
        if (socialCountsElement) {
          const likesElement = socialCountsElement.querySelector('.social-details-social-counts__reactions-count');
          if (likesElement) data.likes = likesElement.textContent.trim();

          const commentsElement = socialCountsElement.querySelector('.social-details-social-counts__item--comments');
          if (commentsElement) data.comments = commentsElement.textContent.trim();

          const repostsElement = socialCountsElement.querySelector('.social-details-social-counts__item--reposts');
          if (repostsElement) data.reposts = repostsElement.textContent.trim();
        }

        // Try to get post URL
        const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                        postElement.querySelector('a[href*="/activity-"]') ||
                        postElement.querySelector('a[href*="/feed/update/"]');
        if (postLink) {
          data.postUrl = postLink.href ? postLink.href.split('?')[0] : '';
        }
      } else {
        // Original feed post extraction logic
        const authorLink = postElement.querySelector('.feed-shared-actor__container-link') ||
                          postElement.querySelector('a.app-aware-link[href*="/in/"]');
        if (authorLink) data.authorUrl = authorLink.href;

        const authorName = postElement.querySelector('.feed-shared-actor__name') ||
                          postElement.querySelector('.update-components-actor__name');
        if (authorName) data.author = authorName.textContent.trim();

        const authorTitle = postElement.querySelector('.feed-shared-actor__description') ||
                           postElement.querySelector('.update-components-actor__description');
        if (authorTitle) data.authorTitle = authorTitle.textContent.trim();

        // Extract timestamp
        const timeElement = postElement.querySelector('.feed-shared-actor__sub-description time') ||
                           postElement.querySelector('time');
        if (timeElement) data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();

        // Extract post text with multiple selectors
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

        // Extract images
        const images = postElement.querySelectorAll('img.feed-shared-image__image, img[alt]');
        images.forEach(img => {
          if (img.src && !img.src.includes('static') && !img.src.includes('ghost')) {
            data.imageUrls.push(img.src);
          }
        });

        // Extract engagement metrics
        const socialCountsElement = postElement.querySelector('.social-details-social-counts');
        if (socialCountsElement) {
          const likesElement = socialCountsElement.querySelector('.social-details-social-counts__reactions-count');
          if (likesElement) data.likes = likesElement.textContent.trim();

          const commentsElement = socialCountsElement.querySelector('.social-details-social-counts__item--comments');
          if (commentsElement) data.comments = commentsElement.textContent.trim();

          const repostsElement = socialCountsElement.querySelector('.social-details-social-counts__item--reposts');
          if (repostsElement) data.reposts = repostsElement.textContent.trim();
        }

        // Try to get post URL
        const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                        postElement.querySelector('a[href*="/activity-"]') ||
                        postElement.querySelector('[data-urn]');
        if (postLink) {
          data.postUrl = postLink.href ? postLink.href.split('?')[0] : '';
        }
      }

      // Extract hashtags (works for all page types)
      const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
      hashtagElements.forEach(tag => {
        const hashtag = tag.textContent.trim();
        if (hashtag && !data.hashtags.includes(hashtag)) {
          data.hashtags.push(hashtag);
        }
      });

      // Only add post if it has meaningful content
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

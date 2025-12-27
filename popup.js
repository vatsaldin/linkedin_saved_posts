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

// ============================================================
// Functions to inject into page - UPDATED WITH RECOMMENDED SELECTORS
// ============================================================

function extractPostsFromPage() {
  const posts = [];
  
  // PRIMARY METHOD: Use the recommended selectors from LinkedIn's structure
  // Parent context: Each post is wrapped in a <li> element within ul[role="list"]
  // Container: div.linked-area.flex-1 - Contains all post content (inside each li)
  // Direct text: Use .innerText on the container to get full post text
  // Paragraph: p.entity-result__content-summary - The actual text paragraph
  
  // IMPORTANT: Select the <li> elements first to get ALL posts
  // Then we'll extract content from div.linked-area.flex-1 inside each one
  let postElements = document.querySelectorAll('ul[role="list"] > li');
  let usedSelector = 'ul[role="list"] > li';
  console.log(`Found ${postElements.length} posts using selector: ${usedSelector}`);
  
  // Fallback to other selectors if needed
  if (postElements.length === 0) {
    const alternativeSelectors = [
      '.entity-result__content-container',
      '[data-update-id]',
      '.feed-shared-update-v2',
      '.occludable-update',
      'div[data-id^="urn:li:activity"]',
      '.reusable-search__result-container'
    ];
    
    for (const selector of alternativeSelectors) {
      postElements = document.querySelectorAll(selector);
      if (postElements.length > 0) {
        usedSelector = selector;
        console.log(`Found ${postElements.length} posts using fallback selector: ${selector}`);
        break;
      }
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

      // Determine element type
      const isLinkedAreaContainer = postElement.classList.contains('linked-area') && postElement.classList.contains('flex-1');
      const isListItem = postElement.tagName === 'LI';
      const hasUpdateId = postElement.hasAttribute('data-update-id');
      
      // ============================================================
      // RECOMMENDED EXTRACTION METHOD (from image)
      // ============================================================
      if (isLinkedAreaContainer || isListItem) {
        // Get the content container - either the element itself or find it inside
        let contentContainer = postElement;
        if (isListItem) {
          // Find the div.linked-area.flex-1 inside the list item
          const linkedArea = postElement.querySelector('div.linked-area.flex-1');
          if (linkedArea) {
            contentContainer = linkedArea;
          }
        }
        
        // EXTRACT POST TEXT - Use the recommended methods:
        // 1. Try p.entity-result__content-summary first (specific paragraph)
        // 2. Fall back to .innerText on the container
        const paragraphElement = contentContainer.querySelector('p.entity-result__content-summary');
        if (paragraphElement) {
          data.postText = paragraphElement.innerText.trim();
        } else {
          // Alternative text selectors
          const textElement = contentContainer.querySelector('.entity-result__summary') ||
                             contentContainer.querySelector('[dir="ltr"]') ||
                             contentContainer.querySelector('.break-words');
          if (textElement) {
            data.postText = textElement.innerText.trim();
          } else {
            // Last resort: use innerText on the entire container
            data.postText = contentContainer.innerText.trim();
          }
        }
        
        // EXTRACT AUTHOR INFO
        const authorSelectors = [
          '.entity-result__title-text a',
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
          // Get clean author name
          const authorNameEl = authorLink.querySelector('.entity-result__title-line span') ||
                              authorLink.querySelector('.visually-hidden');
          if (authorNameEl) {
            data.author = authorNameEl.textContent.replace(/View.*profile/i, '').trim();
          } else {
            data.author = authorLink.textContent.replace(/View.*profile/i, '').trim();
          }
        }
        
        // EXTRACT AUTHOR TITLE/SUBTITLE
        const subtitleSelectors = [
          '.entity-result__primary-subtitle',
          '.entity-result__secondary-subtitle',
          '.entity-result__summary',
          '.feed-shared-actor__description'
        ];
        
        for (const selector of subtitleSelectors) {
          const subtitle = postElement.querySelector(selector);
          if (subtitle && subtitle.textContent.trim()) {
            data.authorTitle = subtitle.textContent.trim();
            break;
          }
        }
        
        // EXTRACT POST URL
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
        
        // EXTRACT TIMESTAMP
        const timeElement = postElement.querySelector('time');
        if (timeElement) {
          data.timestamp = timeElement.getAttribute('datetime') || timeElement.textContent.trim();
        }
        
      } else if (hasUpdateId) {
        // Handle posts with data-update-id (feed posts)
        
        // Extract author info
        const authorLink = postElement.querySelector('a.app-aware-link[href*="/in/"]') ||
                          postElement.querySelector('a[href*="/company/"]') ||
                          postElement.querySelector('.feed-shared-actor__container-link') ||
                          postElement.querySelector('.update-components-actor__container a');
        if (authorLink) {
          data.authorUrl = authorLink.href;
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

        // Extract post text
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
          data.postText = (visibleSpan || postTextElement).innerText.trim();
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

        // Get post URL
        const postLink = postElement.querySelector('a[href*="/posts/"]') || 
                        postElement.querySelector('a[href*="/activity-"]') ||
                        postElement.querySelector('a[href*="/feed/update/"]');
        if (postLink) {
          data.postUrl = postLink.href ? postLink.href.split('?')[0] : '';
        }
      } else {
        // FALLBACK: Original feed post extraction logic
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
          data.postText = (visibleSpan || postTextElement).innerText.trim();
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

      // EXTRACT HASHTAGS (works for all page types)
      const hashtagElements = postElement.querySelectorAll('a[href*="/feed/hashtag/"]');
      hashtagElements.forEach(tag => {
        const hashtag = tag.textContent.trim();
        if (hashtag && !data.hashtags.includes(hashtag)) {
          data.hashtags.push(hashtag);
        }
      });

      // Only add post if it has meaningful content
      if (data.author || data.postText) {
        console.log(`Post ${index + 1} extracted:`, {
          author: data.author,
          textPreview: data.postText.substring(0, 50) + '...',
          url: data.postUrl
        });
        posts.push(data);
      }
    } catch (error) {
      console.error(`Error extracting post ${index + 1}:`, error);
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
    
    console.log(`Scroll iteration ${i + 1}: Found ${allPosts.length} unique posts so far`);
    
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise(resolve => setTimeout(resolve, 2000));
    
    const currentHeight = document.body.scrollHeight;
    if (currentHeight === lastHeight) {
      noChangeCount++;
      if (noChangeCount >= 3) {
        console.log('No more content to load, stopping scroll');
        break;
      }
    } else {
      noChangeCount = 0;
    }
    lastHeight = currentHeight;
  }
  
  console.log(`Auto-scroll complete. Total unique posts: ${allPosts.length}`);
  return allPosts;
}

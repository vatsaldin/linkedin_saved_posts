<<<<<<< HEAD
# LinkedIn Saved Posts Exporter - v2.3.0

## What's New in v2.3.0

**IndexedDB Caching** - Posts are now stored in a local IndexedDB database for persistent caching across sessions.
=======
# LinkedIn Saved Posts Exporter - v2.2.0

## What's New in v2.2.0

Updated the extraction logic to use the `entity-result__content-actor` class for better author extraction from LinkedIn's saved posts page.
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308

### New Features
- **Persistent Storage**: Previously extracted posts load instantly from IndexedDB cache
- **Automatic Deduplication**: Duplicate posts are detected and skipped automatically
- **Larger Capacity**: IndexedDB can handle thousands of posts (vs localStorage limits)
- **Backward Compatibility**: Automatically migrates existing data from chrome.storage
- **Duplicate Reporting**: Status messages now show "X new posts (Y duplicates skipped)"

### Key Selectors Used (from v2.2.0)

Based on LinkedIn's DOM structure:

- **Author Info**: `div.entity-result__content-actor` - Contains the original post author details
  - Full class: `entity-result__content-actor pt0 t-12 t-black--light`
  - Typically contains "Author Name • Title/Description" format
- **Container**: `div.linked-area.flex-1` - Contains all post content
- **Post Text**: `p.entity-result__content-summary` - The actual text paragraph
- **Parent context**: Each post is wrapped in a `<li>` element within `ul[role="list"]`

<<<<<<< HEAD
=======
### JavaScript Extraction Pattern

```javascript
// Get author from content-actor element
const contentActorElement = postElement.querySelector('.entity-result__content-actor');
if (contentActorElement) {
  const actorText = contentActorElement.textContent.trim();
  // Parse "Author Name • Title" format
  const parts = actorText.split(/[•·|]/);
  const authorName = parts[0]?.trim();
  const authorTitle = parts.slice(1).join(' ').trim();
}

// Get all post content elements
const postElements = document.querySelectorAll('ul[role="list"] > li');

// Extract text from each post
const postTexts = Array.from(postElements).map(element => {
  const paragraph = element.querySelector('p.entity-result__content-summary');
  return paragraph ? paragraph.innerText : element.innerText;
});
```

>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
## Installation

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the folder containing these files
5. Navigate to LinkedIn saved posts page: https://www.linkedin.com/my-items/saved-posts/
6. Click the extension icon in your browser toolbar

## Usage

1. Go to your LinkedIn saved posts page
2. Click the extension icon
3. Click "Extract Visible Posts" to get posts currently visible
4. Or click "Auto-Scroll & Extract All" to automatically scroll and get all posts
5. Export in your preferred format (JSON, CSV, or Markdown)

**Note:** All extracted posts are automatically cached in IndexedDB. When you reopen the extension, your previously extracted posts will be loaded from cache.

## Files Included

- `manifest.json` - Extension configuration (v2.3.0)
- `popup.html` - Extension popup UI with IndexedDB badge
- `popup.js` - Main extraction logic with IndexedDB integration
- `db.js` - **NEW** IndexedDB database utility for caching
- `content.js` - Content script with floating button (alternative interface)
- `README.md` - This file

## Database API

The `db.js` module provides these methods:

```javascript
// Initialize database
await postsDB.init();

// Add posts with automatic deduplication
const result = await postsDB.addPosts(posts);
// Returns: { addedCount: 5, duplicateCount: 2, total: 25 }

// Get all cached posts
const posts = await postsDB.getAllPosts();

// Search posts by text
const results = await postsDB.searchPosts('machine learning');

// Get posts by author
const authorPosts = await postsDB.getPostsByAuthor('John Doe');

// Get statistics
const stats = await postsDB.getStats();
// Returns: { totalPosts, uniqueAuthors, lastExtraction, ... }

// Export all data (for backup)
const backup = await postsDB.exportAll();

// Import data (restore from backup)
await postsDB.importData(backup, clearExisting: false);

// Clear all cached data
await postsDB.clearAllPosts();
```

## Troubleshooting

<<<<<<< HEAD
### If posts aren't being cached:

1. **Check DevTools Console** (F12) for IndexedDB errors
2. **Verify database exists**: In DevTools → Application → IndexedDB → `LinkedInPostsDB`
3. **Check storage quota**: IndexedDB has generous limits but ensure you haven't exceeded them

### If you're getting 0 posts or empty author fields:
=======
If you're getting 0 posts or empty author fields:
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308

1. **Open DevTools Console** (F12) while on LinkedIn saved posts page
2. Click the extension and try extracting
3. Look for console messages that show:
   - "Found content actor text: ..."
   - "Found X posts using selector: ..."
   - "Total posts extracted: X"
   
If you see "Total posts extracted: 0":
- LinkedIn may have changed their HTML structure again
- Try scrolling down manually first, then extract
- Check that you're on the correct page (/my-items/saved-posts/)

## Manual Testing

Test selectors in browser console:

```javascript
<<<<<<< HEAD
// Test content-actor elements (for author info)
=======
// Test if content-actor elements are found (for author info)
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
document.querySelectorAll('.entity-result__content-actor').length

// Get first author info
document.querySelector('.entity-result__content-actor')?.textContent.trim()

// Test if posts are found
document.querySelectorAll('ul[role="list"] > li').length

// Get first post text
document.querySelector('p.entity-result__content-summary')?.innerText
```

## Testing IndexedDB

```javascript
// In extension popup console:

// Check database exists
indexedDB.databases().then(dbs => console.log(dbs));

// Get all posts from cache
postsDB.getAllPosts().then(posts => console.log('Cached posts:', posts.length));

// Get statistics
postsDB.getStats().then(stats => console.log('Stats:', stats));
```

## Version History

<<<<<<< HEAD
- **v2.3.0** - Added IndexedDB caching for persistent storage and deduplication
- **v2.2.0** - Added extraction from `entity-result__content-actor` class for better author details
- **v2.1.0** - Updated to use recommended LinkedIn selectors
=======
- **v2.2.0** - Added extraction from `entity-result__content-actor` class for better author details
- **v2.1.0** - Updated to use recommended LinkedIn selectors (div.linked-area.flex-1, p.entity-result__content-summary)
>>>>>>> b495f6d8c312066ad3376243905e68dc624ed308
- **v2.0.0** - Added async/await, better error handling, multiple extraction strategies
- **v1.0.0** - Initial release

## Privacy

All data is stored locally in your browser's IndexedDB. No data is sent to any external servers.

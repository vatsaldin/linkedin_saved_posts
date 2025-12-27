# LinkedIn Saved Posts Exporter - Fixed Version

## What Was Fixed

The main issue was that the `extractPostsFromPage()` function wasn't properly returning data to the popup. The fixes include:

1. **Changed from callback to async/await**: The old code used callbacks which didn't work properly with `chrome.scripting.executeScript`. Now uses modern async/await.

2. **Added better error handling**: Wrapped extraction in try-catch blocks to show meaningful error messages.

3. **Fixed for Saved Posts page**: Added specific selector `.entity-result__content-container` which is the actual container used on LinkedIn's saved posts page (`/my-items/saved-posts/`).

4. **Multiple extraction strategies**: Now handles three different LinkedIn structures:
   - Saved posts page (`.entity-result__content-container`)
   - Posts with `data-update-id` attribute
   - List items (`ul[role="list"] > li`)
   - Regular feed posts

5. **Auto-expand "See more" buttons**: Automatically clicks "See more" buttons to get full post text before extraction.

6. **Enhanced text extraction**: Uses `[class*="update-components-text"]` selector for posts with `data-update-id`.

7. **Added console logging**: More detailed logging to help debug if posts aren't being found.

8. **Better content extraction**: More robust selectors for extracting post text, author info, and engagement metrics.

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

## Troubleshooting

If still getting 0 posts:

1. **Open DevTools Console** (F12) while on LinkedIn saved posts page
2. Click the extension and try extracting
3. Look for console messages that show:
   - "Found X posts using selector: ..."
   - "Total posts extracted: X"
   
If you see "Total posts extracted: 0":
- LinkedIn may have changed their HTML structure
- Try scrolling down manually first, then extract
- Check that you're on the correct page (/my-items/saved-posts/)

## Files Included

- `manifest.json` - Extension configuration
- `popup.html` - Extension popup UI
- `popup.js` - Fixed extraction logic with async/await
- `README.md` - This file

Note: You'll need to create placeholder icon files (icon16.png, icon48.png, icon128.png) or remove the icon references from manifest.json.

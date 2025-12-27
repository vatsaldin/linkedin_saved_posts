# LinkedIn Saved Posts Exporter - v2.1.0

## What's New in v2.1.0

Updated the extraction logic to use LinkedIn's recommended selectors for better reliability:

### Key Selectors Used

Based on LinkedIn's DOM structure:

- **Container**: `div.linked-area.flex-1` - Contains all post content
- **Direct text**: Use `.innerText` on the container to get full post text  
- **Paragraph**: `p.entity-result__content-summary` - The actual text paragraph (if you need a more specific element)
- **Parent context**: Each post is wrapped in a `<li>` element within `ul[role="list"]`

### JavaScript Extraction Pattern

```javascript
// Get all post content elements
const postElements = document.querySelectorAll('ul[role="list"] > li div.linked-area.flex-1');

// Extract text from each post
const postTexts = Array.from(postElements).map(element => element.innerText);

// Or for more specific text:
const postTexts = Array.from(postElements).map(element => {
  const paragraph = element.querySelector('p.entity-result__content-summary');
  return paragraph ? paragraph.innerText : element.innerText;
});
```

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

## Files Included

- `manifest.json` - Extension configuration
- `popup.html` - Extension popup UI
- `popup.js` - Main extraction logic with updated selectors
- `content.js` - Content script with floating button (alternative interface)
- `README.md` - This file

## Troubleshooting

If you're getting 0 posts:

1. **Open DevTools Console** (F12) while on LinkedIn saved posts page
2. Click the extension and try extracting
3. Look for console messages that show:
   - "Found X posts using selector: ..."
   - "Total posts extracted: X"
   
If you see "Total posts extracted: 0":
- LinkedIn may have changed their HTML structure again
- Try scrolling down manually first, then extract
- Check that you're on the correct page (/my-items/saved-posts/)

## Manual Testing

You can test the selectors in your browser console:

```javascript
// Test if posts are found
document.querySelectorAll('ul[role="list"] > li div.linked-area.flex-1').length

// Get first post text
document.querySelector('ul[role="list"] > li div.linked-area.flex-1')?.innerText

// Get specific paragraph
document.querySelector('p.entity-result__content-summary')?.innerText
```

## Version History

- **v2.1.0** - Updated to use recommended LinkedIn selectors (div.linked-area.flex-1, p.entity-result__content-summary)
- **v2.0.0** - Added async/await, better error handling, multiple extraction strategies
- **v1.0.0** - Initial release

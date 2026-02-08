// Shared utility functions

/**
 * Cleans text by removing invisible unicode characters and normalizing whitespace.
 * @param {string} text - The text to clean.
 * @returns {string} - The cleaned text.
 */
function cleanText(text) {
    if (!text) return '';
    return text
        // Remove invisible unicode characters
        .replace(/[\u200B-\u200D\uFEFF]/g, '')
        // Remove Line Separator (LS) and Paragraph Separator (PS)
        .replace(/[\u2028\u2029]/g, '\n')
        // Remove control characters (except newlines and tabs)
        .replace(/[\x00-\x09\x0B-\x1F\x7F]/g, '')
        // Collapse multiple newlines/spaces into single spaces for CSV friendliness, 
        // or keep newlines but limit them? 
        // User said "unnecessary space". Usually for CSV/Exports we want single line or controlled newlines.
        // Let's normalize whitespace: replace sequence of whitespace (incl newlines) with a single space 
        // IF it's for CSV. But this function is used for everything.
        // Let's try to preserve meaningful newlines but remove excessive ones.

        // 1. Trimble multiple spaces/tabs to single space
        .replace(/[ \t]+/g, ' ')
        // 2. Normalize newlines
        .replace(/[\r\n]+/g, '\n')
        // 3. Remove spaces around newlines (this fixes the \n \n issue)
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        // 4. Collapse multiple newlines to max 2 (for paragraph separation)
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/**
 * Cleans text and forces it to a single line (good for numbers, titles, authors)
 * @param {string} text 
 * @returns {string}
 */
function cleanOneLine(text) {
    if (!text) return '';
    return cleanText(text).replace(/\n+/g, ' ').trim();
}

// Make it available globally
window.cleanText = cleanText;
window.cleanOneLine = cleanOneLine;

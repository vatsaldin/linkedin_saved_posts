const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const app = express();
const PORT = 3000;

// Enable CORS so your extension can talk to localhost
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Initialize SQLite Database
const dbPath = path.resolve(__dirname, 'linkedin_posts.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Could not connect to database', err);
    } else {
        console.log('Connected to SQLite database');
    }
});

// Create tables if they don't exist
db.serialize(() => {
    // 1. Authors Table
    db.run(`CREATE TABLE IF NOT EXISTS authors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        profile_url TEXT UNIQUE,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);

    // 2. Posts Table (Main) with JSON fields
    db.run(`CREATE TABLE IF NOT EXISTS posts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        urn TEXT UNIQUE NOT NULL,
        url TEXT,
        author_id INTEGER,
        raw_text TEXT,
        publish_date TEXT,
        saved_at TEXT DEFAULT CURRENT_TIMESTAMP,
        urls_json TEXT,
        hashtags_json TEXT,
        json_data TEXT,
        FOREIGN KEY(author_id) REFERENCES authors(id)
    )`);

    // 3. Post Links Table (Optional/Normalized)
    db.run(`CREATE TABLE IF NOT EXISTS post_links (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        post_id INTEGER NOT NULL,
        original_url TEXT NOT NULL,
        domain TEXT,
        FOREIGN KEY(post_id) REFERENCES posts(id) ON DELETE CASCADE
    )`);

    // 4. Logs Table (Existing)
    db.run(`CREATE TABLE IF NOT EXISTS logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        type TEXT NOT NULL,
        message TEXT,
        data TEXT,
        timestamp TEXT NOT NULL,
        sessionId TEXT,
        url TEXT,
        userAgent TEXT
    )`);

    // 5. Raw HTML Table (Existing)
    db.run(`CREATE TABLE IF NOT EXISTS raw_html_posts (
        urn TEXT PRIMARY KEY,
        htmlContent TEXT,
        innerHTML TEXT,
        textContent TEXT,
        timestamp TEXT,
        savedAt INTEGER
    )`);

    // 6. Full Text Search (FTS5)
    db.run(`CREATE VIRTUAL TABLE IF NOT EXISTS posts_fts USING fts5(
        text_content,
        author_name,
        hashtags,
        content='posts',
        content_rowid='id'
    )`);

    // Triggers for FTS Sync
    db.run(`CREATE TRIGGER IF NOT EXISTS posts_ai AFTER INSERT ON posts BEGIN
      INSERT INTO posts_fts(rowid, text_content, author_name, hashtags) 
      SELECT new.id, new.raw_text, (SELECT name FROM authors WHERE id = new.author_id), new.hashtags_json;
    END;`);

    db.run(`CREATE TRIGGER IF NOT EXISTS posts_ad AFTER DELETE ON posts BEGIN
      INSERT INTO posts_fts(posts_fts, rowid, text_content, author_name, hashtags) 
      VALUES('delete', old.id, old.raw_text, (SELECT name FROM authors WHERE id = old.author_id), old.hashtags_json);
    END;`);

    db.run(`CREATE TRIGGER IF NOT EXISTS posts_au AFTER UPDATE ON posts BEGIN
      INSERT INTO posts_fts(posts_fts, rowid, text_content, author_name, hashtags) 
      VALUES('delete', old.id, old.raw_text, (SELECT name FROM authors WHERE id = old.author_id), old.hashtags_json);
      INSERT INTO posts_fts(rowid, text_content, author_name, hashtags) 
      SELECT new.id, new.raw_text, (SELECT name FROM authors WHERE id = new.author_id), new.hashtags_json;
    END;`);

    // MIGRATION CHECK: Add ANY missing columns to 'posts' table
    const requiredColumns = [
        { name: 'urn', def: 'TEXT' },
        { name: 'url', def: 'TEXT' },
        { name: 'author_id', def: 'INTEGER' },
        { name: 'raw_text', def: 'TEXT' },
        { name: 'publish_date', def: 'TEXT' },
        { name: 'saved_at', def: 'TEXT' },
        { name: 'urls_json', def: 'TEXT' },
        { name: 'hashtags_json', def: 'TEXT' },
        { name: 'json_data', def: 'TEXT' }
    ];

    db.all("PRAGMA table_info(posts)", (err, rows) => {
        if (err) return console.error("[MIGRATION] Check failed:", err);

        const existingColumns = new Set(rows.map(col => col.name));

        requiredColumns.forEach(col => {
            if (!existingColumns.has(col.name)) {
                console.log(`[MIGRATION] Adding missing '${col.name}' column to 'posts' table...`);
                db.run(`ALTER TABLE posts ADD COLUMN ${col.name} ${col.def}`, (err) => {
                    if (err) console.error(`[MIGRATION] Failed to add ${col.name}:`, err);
                    else console.log(`[MIGRATION] Success: '${col.name}' column added.`);
                });
            }
        });
    });
});

let postCounter = 0;

// Helper to check if URL exists
const checkUrlExists = (url) => {
    return new Promise((resolve, reject) => {
        db.get("SELECT url FROM posts WHERE url = ?", [url], (err, row) => {
            if (err) reject(err);
            else resolve(!!row);
        });
    });
};

app.post('/posts', (req, res) => {
    const post = req.body;
    postCounter++;

    // Fields from extractor
    const urn = post.urn;
    const postUrl = post.postUrl;
    const authorName = post.author || 'Unknown';
    const authorProfileUrl = post.profileUrl || '';
    const text = post.text || '';
    const urls = post.urls || [];
    const hashtags = post.hashtags || [];

    // DEBUG LOG — full request details
    console.log(`\n[POST /posts] ─── Request #${postCounter} ───`);
    console.log(`  URN:        ${urn || 'MISSING'}`);
    console.log(`  Author:     ${authorName}`);
    console.log(`  ProfileURL: ${authorProfileUrl || '(empty)'}`);
    console.log(`  PostURL:    ${postUrl || '(empty)'}`);
    console.log(`  Text:       ${text || '(empty)'}`);
    console.log(`  URLs:       [${urls.length}] ${urls.slice(0, 3).join(', ')}${urls.length > 3 ? '...' : ''}`);
    console.log(`  Hashtags:   [${hashtags.length}] ${hashtags.join(', ')}`);
    console.log(`  Keys:       [${Object.keys(post).join(', ')}]`);

    // Validations
    if (!urn) {
        return res.status(400).json({ status: 'error', message: 'Missing URN' });
    }

    // 1. Handle Author (Find or Create)
    // We use a Promise wrapper for clean sequential execution
    const handleAuthor = () => new Promise((resolve, reject) => {
        if (authorProfileUrl) {
            // Lookup by profile URL (unique)
            db.get("SELECT id FROM authors WHERE profile_url = ?", [authorProfileUrl], (err, row) => {
                if (err) return reject(err);
                if (row) return resolve(row.id);

                // Insert new author with profile URL
                db.run("INSERT INTO authors (name, profile_url) VALUES (?, ?)", [authorName, authorProfileUrl], function (err) {
                    if (err) return reject(err);
                    resolve(this.lastID);
                });
            });
        } else {
            // No profile URL (e.g. company pages) — lookup by name, or create with null profile_url
            db.get("SELECT id FROM authors WHERE name = ? AND profile_url IS NULL", [authorName], (err, row) => {
                if (err) return reject(err);
                if (row) return resolve(row.id);

                // Insert author without profile URL
                db.run("INSERT INTO authors (name, profile_url) VALUES (?, NULL)", [authorName], function (err) {
                    if (err) return reject(err);
                    resolve(this.lastID);
                });
            });
        }
    });

    handleAuthor().then(authorId => {
        // 2. Insert Post
        const timestamp = new Date().toISOString();
        const jsonStr = JSON.stringify(post);
        const urlsJson = JSON.stringify(urls);
        const hashtagsJson = JSON.stringify(hashtags);

        const stmt = db.prepare(`
            INSERT OR IGNORE INTO posts 
            (urn, url, author_id, raw_text, saved_at, urls_json, hashtags_json, json_data) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);

        stmt.run(urn, postUrl, authorId, text, timestamp, urlsJson, hashtagsJson, jsonStr, function (err) {
            if (err) {
                console.error("Error inserting post:", err);
                return res.status(500).json({ status: 'error', message: 'Database error' });
            }

            const status = this.changes > 0 ? 'saved' : 'ignored_duplicate';
            console.log(`[SERVER] Post ${urn}: ${status} (${authorName})`);

            // 3. Insert Post Links (Optional but good for normalized queries)
            // Only if it was a new post (status === 'saved') to avoid dupe work (though schema handles cascade delete, insertions are additive)
            // But 'INSERT OR IGNORE' on posts means ID won't change. 
            // If we want to sync links, we'd need 'INSERT OR REPLACE' or similar logic. 
            // For now, let's only insert links if the post was new.
            if (status === 'saved' && urls.length > 0) {
                const linkStmt = db.prepare("INSERT INTO post_links (post_id, original_url, domain) VALUES (?, ?, ?)");
                const postId = this.lastID;
                urls.forEach(u => {
                    let domain = '';
                    try { domain = new URL(u).hostname; } catch (e) { }
                    linkStmt.run(postId, u, domain);
                });
                linkStmt.finalize();
            }

            res.status(200).json({ status: 'success', action: status, urn: urn });
        });
        stmt.finalize();

    }).catch(err => {
        console.error("transaction error:", err);
        res.status(500).json({ status: 'error', message: err.message });
    });
});

app.get('/posts/urls', (req, res) => {
    db.all("SELECT url FROM posts", [], (err, rows) => {
        if (err) {
            console.error("Error fetching URLs:", err);
            res.status(500).json({ error: 'Database error' });
            return;
        }
        const urls = rows.map(row => row.url);
        console.log(`[SERVER] Sending ${urls.length} known URLs to client`);
        res.status(200).json(urls);
    });
});

// GET all posts (for the viewer page)
app.get('/posts', (req, res) => {
    // Join with authors to get the name
    const sql = `
        SELECT 
            p.id, 
            p.url as postUrl, 
            a.name as author, 
            p.raw_text as text, 
            p.saved_at as timestamp,
            p.urls_json,
            p.hashtags_json
        FROM posts p
        LEFT JOIN authors a ON p.author_id = a.id
        ORDER BY p.saved_at DESC
    `;

    db.all(sql, [], (err, rows) => {
        if (err) {
            console.error("Error fetching posts:", err);
            return res.status(500).json({ error: 'Database error' });
        }
        res.status(200).json(rows);
    });
});

// Serve the viewer page
app.get('/viewer', (req, res) => {
    res.sendFile(path.join(__dirname, 'viewer.html'));
});

// Redirect root to viewer
app.get('/', (req, res) => {
    res.redirect('/viewer');
});

// =====================================================
// RAW HTML POSTS API
// =====================================================

app.post('/raw-html-posts', (req, res) => {
    const { urn, htmlContent, innerHTML, textContent, timestamp, savedAt } = req.body;

    if (!urn) {
        return res.status(400).json({ status: 'error', message: 'Missing URN' });
    }

    const stmt = db.prepare(
        "INSERT OR REPLACE INTO raw_html_posts (urn, htmlContent, innerHTML, textContent, timestamp, savedAt) VALUES (?, ?, ?, ?, ?, ?)"
    );
    stmt.run(urn, htmlContent || '', innerHTML || '', textContent || '', timestamp || new Date().toISOString(), savedAt || Date.now(), function (err) {
        if (err) {
            console.error("[SERVER] Error inserting raw HTML post:", err);
            return res.status(500).json({ status: 'error', message: 'Database error' });
        }
        res.status(200).json({ status: 'ok', urn: urn });
    });
    stmt.finalize();
});

app.get('/raw-html-posts/count', (req, res) => {
    db.get("SELECT COUNT(*) as count FROM raw_html_posts", [], (err, row) => {
        if (err) {
            return res.status(500).json({ error: 'Database error' });
        }
        res.status(200).json({ count: row.count });
    });
});

// =====================================================
// LOGS API
// =====================================================

// POST /logs — add a log entry
app.post('/logs', (req, res) => {
    const { type, message, data, sessionId, url, userAgent } = req.body;
    const timestamp = req.body.timestamp || new Date().toISOString();
    const dataStr = typeof data === 'object' ? JSON.stringify(data) : (data || '');

    const stmt = db.prepare(
        "INSERT INTO logs (type, message, data, timestamp, sessionId, url, userAgent) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    stmt.run(type || 'info', message || '', dataStr, timestamp, sessionId || '', url || '', userAgent || '', function (err) {
        if (err) {
            console.error("[SERVER] Error inserting log:", err);
            return res.status(500).json({ status: 'error', message: 'Database error' });
        }
        res.status(200).json({ status: 'ok', id: this.lastID });
    });
    stmt.finalize();
});

// GET /logs — retrieve logs with optional filters
app.get('/logs', (req, res) => {
    const { type, limit, since } = req.query;
    let sql = "SELECT * FROM logs";
    const params = [];
    const conditions = [];

    if (type) {
        conditions.push("type = ?");
        params.push(type);
    }
    if (since) {
        conditions.push("timestamp >= ?");
        params.push(since);
    }

    if (conditions.length > 0) {
        sql += " WHERE " + conditions.join(" AND ");
    }

    sql += " ORDER BY timestamp DESC";

    if (limit) {
        sql += " LIMIT ?";
        params.push(parseInt(limit, 10));
    }

    db.all(sql, params, (err, rows) => {
        if (err) {
            console.error("[SERVER] Error fetching logs:", err);
            return res.status(500).json({ error: 'Database error' });
        }
        // Parse data field back to object
        const logs = rows.map(row => ({
            ...row,
            data: row.data ? (() => { try { return JSON.parse(row.data); } catch { return row.data; } })() : {}
        }));
        res.status(200).json(logs);
    });
});

// GET /logs/stats — return counts for last N hours
app.get('/logs/stats', (req, res) => {
    const hoursBack = parseInt(req.query.hours || '24', 10);
    const cutoff = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString();

    db.all(
        "SELECT type, COUNT(*) as count FROM logs WHERE timestamp >= ? GROUP BY type",
        [cutoff],
        (err, rows) => {
            if (err) {
                console.error("[SERVER] Error fetching log stats:", err);
                return res.status(500).json({ error: 'Database error' });
            }
            const stats = { total: 0, errors: 0, crashes: 0, warnings: 0, reloads: 0 };
            rows.forEach(row => {
                stats.total += row.count;
                if (row.type === 'error') stats.errors = row.count;
                if (row.type === 'crash') stats.crashes = row.count;
                if (row.type === 'warning') stats.warnings = row.count;
                if (row.type === 'reload') stats.reloads = row.count;
            });
            res.status(200).json(stats);
        }
    );
});

// DELETE /logs — clear all logs
app.delete('/logs', (req, res) => {
    db.run("DELETE FROM logs", [], function (err) {
        if (err) {
            console.error("[SERVER] Error clearing logs:", err);
            return res.status(500).json({ error: 'Database error' });
        }
        console.log(`[SERVER] Cleared ${this.changes} logs`);
        res.status(200).json({ status: 'ok', deleted: this.changes });
    });
});

app.listen(PORT, () => {
    console.log(`🚀 Storage Backend running at http://localhost:${PORT}`);
    console.log(`Using Database: ${dbPath}`);
});
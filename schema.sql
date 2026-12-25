-- Contact Sheet D1 schema (SQLite / Cloudflare D1)
-- Apply with: wrangler d1 execute <DB_NAME> --file=schema.sql

CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  visual_description TEXT NOT NULL,
  topic_tags TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  post_text TEXT NOT NULL,
  post_url TEXT NOT NULL,
  image_url TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  width INTEGER,
  height INTEGER,
  post_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  liked INTEGER NOT NULL DEFAULT 0,
  liked_at TEXT,
  UNIQUE (post_url, image_url)
);

CREATE INDEX IF NOT EXISTS idx_images_author_handle ON images (author_handle);
CREATE INDEX IF NOT EXISTS idx_images_created_at ON images (created_at);
CREATE INDEX IF NOT EXISTS idx_images_post_date ON images (post_date);
CREATE INDEX IF NOT EXISTS idx_images_post_url_image_url ON images (post_url, image_url);

CREATE VIRTUAL TABLE IF NOT EXISTS images_fts USING fts5 (
  title,
  visual_description,
  topic_tags,
  author_handle,
  post_text,
  content = 'images',
  content_rowid = 'rowid'
);

CREATE TRIGGER IF NOT EXISTS images_ai AFTER INSERT ON images BEGIN
  INSERT INTO images_fts (rowid, title, visual_description, topic_tags, author_handle, post_text)
  VALUES (new.rowid, new.title, new.visual_description, new.topic_tags, new.author_handle, new.post_text);
END;

CREATE TRIGGER IF NOT EXISTS images_ad AFTER DELETE ON images BEGIN
  INSERT INTO images_fts (images_fts, rowid, title, visual_description, topic_tags, author_handle, post_text)
  VALUES ('delete', old.rowid, old.title, old.visual_description, old.topic_tags, old.author_handle, old.post_text);
END;

CREATE TRIGGER IF NOT EXISTS images_au AFTER UPDATE ON images BEGIN
  INSERT INTO images_fts (images_fts, rowid, title, visual_description, topic_tags, author_handle, post_text)
  VALUES ('delete', old.rowid, old.title, old.visual_description, old.topic_tags, old.author_handle, old.post_text);
  INSERT INTO images_fts (rowid, title, visual_description, topic_tags, author_handle, post_text)
  VALUES (new.rowid, new.title, new.visual_description, new.topic_tags, new.author_handle, new.post_text);
END;

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_collections_name_nocase ON collections (name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL,
  image_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (collection_id, image_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_items_image ON collection_items (image_id);

-- Inspiration archive. Keep these additive migrations in sync with lib/references.js.
CREATE TABLE IF NOT EXISTS image_references (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('atlas','upload','post')),
    atlas_id TEXT UNIQUE,
    source TEXT NOT NULL DEFAULT '',
    source_collection TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT '',
    image_count INTEGER NOT NULL DEFAULT 1,
    sref TEXT NOT NULL DEFAULT '',
    profile TEXT NOT NULL DEFAULT '',
    prompt TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT ''
  );

CREATE TABLE IF NOT EXISTS saved_prompts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    draft TEXT NOT NULL CHECK(json_valid(draft)),
    updated_at TEXT NOT NULL
  );

CREATE INDEX IF NOT EXISTS idx_catalogue_order ON images(post_date DESC, created_at DESC, id DESC);

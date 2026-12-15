# Database Migrations

Run each block in the Supabase SQL Editor, in order. Blocks already applied are marked.

## 1. Per-user ownership on the original tables — APPLIED 2026-09-15

```sql
DELETE FROM posts;
DELETE FROM blog_posts;

ALTER TABLE posts ADD COLUMN user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE blog_posts ADD COLUMN user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE;

DROP POLICY IF EXISTS "Allow all access to posts" ON posts;
DROP POLICY IF EXISTS "Allow all access to blog_posts" ON blog_posts;

CREATE POLICY "own posts" ON posts FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own blog_posts" ON blog_posts FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```

## 2. Unified `items` table (drafts → scheduled) + media storage bucket

Posts and blogs now live in one table with a `status` that moves from `draft` to `scheduled`. Autosave writes drafts; the Schedule action sets the date and moves the item onto the calendar. Images are cropped in the browser and uploaded to the `media` bucket.

```sql
CREATE TABLE items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'post',
  title TEXT,
  content TEXT NOT NULL DEFAULT '',
  tone TEXT,
  platforms JSONB NOT NULL DEFAULT '{"threads": true, "twitter": false, "bluesky": false}',
  hashtags TEXT[],
  image_urls TEXT[],
  analysis JSONB,
  status TEXT NOT NULL DEFAULT 'draft',
  schedule_date DATE,
  schedule_time TIME,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX items_user_status_idx ON items (user_id, status, schedule_date);

ALTER TABLE items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own items" ON items FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

INSERT INTO storage.buckets (id, name, public) VALUES ('media', 'media', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "users upload own media" ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'media' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "users manage own media" ON storage.objects FOR ALL
  USING (bucket_id = 'media' AND auth.uid()::text = (storage.foldername(name))[1]);
CREATE POLICY "media is publicly readable" ON storage.objects FOR SELECT
  USING (bucket_id = 'media');
```

## Auth setup — APPLIED

- Supabase → Authentication → Providers → Google: enabled with a Google Cloud OAuth client (redirect URI `https://fbkroevujomkefgnprym.supabase.co/auth/v1/callback`). Consent screen is in *testing* mode — only listed test users can sign in.
- Supabase → Authentication → URL Configuration: Site URL `https://socialqueue-kappa.vercel.app`, redirect `https://socialqueue-kappa.vercel.app/**`
- Vercel env: `ANTHROPIC_API_KEY` set. `OPENAI_API_KEY` (image generation + AI edits), `BLUESKY_*`, `EVERNOTE_*` optional — routes return sample data without them.

## 3. Connected accounts + auto-publish scheduler

Stores per-user platform credentials (RLS-scoped) and adds publish tracking to `items`. The `pg_cron` job pings the publish endpoint every minute; it needs `CRON_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` set on Vercel.

```sql
CREATE TABLE connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  handle TEXT NOT NULL,
  account_id TEXT,
  credentials JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, platform)
);
ALTER TABLE connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own connections" ON connections FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE items ADD COLUMN published_at TIMESTAMPTZ, ADD COLUMN publish_log JSONB;

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
SELECT cron.schedule('socialqueue-publish', '* * * * *', $$
  SELECT net.http_get(
    url := 'https://socialqueue-kappa.vercel.app/api/cron/publish',
    headers := '{"Authorization": "Bearer <CRON_SECRET from .env.local>"}'::jsonb
  );
$$);
```

## 4. Per-platform text overrides

```sql
ALTER TABLE items ADD COLUMN overrides JSONB NOT NULL DEFAULT '{}';
```

## 5. Multiple accounts per platform

Lets one platform hold several connected accounts, and lets each post choose which account it publishes from.

```sql
ALTER TABLE connections DROP CONSTRAINT IF EXISTS connections_user_id_platform_key;
ALTER TABLE connections ADD CONSTRAINT connections_user_platform_account_key UNIQUE (user_id, platform, account_id);
ALTER TABLE items ADD COLUMN IF NOT EXISTS accounts JSONB NOT NULL DEFAULT '{}';
```

## 6. Substack content structure (publication → series → buckets → posts)

Adds the structure tables and links `items` to them. Run once.

```sql
CREATE TABLE publications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'substack',
  year_theme TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  publication_id UUID NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (publication_id, key)
);
CREATE TABLE buckets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  publication_id UUID NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INT NOT NULL DEFAULT 0,
  UNIQUE (publication_id, key)
);
ALTER TABLE publications ENABLE ROW LEVEL SECURITY;
ALTER TABLE series ENABLE ROW LEVEL SECURITY;
ALTER TABLE buckets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own publications" ON publications FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own series" ON series FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own buckets" ON buckets FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE items
  ADD COLUMN IF NOT EXISTS publication_id UUID REFERENCES publications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES series(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bucket_id UUID REFERENCES buckets(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS format TEXT,
  ADD COLUMN IF NOT EXISTS hook TEXT,
  ADD COLUMN IF NOT EXISTS stage TEXT,
  ADD COLUMN IF NOT EXISTS planned_for DATE,
  ADD COLUMN IF NOT EXISTS source_item_id UUID REFERENCES items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}';
```

## 7. Logos for the publication and series

```sql
ALTER TABLE publications ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE series ADD COLUMN IF NOT EXISTS logo_url TEXT;
```

## 8. Emojis for series and tag-buckets

```sql
ALTER TABLE series ADD COLUMN IF NOT EXISTS emoji TEXT;
ALTER TABLE buckets ADD COLUMN IF NOT EXISTS emoji TEXT;
```

## 9. Time of day on planned posts

```sql
ALTER TABLE items ADD COLUMN IF NOT EXISTS planned_time TEXT;
```

## 10. Weekly goals (posts/notes and longform per week)

```sql
ALTER TABLE publications ADD COLUMN IF NOT EXISTS notes_per_week INT, ADD COLUMN IF NOT EXISTS longform_per_week INT;
```

## 11. Notes library (Evernote, Apple Notes, pasted text)

```sql
CREATE TABLE IF NOT EXISTS notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'paste',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own notes" ON notes FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
```

## 12. Blog destination for longform (the public Media Mike blog)

Longform can be published or scheduled to the blog. The blog is a separate static site; when it rebuilds it reads this view with the public (anon) key. The view is the only thing the public can see: live blog articles, and only these columns. Drafts, scheduled items, short posts, notes and connected accounts stay behind the existing row-level security.

An article is in the view only after **Publish to blog** (or its scheduled time) has run, which records `publish_log.blog.ok`. Marking a longform piece as published elsewhere in the app does not put it on the blog.

```sql
ALTER TABLE items ADD COLUMN IF NOT EXISTS blog_slug TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS items_blog_address_unique ON items (blog_slug) WHERE blog_slug IS NOT NULL;

CREATE OR REPLACE VIEW public_blog_posts AS
  SELECT i.blog_slug AS slug, i.title, i.hook, i.content, i.image_urls, i.tags,
         s.key AS series_key, s.name AS series_name, i.published_at
  FROM items i
  LEFT JOIN series s ON s.id = i.series_id
  WHERE i.kind = 'blog'
    AND i.status = 'published'
    AND i.blog_slug IS NOT NULL
    AND i.published_at IS NOT NULL
    AND (i.publish_log -> 'blog' ->> 'ok') = 'true';

REVOKE ALL ON public_blog_posts FROM anon, authenticated;
GRANT SELECT ON public_blog_posts TO anon, authenticated;
```

The view runs with its owner's rights on purpose (that is how it shows published articles past row-level security), so Supabase's advisor will flag it as a "security definer view". That is expected here. It shows every user's live blog articles, which is right while this app has one writer.

Environment variables:

- Social Queue (Vercel): `BLOG_DEPLOY_HOOK_URL` = the deploy hook from the blog's Vercel project (Settings → Git → Deploy Hooks, branch `main`). Optional `NEXT_PUBLIC_BLOG_URL` when the blog moves to its own domain (default `https://media-mike.vercel.app`).
- Blog (Vercel): `SOCIALQUEUE_SUPABASE_URL` and `SOCIALQUEUE_SUPABASE_ANON_KEY` = the same values as this app's `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## 13. Collections (grouping articles inside Drafts)

A collection is a named, ordered group of longform articles — a series of parts, a book draft. An article belongs to at most one collection; `collection_pos` orders the parts inside it. Deleting a collection unfiles its articles rather than deleting them.

```sql
CREATE TABLE IF NOT EXISTS collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  emoji TEXT,
  color INT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE collections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own collections" ON collections;
CREATE POLICY "own collections" ON collections FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE items ADD COLUMN IF NOT EXISTS collection_id UUID REFERENCES collections(id) ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN IF NOT EXISTS collection_pos INT;
CREATE INDEX IF NOT EXISTS items_collection_idx ON items (collection_id, collection_pos);
```

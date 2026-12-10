-- Friend Grove Zero-Knowledge E2EE Production Schema (PostgreSQL 15+)
-- Server stores ONLY encrypted ciphertext snapshots, hashed invite/rejoin tokens,
-- encrypted media keys, and real-time delivery/read timestamps. Plaintext photos,
-- videos, voice notes, and private messages never leave user devices unencrypted.

CREATE TABLE IF NOT EXISTS members (
  member_id              TEXT PRIMARY KEY,
  display_name           TEXT NOT NULL,
  date_of_birth          TEXT,
  avatar_url             TEXT,
  public_key_jwk         JSONB NOT NULL,
  passkey_credential_id  TEXT,
  mutual_visibility      TEXT NOT NULL DEFAULT 'hidden' CHECK (mutual_visibility IN ('hidden', 'mutuals_only')),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_members_passkey_cred ON members(passkey_credential_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash   TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_member ON sessions(member_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS circle_snapshots (
  member_id          TEXT PRIMARY KEY REFERENCES members(member_id) ON DELETE CASCADE,
  encrypted_payload  TEXT NOT NULL,
  iv_base64          TEXT NOT NULL,
  version            INTEGER NOT NULL DEFAULT 1,
  etag               TEXT NOT NULL,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invites (
  code_hash      TEXT PRIMARY KEY,
  creator_id     TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  slot_index     INTEGER,
  cluster_id     TEXT,
  cluster_name   TEXT,
  friend_hint    TEXT,
  expires_at     TIMESTAMPTZ NOT NULL,
  redeemed_by    TEXT REFERENCES members(member_id) ON DELETE SET NULL,
  redeemed_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_invites_creator ON invites(creator_id);

-- Mutual accepted circle connections (drives automatic two-way circle additions & live profile picture sync)
CREATE TABLE IF NOT EXISTS connections (
  member_id    TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  peer_id      TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  slot_index   INTEGER,
  cluster_id   TEXT,
  cluster_name TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (member_id, peer_id)
);
CREATE INDEX IF NOT EXISTS idx_connections_member ON connections(member_id);

-- Single-use self-custody device transfer codes (RJN-XXXXXX, 15 min TTL, stored hashed only)
CREATE TABLE IF NOT EXISTS rejoin_codes (
  code_hash    TEXT PRIMARY KEY,
  member_id    TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rejoin_member ON rejoin_codes(member_id);

-- Real-time private encrypted messages & WhatsApp-style delivery/seen receipt state
CREATE TABLE IF NOT EXISTS messages (
  id                TEXT PRIMARY KEY,
  sender_id         TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  recipient_id      TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  ciphertext        TEXT,
  iv_base64         TEXT,
  media_type        TEXT CHECK (media_type IN ('image', 'video', 'audio')),
  media_object_key  TEXT,
  media_mime_type   TEXT,
  duration_sec      INTEGER,
  is_whisper        BOOLEAN NOT NULL DEFAULT FALSE,
  whisper_revealed  BOOLEAN NOT NULL DEFAULT FALSE,
  reaction          TEXT,
  delivery_status   TEXT NOT NULL DEFAULT 'sent' CHECK (delivery_status IN ('sent', 'delivered', 'read')),
  delivered_at      TIMESTAMPTZ,
  read_at           TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_messages_pair ON messages(sender_id, recipient_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_recipient_status ON messages(recipient_id, delivery_status);

-- Server-clock enforced Time Capsules (encrypted payload withheld until unlock_date <= NOW())
CREATE TABLE IF NOT EXISTS time_capsules (
  id                 TEXT PRIMARY KEY,
  creator_id         TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  recipient_id       TEXT NOT NULL,
  title              TEXT NOT NULL,
  unlock_date        TIMESTAMPTZ NOT NULL,
  encrypted_payload  TEXT NOT NULL,
  iv_base64          TEXT NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_capsules_creator ON time_capsules(creator_id, unlock_date);

-- Encrypted media blob index (ciphertext bytes stored in AWS S3 / GCP Cloud Storage / R2 / local disk / optional PG BYTEA)
CREATE TABLE IF NOT EXISTS media_objects (
  object_key      TEXT PRIMARY KEY,
  owner_id        TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  content_type    TEXT NOT NULL DEFAULT 'application/octet-stream',
  byte_length     INTEGER NOT NULL DEFAULT 0,
  encrypted_bytes BYTEA,
  uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3D Wish Tree birthday & friendversary wishes (audio, video <=200MB, photo, optional scheduled delivery)
CREATE TABLE IF NOT EXISTS wishes (
  id                TEXT PRIMARY KEY,
  sender_id         TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  sender_name       TEXT NOT NULL,
  sender_photo      TEXT,
  recipient_id      TEXT NOT NULL,
  recipient_name    TEXT NOT NULL,
  prompt            TEXT NOT NULL DEFAULT '',
  transcript        TEXT,
  media_type        TEXT CHECK (media_type IN ('audio', 'video', 'image')),
  media_object_key  TEXT,
  encrypted_iv      TEXT,
  media_mime_type   TEXT,
  media_size_bytes  INTEGER,
  duration_sec      INTEGER NOT NULL DEFAULT 0,
  has_video_reel    BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled_for     TIMESTAMPTZ,
  slot_index        INTEGER NOT NULL DEFAULT 0,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wishes_member ON wishes(recipient_id, sender_id, created_at);

-- All-India curated preset gift bookings & delivery partner coordination
CREATE TABLE IF NOT EXISTS gift_orders (
  id                   TEXT PRIMARY KEY,
  sender_id            TEXT NOT NULL REFERENCES members(member_id) ON DELETE CASCADE,
  sender_name          TEXT NOT NULL,
  recipient_friend_id  TEXT,
  recipient_name       TEXT NOT NULL,
  recipient_phone      TEXT NOT NULL,
  delivery_date        TEXT NOT NULL,
  delivery_slot        TEXT,
  address_mode         TEXT NOT NULL DEFAULT 'partner_call' CHECK (address_mode IN ('partner_call', 'provided')),
  delivery_address     JSONB,
  gift_note            TEXT,
  preset_id            TEXT NOT NULL,
  preset_sku           TEXT NOT NULL,
  preset_title         TEXT NOT NULL,
  preset_image_url     TEXT NOT NULL,
  amount_inr           INTEGER NOT NULL,
  currency             TEXT NOT NULL DEFAULT 'INR',
  provider             TEXT NOT NULL,
  provider_order_id    TEXT NOT NULL,
  payment_provider     TEXT NOT NULL DEFAULT 'razorpay_demo',
  payment_id           TEXT NOT NULL,
  payment_method       TEXT,
  status               TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'partner_calling', 'confirmed', 'out_for_delivery', 'delivered', 'cancelled')),
  partner_notes        TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gift_orders_sender ON gift_orders(sender_id, created_at DESC);

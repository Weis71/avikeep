-- AVIkeep's database.
--
-- One server belongs to one company. It keeps two kinds of content apart:
--
--   Standard Storage   spaces, items, grants, links: files the company
--                      administers. The server encrypts them at rest and can
--                      read them; administrators can open them, and every
--                      access is written to the audit log.
--   Confidential       vault_*, confidential_*, workspace_* (private
--                      documents), ai_conversations, backup_*: encrypted in
--                      the browser. The server stores what it cannot read, so
--                      columns ending in _enc or _wrap hold ciphertext.
--
-- Rules that must hold whatever the program does are enforced here: names are
-- unique in a folder, a space's usage follows its content, content without a
-- reference is removed, there is always an owner, the audit log only grows.
--
-- Text ids of keys in sealed values ("s1.<key id>.…") name an entry of
-- SERVER_KEYS; see internal/keyring.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------------------
-- The server's keys, and the company
-- ---------------------------------------------------------------------------

-- Every key this server has ever used, recognizable but not usable: a server
-- started with other keys than before refuses to run instead of writing what
-- nobody can read later. The public audit key stays after a key is retired,
-- vouched for by the key that replaced it.
CREATE TABLE server_keys (
    key_id        text PRIMARY KEY,
    check_value   text NOT NULL,
    audit_key     bytea NOT NULL CHECK (octet_length(audit_key) = 32),
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    retired_at    timestamptz,
    endorsement   text NOT NULL DEFAULT ''
);

-- Exactly one row: the company's name and the rules for everybody.
CREATE TABLE company (
    id                        boolean PRIMARY KEY DEFAULT true CHECK (id),
    name                      text NOT NULL DEFAULT 'AVIkeep' CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    require_2fa               boolean NOT NULL DEFAULT false,
    session_idle_minutes      integer CHECK (session_idle_minutes BETWEEN 5 AND 1440),
    ip_allowlist              cidr[] NOT NULL DEFAULT '{}' CHECK (cardinality(ip_allowlist) <= 50),
    public_links              text NOT NULL DEFAULT 'allowed' CHECK (public_links IN ('allowed', 'approval', 'disabled')),
    link_max_days             integer CHECK (link_max_days BETWEEN 1 AND 3650),
    link_password_required    boolean NOT NULL DEFAULT false,
    third_party_ai            boolean NOT NULL DEFAULT false,
    -- Whether administrators may open the files in personal spaces (always
    -- with a reason, a time limit and a notice to the person).
    admins_open_personal      boolean NOT NULL DEFAULT true,
    default_quota_bytes       bigint DEFAULT 10737418240 CHECK (default_quota_bytes >= 0),
    confidential_quota_bytes  bigint DEFAULT 10737418240 CHECK (confidential_quota_bytes >= 0),
    confidential_creators     text NOT NULL DEFAULT 'everyone' CHECK (confidential_creators IN ('everyone', 'administrators')),
    trash_days                integer NOT NULL DEFAULT 30 CHECK (trash_days BETWEEN 1 AND 3650),
    versions_kept             integer NOT NULL DEFAULT 10 CHECK (versions_kept BETWEEN 0 AND 100),
    audit_keep_days           integer CHECK (audit_keep_days BETWEEN 90 AND 36500),
    -- Closed for work on the server: only elevated roles get in.
    maintenance               boolean NOT NULL DEFAULT false,
    maintenance_note          text NOT NULL DEFAULT '' CHECK (char_length(maintenance_note) <= 500),
    updated_at                timestamptz NOT NULL DEFAULT now()
);
INSERT INTO company DEFAULT VALUES;

-- How owners run the server: backup times and the like. Each key and its value
-- are defined and checked in internal/db/settings.go.
CREATE TABLE settings (
    key        text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{0,63}$'),
    value      text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid
);
-- Two that are no settings: 244 random bits from which the server computes the
-- made-up salts it answers with for addresses without an account, and which
-- server this is, for the place where its backups are.
INSERT INTO settings (key, value) VALUES
    ('prelogin_secret', gen_random_uuid()::text || gen_random_uuid()::text),
    ('server_id', gen_random_uuid()::text);

-- ---------------------------------------------------------------------------
-- Stored content
-- ---------------------------------------------------------------------------

-- One immutable piece of stored content (internal/blob). Its key is sealed
-- under the server's key; deleting the row makes the content unreadable.
CREATE TABLE blobs (
    id         uuid PRIMARY KEY,
    key_sealed text NOT NULL CHECK (key_sealed LIKE 's1.%'),
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    chunks     integer NOT NULL CHECK (chunks > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Objects of deleted blobs that still have to be removed from the store.
CREATE TABLE blob_deletions (
    blob_id    uuid PRIMARY KEY,
    chunks     integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    attempts   integer NOT NULL DEFAULT 0,
    -- Downloads that are running when a file is deleted get time to finish.
    not_before timestamptz NOT NULL DEFAULT now() + interval '10 minutes',
    last_error text NOT NULL DEFAULT ''
);
CREATE INDEX blob_deletions_due ON blob_deletions (not_before);

CREATE FUNCTION queue_blob_deletion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO blob_deletions (blob_id, chunks) SELECT id, chunks FROM gone
    ON CONFLICT (blob_id) DO NOTHING;
    RETURN NULL;
END $$;
CREATE TRIGGER blobs_deleted AFTER DELETE ON blobs
    REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION queue_blob_deletion();

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------

CREATE TABLE users (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email             text NOT NULL UNIQUE CHECK (email = lower(email) AND char_length(email) BETWEEN 3 AND 254),
    full_name         text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120),
    role              text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'auditor', 'member')),
    status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    status_reason     text,
    status_changed_at timestamptz,
    download_limit    bigint CHECK (download_limit > 0), -- bytes per second
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),

    -- Signing in. The password never reaches the server: the browser derives
    -- a sign-in key from it, and password_hash is argon2id of that key.
    password_hash        text NOT NULL,
    password_salt        text NOT NULL CHECK (password_salt ~ '^[0-9a-f]{64}$'),
    password_iterations  integer NOT NULL CHECK (password_iterations >= 600000),
    -- A first password, made by an administrator or a reset: it opens nothing
    -- encrypted, expires, and must be replaced at the next sign-in.
    must_change_password boolean NOT NULL DEFAULT false,
    password_expires_at  timestamptz,

    -- The account key, sealed in the browser under the password and under the
    -- recovery key. master_key_check recognizes the key without revealing it.
    password_wrapped_master_key text,
    recovery_wrapped_master_key text,
    recovery_verifier           text,
    recovery_key_set_at         timestamptz,
    master_key_check            text,
    password_set_by_recovery    boolean NOT NULL DEFAULT false,
    -- After an administrator gave the person a new first password: the account
    -- key as the old password sealed it. The old password or the recovery key
    -- brings it back; nobody else can. It is handed out only to somebody who
    -- proves to know the old password (locked_password_hash), so whoever made
    -- the first password cannot take it away and guess in peace.
    locked_master_key    text,
    locked_password_hash text,
    locked_salt          text,
    locked_iterations    integer,

    -- Two-factor sign-in. The secrets are sealed under the server's key.
    totp_enabled      boolean NOT NULL DEFAULT false,
    totp_secret       text CHECK (totp_secret LIKE 's1.%'),
    totp_pending      text CHECK (totp_pending LIKE 's1.%'),
    totp_pending_at   timestamptz,
    totp_last_step    bigint NOT NULL DEFAULT 0,

    CHECK (NOT totp_enabled OR totp_secret IS NOT NULL),
    -- Somebody who chose a password has an account key; a first password has
    -- none. The key's check value exists from the first key on.
    CHECK (must_change_password = (password_wrapped_master_key IS NULL)),
    CHECK (must_change_password OR master_key_check IS NOT NULL),
    CHECK (locked_master_key IS NULL OR must_change_password),
    CHECK (password_expires_at IS NULL OR must_change_password),
    CHECK (recovery_verifier IS NULL OR password_wrapped_master_key IS NOT NULL OR locked_master_key IS NOT NULL),
    CHECK ((recovery_verifier IS NULL) = (recovery_wrapped_master_key IS NULL)),
    CHECK (num_nonnulls(locked_master_key, locked_password_hash, locked_salt, locked_iterations) IN (0, 4))
);
CREATE INDEX users_elevated ON users (role) WHERE role <> 'member';

-- There is always an active owner. The lock makes two owners who step down at
-- the same moment wait for each other.
CREATE FUNCTION keep_an_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(4711001);
    IF NOT EXISTS (SELECT 1 FROM users WHERE role = 'owner' AND status = 'active') THEN
        RAISE EXCEPTION 'the last active owner has to stay' USING ERRCODE = 'AK001';
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER users_owner_changed AFTER UPDATE OF role, status ON users FOR EACH ROW
    WHEN (OLD.role = 'owner' AND OLD.status = 'active' AND (NEW.role <> 'owner' OR NEW.status <> 'active'))
    EXECUTE FUNCTION keep_an_owner();
CREATE TRIGGER users_owner_deleted AFTER DELETE ON users FOR EACH ROW
    WHEN (OLD.role = 'owner' AND OLD.status = 'active') EXECUTE FUNCTION keep_an_owner();

CREATE TABLE avatars (
    user_id    uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    blob_id    uuid NOT NULL REFERENCES blobs (id),
    mime       text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX avatars_blob ON avatars (blob_id);

CREATE TABLE email_changes (
    user_id         uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    new_email       text NOT NULL CHECK (new_email = lower(new_email)),
    code_hash       text NOT NULL,
    code_expires_at timestamptz NOT NULL,
    attempts        integer NOT NULL DEFAULT 0,
    last_sent_at    timestamptz NOT NULL DEFAULT now(),
    expires_at      timestamptz NOT NULL
);
CREATE INDEX email_changes_expires ON email_changes (expires_at);

CREATE TABLE webauthn_credentials (
    id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id                uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    credential_id          bytea NOT NULL UNIQUE,
    public_key             bytea NOT NULL,
    attestation_type       text NOT NULL DEFAULT 'none',
    aaguid                 bytea,
    transport              text[] NOT NULL DEFAULT '{}',
    sign_count             bigint NOT NULL DEFAULT 0,
    clone_warning          boolean NOT NULL DEFAULT false,
    name                   text,
    prf_supported          boolean NOT NULL DEFAULT false,
    prf_wrapped_master_key bytea,
    backup_eligible        boolean NOT NULL DEFAULT false,
    backup_state           boolean NOT NULL DEFAULT false,
    created_at             timestamptz NOT NULL DEFAULT now(),
    last_used_at           timestamptz
);
CREATE INDEX webauthn_credentials_user ON webauthn_credentials (user_id);

-- A signed-in browser. Only the hash of its token is kept. passkey_id is the
-- passkey it was opened with, if any: a session does not outlive the passkey
-- (db.RemovePasskey, db.LockPasskey).
CREATE TABLE sessions (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash         bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    ip                 inet,
    user_agent         text NOT NULL DEFAULT '',
    location           text NOT NULL DEFAULT '',
    second_factor      boolean NOT NULL DEFAULT false,
    passkey_id         uuid REFERENCES webauthn_credentials (id) ON DELETE SET NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    last_activity_at   timestamptz NOT NULL DEFAULT now(),
    reauthenticated_at timestamptz,
    expires_at         timestamptz NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expires ON sessions (expires_at);
CREATE INDEX sessions_passkey ON sessions (passkey_id) WHERE passkey_id IS NOT NULL;

CREATE TABLE mfa_backup_codes (
    user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash text NOT NULL,
    PRIMARY KEY (user_id, code_hash)
);

-- Checks of a signed-in person's own credentials ("confirm it is you", a
-- forgotten Vault PIN), counted together: two doors to one password with a
-- count each would allow twice the guesses. grant_* is the one-use permission
-- to set a new Vault PIN that such a check gives.
CREATE TABLE account_guard (
    user_id             uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    reauth_failures     integer NOT NULL DEFAULT 0 CHECK (reauth_failures >= 0),
    reauth_locked_until timestamptz,
    grant_hash          bytea,
    grant_login_session uuid,
    grant_expires_at    timestamptz,
    updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Failed sign-ins per address and per account, and every other rate limit.
-- In the database so that several server processes count together.
CREATE TABLE login_failures (
    kind         text NOT NULL CHECK (kind IN ('ip', 'email', 'pair')), -- pair: an account and an address together
    key          text NOT NULL,
    failures     integer NOT NULL CHECK (failures > 0),
    locked_until timestamptz,
    last_seen    timestamptz NOT NULL,
    alerted      boolean NOT NULL DEFAULT false,
    PRIMARY KEY (kind, key)
);
-- Counters of a few seconds: nobody waits for the disk because of them, and
-- after a crash they start anew. Locks after wrong passwords are not here.
CREATE UNLOGGED TABLE rate_limit_buckets (
    namespace text NOT NULL,
    key       text NOT NULL,
    tat       timestamptz NOT NULL, -- when the bucket is full again (internal/ratelimit)
    PRIMARY KEY (namespace, key)
);
CREATE INDEX rate_limit_buckets_tat ON rate_limit_buckets (tat);

CREATE TABLE groups (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
    description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX groups_name ON groups (lower(name));
CREATE TABLE group_members (
    group_id uuid NOT NULL REFERENCES groups (id) ON DELETE CASCADE,
    user_id  uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    added_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user ON group_members (user_id);

CREATE TABLE user_preferences (
    user_id       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    timezone      text NOT NULL DEFAULT 'auto',
    locale_region text NOT NULL DEFAULT 'auto',
    time_format   text NOT NULL DEFAULT 'auto' CHECK (time_format IN ('auto', '12h', '24h')),
    date_format   text NOT NULL DEFAULT 'auto' CHECK (date_format IN ('auto', 'dmy', 'mdy', 'ymd')),
    week_start    text NOT NULL DEFAULT 'auto' CHECK (week_start IN ('auto', 'sat', 'sun', 'mon')),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notification_preferences (
    user_id        uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    login_alerts   boolean NOT NULL DEFAULT true,
    share_alerts   boolean NOT NULL DEFAULT true,
    storage_alerts boolean NOT NULL DEFAULT true,
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE notifications (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       text NOT NULL,
    data       jsonb NOT NULL DEFAULT '{}',
    read_at    timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_unread ON notifications (user_id) WHERE read_at IS NULL;

CREATE TABLE announcements (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title      text NOT NULL,
    body       text NOT NULL,
    created_by uuid REFERENCES users (id) ON DELETE SET NULL,
    active     boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz
);
CREATE INDEX announcements_active ON announcements (active, created_at DESC);

-- ---------------------------------------------------------------------------
-- Standard Storage
-- ---------------------------------------------------------------------------

-- A space is a tree of folders and files with a quota: one personal space per
-- person, and team folders that belong to the company.
CREATE TABLE spaces (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind           text NOT NULL CHECK (kind IN ('personal', 'team')),
    owner_id       uuid REFERENCES users (id) ON DELETE CASCADE,
    name           text CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
    description    text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
    quota_bytes    bigint CHECK (quota_bytes >= 0), -- NULL: no limit
    used_bytes     bigint NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
    reserved_bytes bigint NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'personal') = (owner_id IS NOT NULL)),
    CHECK ((kind = 'team') = (name IS NOT NULL))
);
CREATE UNIQUE INDEX spaces_personal ON spaces (owner_id) WHERE kind = 'personal';
CREATE UNIQUE INDEX spaces_team_name ON spaces (lower(name)) WHERE kind = 'team';

-- Something somebody deleted. The item and everything below it carry the
-- trash_id and stand on their own until they are restored. Deleting the row
-- here deletes them for good.
CREATE TABLE trash (
    id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id           uuid NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    item_id            uuid NOT NULL UNIQUE,
    original_parent_id uuid,
    original_ancestors uuid[] NOT NULL DEFAULT '{}',
    original_path      text NOT NULL DEFAULT '', -- the folder names, for people
    deleted_by         uuid REFERENCES users (id) ON DELETE SET NULL,
    deleted_at         timestamptz NOT NULL DEFAULT now(),
    item_count         integer NOT NULL DEFAULT 1,
    size_bytes         bigint NOT NULL DEFAULT 0
);
CREATE INDEX trash_space ON trash (space_id, deleted_at DESC);
CREATE INDEX trash_age ON trash (deleted_at);

-- Folders and files. ancestors lists the folders above, the topmost first, so
-- one index finds everything below a folder and one check decides access.
CREATE TABLE items (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id    uuid NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    parent_id   uuid REFERENCES items (id) ON DELETE CASCADE,
    ancestors   uuid[] NOT NULL DEFAULT '{}',
    kind        text NOT NULL CHECK (kind IN ('folder', 'file')),
    name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255 AND octet_length(name) <= 1020
                                     AND name !~ '[/\\\x01-\x1f\x7f]' AND name NOT IN ('.', '..')),
    blob_id     uuid REFERENCES blobs (id),
    mime        text NOT NULL DEFAULT '' CHECK (char_length(mime) <= 255),
    size_bytes  bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
    version     integer NOT NULL DEFAULT 1 CHECK (version > 0),
    created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
    updated_by  uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    trash_id    uuid REFERENCES trash (id) ON DELETE CASCADE,
    CHECK ((kind = 'file') = (blob_id IS NOT NULL)),
    CHECK (kind = 'file' OR size_bytes = 0),
    CHECK (cardinality(ancestors) <= 50),
    UNIQUE (id, space_id)
);
CREATE UNIQUE INDEX items_name ON items
    (space_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'), lower(name)) WHERE trash_id IS NULL;
CREATE INDEX items_parent ON items (parent_id);
CREATE INDEX items_ancestors ON items USING gin (ancestors);
CREATE INDEX items_blob ON items (blob_id);
CREATE INDEX items_trash ON items (trash_id) WHERE trash_id IS NOT NULL;
CREATE INDEX items_search ON items USING gin (lower(name) gin_trgm_ops) WHERE trash_id IS NULL;
CREATE INDEX items_changed ON items (space_id, updated_at DESC) WHERE trash_id IS NULL AND kind = 'file';

-- An item's place decides its ancestors; nothing can end up below a file, in
-- another space than its folder, or below itself. Moving a whole tree updates
-- the rows below it separately (internal/db/items.go).
CREATE FUNCTION place_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    p items;
BEGIN
    IF NEW.parent_id IS NULL THEN
        NEW.ancestors := '{}';
        RETURN NEW;
    END IF;
    SELECT * INTO p FROM items WHERE id = NEW.parent_id FOR KEY SHARE;
    IF NOT FOUND OR p.kind <> 'folder' OR p.space_id <> NEW.space_id
       OR p.trash_id IS DISTINCT FROM NEW.trash_id OR p.id = NEW.id OR NEW.id = ANY (p.ancestors) THEN
        RAISE EXCEPTION 'an item cannot be placed there' USING ERRCODE = 'AK002';
    END IF;
    NEW.ancestors := p.ancestors || p.id;
    RETURN NEW;
END $$;
CREATE TRIGGER items_place BEFORE INSERT OR UPDATE OF parent_id ON items
    FOR EACH ROW EXECUTE FUNCTION place_item();

-- Earlier contents of a file.
CREATE TABLE file_versions (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id    uuid NOT NULL,
    space_id   uuid NOT NULL,
    version    integer NOT NULL,
    blob_id    uuid NOT NULL REFERENCES blobs (id),
    mime       text NOT NULL DEFAULT '',
    size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
    created_by uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (item_id, space_id) REFERENCES items (id, space_id) ON DELETE CASCADE ON UPDATE CASCADE,
    UNIQUE (item_id, version)
);
CREATE INDEX file_versions_blob ON file_versions (blob_id);
CREATE INDEX file_versions_space ON file_versions (space_id);

-- Who may use a space, or one item in it and what is below: a person, a group
-- or everybody. Roles: 1 view, 2 edit, 3 manage. Grants only ever add.
CREATE TABLE grants (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    space_id   uuid NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    item_id    uuid REFERENCES items (id) ON DELETE CASCADE, -- NULL: the whole space
    user_id    uuid REFERENCES users (id) ON DELETE CASCADE,
    group_id   uuid REFERENCES groups (id) ON DELETE CASCADE,
    everyone   boolean NOT NULL DEFAULT false,
    role       smallint NOT NULL CHECK (role BETWEEN 1 AND 3),
    created_by uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (num_nonnulls(user_id, group_id) + everyone::int = 1),
    UNIQUE NULLS NOT DISTINCT (space_id, item_id, user_id, group_id)
);
CREATE INDEX grants_item ON grants (item_id) WHERE item_id IS NOT NULL;
CREATE INDEX grants_whole ON grants (space_id) WHERE item_id IS NULL;
CREATE INDEX grants_user ON grants (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX grants_group ON grants (group_id) WHERE group_id IS NOT NULL;

-- An administrator opening a space that is not theirs: with a reason, for a
-- limited time, in one signed-in browser. The person is told.
CREATE TABLE admin_visits (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id   uuid REFERENCES users (id) ON DELETE SET NULL,
    session_id uuid REFERENCES sessions (id) ON DELETE SET NULL,
    space_id   uuid NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    reason     text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    ended_at   timestamptz
);
CREATE INDEX admin_visits_open ON admin_visits (admin_id, space_id) WHERE ended_at IS NULL;
CREATE INDEX admin_visits_space ON admin_visits (space_id, created_at DESC);

-- What somebody may do with an item in their own right: 0 nothing, 1 view,
-- 2 edit, 3 manage. p_path is the item's ancestors and the item itself, or
-- empty for the space as a whole.
CREATE FUNCTION own_role(p_user uuid, p_space uuid, p_path uuid[])
RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT GREATEST(
        (SELECT CASE WHEN EXISTS (SELECT 1 FROM spaces s WHERE s.id = p_space AND s.owner_id = p_user) THEN 3 ELSE 0 END),
        (SELECT COALESCE(max(g.role), 0)::integer FROM grants g
          WHERE g.space_id = p_space
            AND (g.item_id IS NULL OR g.item_id = ANY (p_path))
            AND (g.everyone OR g.user_id = p_user
                 OR g.group_id IN (SELECT m.group_id FROM group_members m WHERE m.user_id = p_user))))
$$;

-- The administrator visit that is open in this session, or NULL. It lets its
-- administrator manage everything in the space.
CREATE FUNCTION open_visit(p_user uuid, p_session uuid, p_space uuid)
RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT v.id FROM admin_visits v JOIN users u ON u.id = v.admin_id
     WHERE v.space_id = p_space AND v.admin_id = p_user AND v.session_id = p_session
       AND v.ended_at IS NULL AND v.expires_at > now()
       AND u.status = 'active' AND u.role IN ('owner', 'admin')
     ORDER BY v.expires_at DESC LIMIT 1
$$;

CREATE TABLE stars (
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id    uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, item_id)
);
CREATE INDEX stars_item ON stars (item_id);
CREATE TABLE recent_items (
    user_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item_id   uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    opened_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, item_id)
);
CREATE INDEX recent_items_user ON recent_items (user_id, opened_at DESC);
CREATE INDEX recent_items_item ON recent_items (item_id);

-- A file on its way in. Its chunks go straight into the blob; the item (or
-- the file's new version) appears when all of them are there.
CREATE TABLE uploads (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    space_id       uuid NOT NULL REFERENCES spaces (id) ON DELETE CASCADE,
    parent_id      uuid REFERENCES items (id) ON DELETE CASCADE,
    name           text NOT NULL,
    mime           text NOT NULL DEFAULT '',
    conflict       text NOT NULL DEFAULT 'ask' CHECK (conflict IN ('ask', 'rename', 'version')),
    blob_id        uuid NOT NULL REFERENCES blobs (id),
    reserved_bytes bigint NOT NULL CHECK (reserved_bytes >= 0),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX uploads_user ON uploads (user_id);
CREATE INDEX uploads_blob ON uploads (blob_id);
CREATE INDEX uploads_idle ON uploads (updated_at);
CREATE TABLE upload_chunks (
    upload_id uuid NOT NULL REFERENCES uploads (id) ON DELETE CASCADE,
    n         integer NOT NULL CHECK (n >= 0),
    PRIMARY KEY (upload_id, n)
);

-- A public link to a file or a folder. Whoever has the address can open it,
-- so the token is kept as a hash to find the link, and sealed under the
-- server's key so its maker can copy the address again.
CREATE TABLE links (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id        uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
    created_by     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash     bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    token_sealed   text NOT NULL CHECK (token_sealed LIKE 's1.%'),
    label          text NOT NULL DEFAULT '' CHECK (char_length(label) <= 120),
    may_download   boolean NOT NULL DEFAULT true,
    password_hash  text,
    expires_at     timestamptz,
    max_downloads  integer CHECK (max_downloads > 0),
    downloads      integer NOT NULL DEFAULT 0,
    state          text NOT NULL DEFAULT 'active' CHECK (state IN ('pending', 'active', 'rejected')),
    decision_note  text NOT NULL DEFAULT '',
    decided_by     uuid REFERENCES users (id) ON DELETE SET NULL,
    decided_at     timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    last_used_at   timestamptz
);
CREATE INDEX links_item ON links (item_id);
CREATE INDEX links_maker ON links (created_by, created_at DESC);
CREATE INDEX links_pending ON links (created_at) WHERE state = 'pending';
CREATE TABLE link_events (
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    link_id    uuid NOT NULL REFERENCES links (id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('open', 'view', 'download', 'wrong_password')),
    item_id    uuid,
    ip         inet,
    user_agent text NOT NULL DEFAULT '',
    location   text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX link_events_link ON link_events (link_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Records of what happened
-- ---------------------------------------------------------------------------

-- The audit log. Every entry names the hash of the one before it and is
-- signed with the server's audit key, so nobody can change, remove or insert
-- an entry in the database unnoticed (internal/audit).
CREATE TABLE audit_log (
    seq          bigint PRIMARY KEY,
    at           timestamptz NOT NULL,
    actor_id     uuid,
    actor_email  text NOT NULL,
    actor_role   text NOT NULL,
    action       text NOT NULL,
    result       text NOT NULL CHECK (result IN ('success', 'failure', 'denied')),
    target_type  text NOT NULL,
    target_id    text NOT NULL,
    target_label text NOT NULL,
    space_id     uuid,
    visit_id     uuid,
    ip           text NOT NULL,
    location     text NOT NULL,
    user_agent   text NOT NULL,
    details      text NOT NULL,
    prev_hash    text NOT NULL,
    hash         text NOT NULL,
    key_id       text NOT NULL REFERENCES server_keys (key_id),
    signature    bytea NOT NULL
);
CREATE INDEX audit_log_at ON audit_log (at DESC);
CREATE INDEX audit_log_actor ON audit_log (actor_id, seq DESC);
CREATE INDEX audit_log_action ON audit_log (action, seq DESC);
CREATE INDEX audit_log_target ON audit_log (target_id, seq DESC) WHERE target_id <> '';
CREATE INDEX audit_log_space ON audit_log (space_id, seq DESC) WHERE space_id IS NOT NULL;

-- Where the log starts and ends. The signature covers both, so entries that
-- are missing at either end are noticed as well.
CREATE TABLE audit_head (
    id         boolean PRIMARY KEY DEFAULT true CHECK (id),
    first_seq  bigint NOT NULL DEFAULT 1,
    first_prev text NOT NULL DEFAULT '',
    last_seq   bigint NOT NULL DEFAULT 0,
    last_hash  text NOT NULL DEFAULT '',
    key_id     text NOT NULL DEFAULT '',
    signature  bytea NOT NULL DEFAULT ''
);
INSERT INTO audit_head DEFAULT VALUES;

CREATE FUNCTION audit_only_grows() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' AND current_setting('avikeep.audit_retention', true) = 'on' THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'the audit log cannot be changed' USING ERRCODE = 'AK003';
END $$;
CREATE TRIGGER audit_log_only_grows BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_only_grows();

-- What the server noticed by itself and administrators should look at. The
-- browser writes the text from category and metadata.
CREATE TABLE security_alerts (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    severity         text NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    category         text NOT NULL,
    ip               inet,
    related_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
    occurrence_count integer NOT NULL DEFAULT 1,
    metadata         jsonb NOT NULL DEFAULT '{}',
    first_seen       timestamptz NOT NULL DEFAULT now(),
    last_seen        timestamptz NOT NULL DEFAULT now(),
    resolved_at      timestamptz,
    resolved_by      uuid REFERENCES users (id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX security_alerts_open ON security_alerts (category, ip) NULLS NOT DISTINCT WHERE resolved_at IS NULL;
CREATE INDEX security_alerts_severity ON security_alerts (severity, last_seen DESC) WHERE resolved_at IS NULL;
CREATE INDEX security_alerts_user ON security_alerts (related_user_id);

CREATE TABLE service_health_samples (
    component  text NOT NULL CHECK (component ~ '^[a-z][a-z0-9_]{0,31}$'),
    status     text NOT NULL CHECK (status IN ('operational', 'degraded', 'outage')),
    latency_ms integer NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
    checked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_health_samples_time ON service_health_samples (checked_at DESC, component);

-- Backups of the whole server (internal/backup), one row per run.
CREATE TABLE server_backups (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    snapshot       text NOT NULL,
    started_by     text NOT NULL CHECK (started_by IN ('schedule', 'administrator', 'command')),
    state          text NOT NULL CHECK (state IN ('running', 'done', 'failed')),
    started_at     timestamptz NOT NULL DEFAULT now(),
    finished_at    timestamptz,
    database_bytes bigint NOT NULL DEFAULT 0,
    blobs          bigint NOT NULL DEFAULT 0, -- pieces of content in it
    blob_bytes     bigint NOT NULL DEFAULT 0,
    new_blobs      bigint NOT NULL DEFAULT 0, -- of them, copied by this run
    new_bytes      bigint NOT NULL DEFAULT 0,
    damaged        bigint NOT NULL DEFAULT 0, -- could not be read from the storage
    reason         text NOT NULL DEFAULT '',  -- why it failed, one word for the browser
    error          text NOT NULL DEFAULT '',
    removed_at     timestamptz                -- its time was over, or it is not there any more
);
CREATE INDEX server_backups_started ON server_backups (started_at DESC);

-- The keys backups are encrypted with. Sealed under the server's key, because
-- a backup together with its key is everything in Standard Storage. Earlier
-- ones stay: the backups made with them have to be tidied up some day.
CREATE TABLE backup_keys (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    mark       text NOT NULL UNIQUE, -- says which key it is, and nothing about it
    key_sealed text NOT NULL CHECK (key_sealed LIKE 's1.%'),
    made_at    timestamptz NOT NULL DEFAULT now(),
    retired_at timestamptz,
    saved_at   timestamptz,          -- an owner said that they keep it somewhere else
    saved_by   uuid REFERENCES users (id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX backup_keys_in_use ON backup_keys ((true)) WHERE retired_at IS NULL;

-- ---------------------------------------------------------------------------
-- The personal Vault
-- ---------------------------------------------------------------------------

-- One row per Vault: the PIN's check and the two sealed copies of the Vault
-- key. pin_verifier and pin_share are sealed under the server's key, so a
-- copy of the database alone cannot test guesses of a PIN.
CREATE TABLE vault_keyrings (
    user_id            uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    pin_salt           bytea NOT NULL,
    pin_iterations     integer NOT NULL CHECK (pin_iterations >= 600000),
    pin_verifier       text NOT NULL CHECK (pin_verifier LIKE 's1.%'),
    pin_share          text NOT NULL CHECK (pin_share LIKE 's1.%'),
    key_pin_wrap       text NOT NULL,
    key_account_wrap   text NOT NULL,
    pin_failures       integer NOT NULL DEFAULT 0 CHECK (pin_failures >= 0),
    pin_locked_until   timestamptz,
    pin_disabled       boolean NOT NULL DEFAULT false,
    autolock_minutes   smallint NOT NULL DEFAULT 5 CHECK (autolock_minutes IN (1, 5, 15, 30)),
    lock_on_hide       boolean NOT NULL DEFAULT false,
    require_totp       boolean NOT NULL DEFAULT false,
    pin_changed_at     timestamptz NOT NULL DEFAULT now(),
    created_at         timestamptz NOT NULL DEFAULT now(),
    updated_at         timestamptz NOT NULL DEFAULT now(),
    -- The signed list of everything in the Vault, checked by the browser.
    manifest_seq       bigint NOT NULL DEFAULT 0,
    manifest_body      text,
    manifest_sig       text,
    manifest_at        timestamptz,
    integrity_alert_at timestamptz
);
CREATE TABLE vault_sessions (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    login_session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
    token_hash       bytea NOT NULL UNIQUE,
    fresh_until      timestamptz NOT NULL,
    last_used_at     timestamptz NOT NULL DEFAULT now(),
    expires_at       timestamptz NOT NULL,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vault_sessions_user ON vault_sessions (user_id);
CREATE INDEX vault_sessions_login ON vault_sessions (login_session_id);
CREATE INDEX vault_sessions_expires ON vault_sessions (expires_at);
CREATE TABLE vault_folders (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name_enc   text NOT NULL,
    rev        integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vault_folders_user ON vault_folders (user_id);
CREATE TABLE vault_items (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- 'trust' holds the public keys of other people that this person compared.
    item_type  text NOT NULL CHECK (item_type IN ('login', 'note', 'apikey', 'totp', 'file', 'recovery', 'trust')),
    folder_id  uuid REFERENCES vault_folders (id) ON DELETE SET NULL,
    favorite   boolean NOT NULL DEFAULT false,
    data       text NOT NULL,
    rev        integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vault_items_user ON vault_items (user_id, updated_at DESC);
CREATE INDEX vault_items_folder ON vault_items (folder_id);

-- ---------------------------------------------------------------------------
-- Confidential spaces
-- ---------------------------------------------------------------------------

-- Shared areas inside the Vault, encrypted in browsers from the names to the
-- last byte. What the server sees is here: who is a member, how many items there
-- are, when they change, and how large the padded contents are. No role, no
-- administrator's visit and no recovery leads in: only a member's browser
-- can open a space (internal/confidential).

-- The keys somebody takes part with. Whoever makes a new Vault gets new ones,
-- and is in no space any more.
CREATE TABLE vault_identities (
    user_id     uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    public_kem  text NOT NULL,
    public_sig  text NOT NULL,
    proof       text NOT NULL,
    private_enc text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE vault_spaces (
    id                 uuid PRIMARY KEY,
    name_enc           text NOT NULL,
    epoch              integer NOT NULL CHECK (epoch BETWEEN 1 AND 32767),
    log_seq            integer NOT NULL CHECK (log_seq > 0),
    log_head           text NOT NULL,
    -- What an editor signed last. The signer's account may be gone by now.
    state_seq          bigint NOT NULL CHECK (state_seq > 0),
    state_by           uuid NOT NULL,
    state_signature    text NOT NULL,
    state_at           timestamptz NOT NULL DEFAULT now(),
    used_bytes         bigint NOT NULL DEFAULT 0 CHECK (used_bytes >= 0),
    reserved_bytes     bigint NOT NULL DEFAULT 0 CHECK (reserved_bytes >= 0),
    -- Since when somebody is gone who still knows the key, until a manager's
    -- browser makes a new one.
    renew_since        timestamptz,
    renew_told         boolean NOT NULL DEFAULT false,
    integrity_alert_at timestamptz,
    created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vault_spaces_renew ON vault_spaces (renew_since) WHERE renew_since IS NOT NULL;
CREATE TABLE vault_space_log (
    space_id   uuid NOT NULL REFERENCES vault_spaces (id) ON DELETE CASCADE,
    seq        integer NOT NULL,
    body       text NOT NULL,
    signature  text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (space_id, seq)
);
-- Each key sealed under the one after it, so that the newest opens everything.
CREATE TABLE vault_space_epochs (
    space_id     uuid NOT NULL REFERENCES vault_spaces (id) ON DELETE CASCADE,
    epoch        integer NOT NULL CHECK (epoch > 1),
    previous_enc text NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (space_id, epoch)
);
CREATE TABLE vault_space_members (
    space_id  uuid NOT NULL REFERENCES vault_spaces (id) ON DELETE CASCADE,
    user_id   uuid NOT NULL REFERENCES vault_identities (user_id) ON DELETE CASCADE,
    role      smallint NOT NULL CHECK (role BETWEEN 1 AND 3),
    key_enc   text NOT NULL, -- the space's newest key, sealed for this person
    added_by  uuid REFERENCES users (id) ON DELETE SET NULL,
    added_at  timestamptz NOT NULL DEFAULT now(),
    opened_at timestamptz,
    PRIMARY KEY (space_id, user_id)
);
CREATE INDEX vault_space_members_user ON vault_space_members (user_id);
-- A folder or a file. Which of them, its name, its place, its dates and the keys
-- of its contents are inside meta_enc.
CREATE TABLE vault_space_items (
    space_id   uuid NOT NULL REFERENCES vault_spaces (id) ON DELETE CASCADE,
    id         uuid NOT NULL,
    rev        integer NOT NULL DEFAULT 1,
    meta_enc   text NOT NULL,
    meta_hash  text NOT NULL, -- hex SHA-256 of meta_enc
    changed_in bigint NOT NULL, -- the state that changed it last
    created_by uuid REFERENCES users (id) ON DELETE SET NULL,
    updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (space_id, id)
);
CREATE INDEX vault_space_items_changed ON vault_space_items (space_id, changed_in);
-- Deleted items, for browsers that ask what happened since the state they have.
CREATE TABLE vault_space_gone (
    space_id uuid NOT NULL REFERENCES vault_spaces (id) ON DELETE CASCADE,
    id       uuid NOT NULL,
    seq      bigint NOT NULL,
    PRIMARY KEY (space_id, id)
);
-- What a file holds, now and in earlier versions.
CREATE TABLE vault_space_contents (
    space_id   uuid NOT NULL,
    id         uuid NOT NULL,
    item_id    uuid NOT NULL,
    blob_id    uuid NOT NULL REFERENCES blobs (id),
    size_bytes bigint NOT NULL,
    created_by uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (space_id, id),
    FOREIGN KEY (space_id, item_id) REFERENCES vault_space_items (space_id, id) ON DELETE CASCADE
);
CREATE INDEX vault_space_contents_item ON vault_space_contents (space_id, item_id);
CREATE INDEX vault_space_contents_blob ON vault_space_contents (blob_id);
-- Contents on their way in. They end with their sender's membership.
CREATE TABLE vault_space_uploads (
    space_id   uuid NOT NULL,
    id         uuid NOT NULL,
    user_id    uuid NOT NULL,
    blob_id    uuid NOT NULL REFERENCES blobs (id),
    size_bytes bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (space_id, id),
    FOREIGN KEY (space_id, user_id) REFERENCES vault_space_members (space_id, user_id) ON DELETE CASCADE
);
CREATE INDEX vault_space_uploads_user ON vault_space_uploads (space_id, user_id);
CREATE INDEX vault_space_uploads_idle ON vault_space_uploads (updated_at);
CREATE INDEX vault_space_uploads_blob ON vault_space_uploads (blob_id);
CREATE TABLE vault_space_upload_chunks (
    space_id  uuid NOT NULL,
    upload_id uuid NOT NULL,
    n         integer NOT NULL,
    PRIMARY KEY (space_id, upload_id, n),
    FOREIGN KEY (space_id, upload_id) REFERENCES vault_space_uploads (space_id, id) ON DELETE CASCADE
);
-- What happened in a space, for its managers. Names of people are kept as they
-- were; names of files are in note_enc, which the browser of the person who did
-- it sealed.
CREATE TABLE vault_space_events (
    id         bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    space_id   uuid NOT NULL REFERENCES vault_spaces (id) ON DELETE CASCADE,
    at         timestamptz NOT NULL DEFAULT now(),
    kind       text NOT NULL CHECK (kind IN ('created', 'renamed', 'changed', 'accepted', 'opened', 'read', 'differs',
                                             'member_added', 'member_role', 'member_removed', 'member_left', 'member_gone', 'key_renewed')),
    actor_id   uuid,
    actor      text NOT NULL DEFAULT '',
    person_id  uuid,
    person     text NOT NULL DEFAULT '',
    content_id uuid,
    details    jsonb,
    note_enc   text
);
CREATE INDEX vault_space_events_space ON vault_space_events (space_id, id DESC);
CREATE INDEX vault_space_events_reads ON vault_space_events (space_id, content_id, actor_id, id DESC) WHERE kind = 'read';

-- Whoever is gone still knows the key: a manager has to make a new one. A space
-- without members can never be opened again, by nobody: it goes.
CREATE FUNCTION vault_space_members_gone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM vault_spaces s USING (SELECT DISTINCT space_id FROM gone) g
     WHERE s.id = g.space_id AND NOT EXISTS (SELECT 1 FROM vault_space_members m WHERE m.space_id = s.id);
    UPDATE vault_spaces s SET renew_since = now() FROM (SELECT DISTINCT space_id FROM gone) g
     WHERE s.id = g.space_id AND s.renew_since IS NULL;
    RETURN NULL;
END $$;
CREATE TRIGGER vault_space_members_gone AFTER DELETE ON vault_space_members
    REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION vault_space_members_gone();

-- ---------------------------------------------------------------------------
-- Workspace documents
-- ---------------------------------------------------------------------------

-- A person's public keys for documents shared with them, and the keys they
-- have already seen of other people (encrypted, so the server cannot swap
-- one unnoticed).
CREATE TABLE user_identity_keys (
    user_id         uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    alg             smallint NOT NULL DEFAULT 1,
    public_kem      text NOT NULL,
    public_sig      text NOT NULL,
    wrapped_private text NOT NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_key_pins (
    owner_id   uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    subject_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    pinned_enc text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, subject_id)
);
CREATE INDEX user_key_pins_subject ON user_key_pins (subject_id);

CREATE TABLE workspace_folders (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name_enc   text NOT NULL,
    color      text NOT NULL DEFAULT 'slate',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_folders_user ON workspace_folders (user_id, created_at);
-- edit_mode 'e2ee': the server holds ciphertext only. 'collaborative': the
-- person chose the Office editor, so the content is an ordinary stored file
-- the server can read (workspace_collab_content).
CREATE TABLE workspace_documents (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind           text NOT NULL CHECK (kind IN ('document', 'spreadsheet', 'presentation')),
    title_enc      text NOT NULL,
    starred        boolean NOT NULL DEFAULT false,
    size_bytes     bigint NOT NULL DEFAULT 0,
    folder_id      uuid REFERENCES workspace_folders (id) ON DELETE SET NULL,
    status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'final', 'archived')),
    tags_enc       text,
    edit_mode      text NOT NULL DEFAULT 'e2ee' CHECK (edit_mode IN ('e2ee', 'collaborative')),
    converted_at   timestamptz,
    converted_by   uuid REFERENCES users (id) ON DELETE SET NULL,
    key_rotated_at timestamptz,
    opened_at      timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, user_id)
);
CREATE INDEX workspace_documents_user ON workspace_documents (user_id, updated_at DESC);
CREATE INDEX workspace_documents_recent ON workspace_documents (user_id, opened_at DESC NULLS LAST);
CREATE INDEX workspace_documents_folder ON workspace_documents (folder_id);
-- user_id is the document's owner in the three tables that hold its content:
-- that is whose storage it takes (count_personal).
CREATE TABLE workspace_document_content (
    document_id uuid PRIMARY KEY,
    user_id     uuid NOT NULL,
    content     text NOT NULL,
    size_bytes  bigint NOT NULL GENERATED ALWAYS AS (octet_length(content)) STORED,
    revision    bigint NOT NULL DEFAULT 1,
    updated_at  timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (document_id, user_id) REFERENCES workspace_documents (id, user_id) ON DELETE CASCADE
);
CREATE TABLE workspace_document_versions (
    id          bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    document_id uuid NOT NULL,
    user_id     uuid NOT NULL,
    revision    bigint NOT NULL,
    content     text NOT NULL,
    size_bytes  bigint NOT NULL GENERATED ALWAYS AS (octet_length(content)) STORED,
    created_at  timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (document_id, user_id) REFERENCES workspace_documents (id, user_id) ON DELETE CASCADE
);
CREATE INDEX workspace_document_versions_doc ON workspace_document_versions (document_id, created_at DESC);
CREATE TABLE workspace_document_keys (
    document_id uuid NOT NULL REFERENCES workspace_documents (id) ON DELETE CASCADE,
    epoch       smallint NOT NULL,
    alg         smallint NOT NULL DEFAULT 1,
    wrapped_cek text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, epoch)
);
CREATE TABLE workspace_invitations (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id   uuid NOT NULL REFERENCES workspace_documents (id) ON DELETE CASCADE,
    epoch         smallint NOT NULL,
    role          smallint NOT NULL DEFAULT 1,
    alg           smallint NOT NULL DEFAULT 1,
    inviter_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    email         text NOT NULL,
    recipient_pub text NOT NULL,
    ephemeral_pub text NOT NULL,
    wrapped_cek   text NOT NULL,
    signature     text NOT NULL,
    expires_at    timestamptz NOT NULL,
    claimed_at    timestamptz,
    claimed_by    uuid REFERENCES users (id) ON DELETE SET NULL,
    revoked_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_invitations_document ON workspace_invitations (document_id, created_at DESC);
CREATE TABLE workspace_document_grants (
    document_id     uuid NOT NULL REFERENCES workspace_documents (id) ON DELETE CASCADE,
    epoch           smallint NOT NULL DEFAULT 0,
    principal_type  smallint NOT NULL DEFAULT 1,
    recipient_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    sender_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role            smallint NOT NULL DEFAULT 1,
    alg             smallint NOT NULL DEFAULT 1,
    ephemeral_pub   text NOT NULL,
    wrapped_cek     text NOT NULL,
    signature       text NOT NULL,
    accepted_at     timestamptz,
    from_invitation uuid REFERENCES workspace_invitations (id) ON DELETE SET NULL,
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, recipient_id)
);
CREATE INDEX workspace_document_grants_recipient ON workspace_document_grants (recipient_id, created_at DESC);
CREATE TABLE workspace_collab_content (
    document_id    uuid PRIMARY KEY,
    user_id        uuid NOT NULL,
    blob_id        uuid NOT NULL REFERENCES blobs (id),
    size_bytes     bigint NOT NULL,
    format         text NOT NULL CHECK (format IN ('docx', 'xlsx', 'csv', 'pptx')),
    doc_key        text NOT NULL,
    revision       bigint NOT NULL DEFAULT 0,
    last_editor_id uuid REFERENCES users (id) ON DELETE SET NULL,
    updated_at     timestamptz NOT NULL DEFAULT now(),
    -- What the Office server last said about the editing session doc_key names:
    -- closed (nobody writes, and we have everything), open, or unsaved
    -- (something could not be handed over; it keeps that for whoever opens the
    -- same key again).
    session        text NOT NULL DEFAULT 'closed' CHECK (session IN ('closed', 'open', 'unsaved')),
    -- When the Office server last said that the session is over, because nobody
    -- writes any more. It does so some time after the last one left: whoever
    -- left later than this has a save to come.
    over_at        timestamptz,
    FOREIGN KEY (document_id, user_id) REFERENCES workspace_documents (id, user_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX workspace_collab_content_key ON workspace_collab_content (doc_key);
CREATE INDEX workspace_collab_content_blob ON workspace_collab_content (blob_id);
-- Who opened the Office editor on a document since the editing session (its
-- doc_key) began, to write and to read. The Office server knows nothing about
-- accounts, so this is how somebody's editor is closed when they lose their
-- access. No reference to users: the row has to outlive a deleted account.
CREATE TABLE workspace_office_editors (
    document_id uuid NOT NULL REFERENCES workspace_collab_content (document_id) ON DELETE CASCADE,
    user_id     uuid NOT NULL,
    session_id  uuid NOT NULL,
    ip          text NOT NULL,
    can_write   boolean NOT NULL,
    opened_at   timestamptz NOT NULL DEFAULT now(),
    left_at     timestamptz,
    PRIMARY KEY (document_id, user_id, session_id, can_write)
);
CREATE TABLE workspace_access_events (
    id            bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    document_id   uuid NOT NULL REFERENCES workspace_documents (id) ON DELETE CASCADE,
    actor_id      uuid REFERENCES users (id) ON DELETE SET NULL,
    subject_id    uuid REFERENCES users (id) ON DELETE SET NULL,
    subject_label text,
    event         text NOT NULL CHECK (event IN ('shared', 'role_changed', 'revoked', 'accepted', 'invited',
                                                 'invite_claimed', 'invite_revoked', 'key_rotated')),
    role          smallint,
    epoch         smallint,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_access_events_document ON workspace_access_events (document_id, created_at DESC);
CREATE TABLE workspace_activity (
    id          bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    document_id uuid,
    kind        text,
    action      text NOT NULL CHECK (action IN ('created', 'edited', 'renamed', 'moved', 'starred', 'unstarred',
                                                'status_changed', 'restored', 'deleted', 'imported', 'shared', 'unshared',
                                                'converted', 'returned')),
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workspace_activity_user ON workspace_activity (user_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Backups of people's own folders, and AI
-- ---------------------------------------------------------------------------

CREATE TABLE backup_plans (
    id               uuid PRIMARY KEY,
    user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    key_enc          text NOT NULL,
    config_enc       text NOT NULL,
    state_enc        text,
    lock_days        integer NOT NULL DEFAULT 0 CHECK (lock_days BETWEEN 0 AND 365),
    revision         integer NOT NULL DEFAULT 1,
    last_snapshot_at timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backup_plans_user ON backup_plans (user_id, created_at);
CREATE TABLE backup_packs (
    id         uuid PRIMARY KEY,
    plan_id    uuid NOT NULL REFERENCES backup_plans (id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('data', 'manifest')),
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    sha256     text NOT NULL,
    blob_id    uuid NOT NULL REFERENCES blobs (id),
    committed  boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX backup_packs_plan ON backup_packs (plan_id, created_at);
CREATE INDEX backup_packs_user ON backup_packs (user_id);
CREATE INDEX backup_packs_pending ON backup_packs (created_at) WHERE NOT committed;
CREATE INDEX backup_packs_blob ON backup_packs (blob_id);
-- (The two references to packs are checked at the end of a transaction: when
-- a whole plan or person goes, packs and snapshots go in no fixed order.)
CREATE TABLE backup_snapshots (
    id               uuid PRIMARY KEY,
    plan_id          uuid NOT NULL REFERENCES backup_plans (id) ON DELETE CASCADE,
    user_id          uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    manifest_pack_id uuid NOT NULL REFERENCES backup_packs (id) DEFERRABLE INITIALLY DEFERRED,
    summary_enc      text NOT NULL,
    stored_bytes     bigint NOT NULL DEFAULT 0,
    pack_count       integer NOT NULL DEFAULT 0,
    pinned           boolean NOT NULL DEFAULT false,
    locked_until     timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX backup_snapshots_manifest ON backup_snapshots (manifest_pack_id);
CREATE INDEX backup_snapshots_plan ON backup_snapshots (plan_id, created_at DESC);
CREATE TABLE backup_snapshot_packs (
    snapshot_id uuid NOT NULL REFERENCES backup_snapshots (id) ON DELETE CASCADE,
    pack_id     uuid NOT NULL REFERENCES backup_packs (id) DEFERRABLE INITIALLY DEFERRED,
    PRIMARY KEY (snapshot_id, pack_id)
);
CREATE INDEX backup_snapshot_packs_pack ON backup_snapshot_packs (pack_id);

CREATE TABLE ai_conversations (
    id         uuid PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title_enc  text NOT NULL,
    body_enc   text NOT NULL,
    size_bytes bigint NOT NULL GENERATED ALWAYS AS (octet_length(title_enc) + octet_length(body_enc)) STORED,
    revision   integer NOT NULL DEFAULT 1,
    pinned     boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_conversations_user ON ai_conversations (user_id, updated_at DESC);
CREATE TABLE ai_usage_daily (
    user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    usage_date    date NOT NULL,
    turns         integer NOT NULL DEFAULT 0,
    input_tokens  bigint NOT NULL DEFAULT 0,
    output_tokens bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, usage_date)
);
CREATE TABLE ai_usage_models (
    user_id       uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    usage_date    date NOT NULL,
    model         text NOT NULL,
    agent         text NOT NULL DEFAULT '',
    turns         integer NOT NULL DEFAULT 0,
    failed_turns  integer NOT NULL DEFAULT 0,
    input_tokens  bigint NOT NULL DEFAULT 0,
    output_tokens bigint NOT NULL DEFAULT 0,
    cached_tokens bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, usage_date, model, agent)
);
CREATE INDEX ai_usage_models_date ON ai_usage_models (usage_date, model);

-- ---------------------------------------------------------------------------
-- Usage follows content
-- ---------------------------------------------------------------------------

-- spaces.used_bytes counts current files, their earlier versions, the trash,
-- and in a personal space the person's folder backups, Workspace documents and
-- saved AI conversations.
-- These triggers are the only writers, so no code path can forget to count.
CREATE FUNCTION count_items() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE spaces s SET used_bytes = s.used_bytes + d.n
          FROM (SELECT space_id, sum(size_bytes) AS n FROM came GROUP BY space_id) d
         WHERE s.id = d.space_id AND d.n <> 0;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE spaces s SET used_bytes = s.used_bytes - d.n
          FROM (SELECT space_id, sum(size_bytes) AS n FROM gone GROUP BY space_id) d
         WHERE s.id = d.space_id AND d.n <> 0;
    ELSE
        UPDATE spaces s SET used_bytes = s.used_bytes + d.n
          FROM (SELECT space_id, sum(n) AS n FROM (
                    SELECT space_id, size_bytes AS n FROM came
                    UNION ALL SELECT space_id, -size_bytes FROM gone) x GROUP BY space_id) d
         WHERE s.id = d.space_id AND d.n <> 0;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER items_counted_in AFTER INSERT ON items
    REFERENCING NEW TABLE AS came FOR EACH STATEMENT EXECUTE FUNCTION count_items();
CREATE TRIGGER items_counted_out AFTER DELETE ON items
    REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION count_items();
CREATE TRIGGER items_recounted AFTER UPDATE ON items
    REFERENCING OLD TABLE AS gone NEW TABLE AS came FOR EACH STATEMENT EXECUTE FUNCTION count_items();
CREATE TRIGGER file_versions_counted_in AFTER INSERT ON file_versions
    REFERENCING NEW TABLE AS came FOR EACH STATEMENT EXECUTE FUNCTION count_items();
CREATE TRIGGER file_versions_counted_out AFTER DELETE ON file_versions
    REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION count_items();
CREATE TRIGGER file_versions_recounted AFTER UPDATE ON file_versions
    REFERENCING OLD TABLE AS gone NEW TABLE AS came FOR EACH STATEMENT EXECUTE FUNCTION count_items();

CREATE FUNCTION count_personal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE spaces s SET used_bytes = s.used_bytes + d.n
          FROM (SELECT user_id, sum(size_bytes) AS n FROM came GROUP BY user_id) d
         WHERE s.kind = 'personal' AND s.owner_id = d.user_id AND d.n <> 0;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE spaces s SET used_bytes = s.used_bytes - d.n
          FROM (SELECT user_id, sum(size_bytes) AS n FROM gone GROUP BY user_id) d
         WHERE s.kind = 'personal' AND s.owner_id = d.user_id AND d.n <> 0;
    ELSE
        UPDATE spaces s SET used_bytes = s.used_bytes + d.n
          FROM (SELECT user_id, sum(n) AS n FROM (
                    SELECT user_id, size_bytes AS n FROM came
                    UNION ALL SELECT user_id, -size_bytes FROM gone) x GROUP BY user_id) d
         WHERE s.kind = 'personal' AND s.owner_id = d.user_id AND d.n <> 0;
    END IF;
    RETURN NULL;
END $$;
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['backup_packs', 'workspace_document_content', 'workspace_document_versions', 'workspace_collab_content', 'ai_conversations'] LOOP
        EXECUTE format('CREATE TRIGGER %I AFTER INSERT ON %I REFERENCING NEW TABLE AS came
                        FOR EACH STATEMENT EXECUTE FUNCTION count_personal()', t || '_counted_in', t);
        EXECUTE format('CREATE TRIGGER %I AFTER DELETE ON %I REFERENCING OLD TABLE AS gone
                        FOR EACH STATEMENT EXECUTE FUNCTION count_personal()', t || '_counted_out', t);
        EXECUTE format('CREATE TRIGGER %I AFTER UPDATE ON %I REFERENCING OLD TABLE AS gone NEW TABLE AS came
                        FOR EACH STATEMENT EXECUTE FUNCTION count_personal()', t || '_recounted', t);
    END LOOP;
END $$;

CREATE FUNCTION count_uploads() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE spaces s SET reserved_bytes = s.reserved_bytes + d.n
          FROM (SELECT space_id, sum(reserved_bytes) AS n FROM came GROUP BY space_id) d WHERE s.id = d.space_id;
    ELSE
        UPDATE spaces s SET reserved_bytes = s.reserved_bytes - d.n
          FROM (SELECT space_id, sum(reserved_bytes) AS n FROM gone GROUP BY space_id) d WHERE s.id = d.space_id;
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER uploads_counted_in AFTER INSERT ON uploads
    REFERENCING NEW TABLE AS came FOR EACH STATEMENT EXECUTE FUNCTION count_uploads();
CREATE TRIGGER uploads_counted_out AFTER DELETE ON uploads
    REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION count_uploads();

-- Confidential spaces have room of their own.
CREATE FUNCTION count_confidential() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    way integer := CASE TG_OP WHEN 'INSERT' THEN 1 ELSE -1 END;
BEGIN
    IF TG_TABLE_NAME = 'vault_space_contents' THEN
        UPDATE vault_spaces s SET used_bytes = s.used_bytes + way * d.n
          FROM (SELECT space_id, sum(size_bytes) AS n FROM changed GROUP BY space_id) d WHERE s.id = d.space_id;
    ELSE
        UPDATE vault_spaces s SET reserved_bytes = s.reserved_bytes + way * d.n
          FROM (SELECT space_id, sum(size_bytes) AS n FROM changed GROUP BY space_id) d WHERE s.id = d.space_id;
    END IF;
    RETURN NULL;
END $$;
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['vault_space_contents', 'vault_space_uploads'] LOOP
        EXECUTE format('CREATE TRIGGER %I AFTER INSERT ON %I REFERENCING NEW TABLE AS changed
                        FOR EACH STATEMENT EXECUTE FUNCTION count_confidential()', t || '_counted_in', t);
        EXECUTE format('CREATE TRIGGER %I AFTER DELETE ON %I REFERENCING OLD TABLE AS changed
                        FOR EACH STATEMENT EXECUTE FUNCTION count_confidential()', t || '_counted_out', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Content nobody refers to any more is removed
-- ---------------------------------------------------------------------------

-- Every reference to content that is complete, and every reference at all: an
-- upload names its content before the first byte is there. (No WHERE here: with
-- one, Postgres could not look a blob up through the indexes of the tables.)
CREATE VIEW blob_content AS
    SELECT blob_id FROM items
    UNION ALL SELECT blob_id FROM file_versions
    UNION ALL SELECT blob_id FROM avatars
    UNION ALL SELECT blob_id FROM workspace_collab_content
    UNION ALL SELECT blob_id FROM backup_packs
    UNION ALL SELECT blob_id FROM vault_space_contents;
CREATE VIEW blob_uses AS
    SELECT blob_id FROM blob_content
    UNION ALL SELECT blob_id FROM uploads
    UNION ALL SELECT blob_id FROM vault_space_uploads;

-- A copy shares the original's blob, so a blob goes only with its last
-- reference. The lock makes a copy that is being made at the same moment
-- either count or fail, never lose its content.
CREATE FUNCTION release_blobs(ids uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF ids IS NULL THEN
        RETURN;
    END IF;
    PERFORM 1 FROM blobs WHERE id = ANY (ids) ORDER BY id FOR UPDATE;
    DELETE FROM blobs b WHERE b.id = ANY (ids) AND NOT EXISTS (SELECT 1 FROM blob_uses u WHERE u.blob_id = b.id);
END $$;
CREATE FUNCTION blob_reference_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM release_blobs((SELECT array_agg(DISTINCT blob_id) FROM gone WHERE blob_id IS NOT NULL));
    RETURN NULL;
END $$;
CREATE FUNCTION blob_reference_replaced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM release_blobs((SELECT array_agg(blob_id) FROM (SELECT blob_id FROM gone EXCEPT SELECT blob_id FROM kept) x WHERE blob_id IS NOT NULL));
    RETURN NULL;
END $$;
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['items', 'file_versions', 'uploads', 'avatars', 'workspace_collab_content', 'backup_packs',
                             'vault_space_contents', 'vault_space_uploads'] LOOP
        EXECUTE format('CREATE TRIGGER %I AFTER DELETE ON %I REFERENCING OLD TABLE AS gone
                        FOR EACH STATEMENT EXECUTE FUNCTION blob_reference_deleted()', t || '_release_deleted', t);
        EXECUTE format('CREATE TRIGGER %I AFTER UPDATE ON %I REFERENCING OLD TABLE AS gone NEW TABLE AS kept
                        FOR EACH STATEMENT EXECUTE FUNCTION blob_reference_replaced()', t || '_release_replaced', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- Open connections learn about changed access at once
-- ---------------------------------------------------------------------------

-- Payloads: "u:<user id>", "s:<session id>[,…]", "*" (everybody).
-- internal/db/realtime.go listens.
CREATE FUNCTION notify_user_access() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('avikeep_access', 'u:' || NEW.id::text);
    RETURN NULL;
END $$;
CREATE TRIGGER users_access AFTER UPDATE OF status, role, totp_enabled ON users FOR EACH ROW
    WHEN ((OLD.status, OLD.role, OLD.totp_enabled) IS DISTINCT FROM (NEW.status, NEW.role, NEW.totp_enabled))
    EXECUTE FUNCTION notify_user_access();

CREATE FUNCTION notify_sessions_deleted() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    n   integer;
    ids text;
BEGIN
    SELECT count(*), string_agg(id::text, ',') INTO n, ids FROM (SELECT id FROM gone LIMIT 41) s;
    IF n > 40 THEN
        PERFORM pg_notify('avikeep_access', '*');
    ELSIF n > 0 THEN
        PERFORM pg_notify('avikeep_access', 's:' || ids);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER sessions_deleted AFTER DELETE ON sessions
    REFERENCING OLD TABLE AS gone FOR EACH STATEMENT EXECUTE FUNCTION notify_sessions_deleted();

CREATE FUNCTION notify_everybody() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('avikeep_access', '*');
    RETURN NULL;
END $$;
CREATE TRIGGER company_access AFTER UPDATE ON company FOR EACH ROW
    WHEN ((OLD.require_2fa, OLD.session_idle_minutes, OLD.ip_allowlist, OLD.maintenance)
          IS DISTINCT FROM (NEW.require_2fa, NEW.session_idle_minutes, NEW.ip_allowlist, NEW.maintenance))
    EXECUTE FUNCTION notify_everybody();

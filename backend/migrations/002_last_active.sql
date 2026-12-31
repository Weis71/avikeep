-- When somebody was last active, kept with the account: their sessions are
-- deleted when they sign out, and Administration still has to show it.
ALTER TABLE users ADD COLUMN last_active_at timestamptz;

UPDATE users u SET last_active_at = GREATEST(
    (SELECT max(s.last_activity_at) FROM sessions s WHERE s.user_id = u.id),
    (SELECT max(a.at) FROM audit_log a WHERE a.actor_id = u.id));

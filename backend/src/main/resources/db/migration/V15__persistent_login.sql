ALTER TABLE users ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE persistent_logins (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    password_version BIGINT NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    previous_token_hash VARCHAR(64),
    previous_valid_until TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT ck_persistent_login_lifetime CHECK (expires_at > created_at)
);
CREATE INDEX ix_persistent_login_user ON persistent_logins(user_id);
CREATE INDEX ix_persistent_login_expiry ON persistent_logins(expires_at);
CREATE INDEX ix_persistent_login_revoked ON persistent_logins(revoked_at);

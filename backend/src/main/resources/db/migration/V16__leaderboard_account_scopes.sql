-- Accounts without a scope retain their existing participation in all leaderboards.
-- Local demonstration accounts can be restricted to their own demonstration season.
CREATE TABLE leaderboard_account_scopes (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    season_id UUID NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, season_id)
);

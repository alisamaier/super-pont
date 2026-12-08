package ro.superpont.auth.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import ro.superpont.common.BaseEntity;

@Entity
@Table(name = "persistent_logins")
public class PersistentLogin extends BaseEntity {
    @Column(nullable = false) private UUID userId;
    @Column(nullable = false) private long passwordVersion;
    @Column(nullable = false, length = 64) private String tokenHash;
    @Column(length = 64) private String previousTokenHash;
    private Instant previousValidUntil;
    @Column(nullable = false, updatable = false) private Instant createdAt;
    @Column(nullable = false, updatable = false) private Instant expiresAt;
    private Instant revokedAt;

    protected PersistentLogin() {}
    public PersistentLogin(UUID userId, long passwordVersion, String hash, Instant now) {
        this.userId = userId;
        this.passwordVersion = passwordVersion;
        this.tokenHash = hash;
        this.createdAt = now;
        this.expiresAt = now.plus(Duration.ofDays(30));
    }
    public UUID getUserId() { return userId; }
    public long getPasswordVersion() { return passwordVersion; }
    public String getTokenHash() { return tokenHash; }
    public String getPreviousTokenHash() { return previousTokenHash; }
    public Instant getExpiresAt() { return expiresAt; }
    public boolean usableAt(Instant now) { return revokedAt == null && now.isBefore(expiresAt); }
    public boolean previousAcceptedAt(Instant now) { return previousValidUntil != null && now.isBefore(previousValidUntil); }
    public void rotate(String hash, Instant now) {
        previousTokenHash = tokenHash;
        previousValidUntil = now.plusSeconds(60);
        tokenHash = hash;
    }
    public void revoke(Instant now) { revokedAt = now; }
}

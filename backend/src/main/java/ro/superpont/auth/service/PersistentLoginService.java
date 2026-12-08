package ro.superpont.auth.service;

import java.time.Clock;
import java.util.UUID;
import org.springframework.security.web.authentication.rememberme.InvalidCookieException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ro.superpont.auth.model.PersistentLogin;
import ro.superpont.auth.repository.PersistentLoginRepository;
import ro.superpont.auth.repository.UserRepository;
import ro.superpont.auth.security.AccountPrincipal;
import ro.superpont.auth.security.TokenSecrets;

@Service
@Transactional
public class PersistentLoginService {
    private final UserRepository users;
    private final PersistentLoginRepository tokens;
    private final Clock clock;
    public PersistentLoginService(UserRepository users, PersistentLoginRepository tokens, Clock clock) {
        this.users = users; this.tokens = tokens; this.clock = clock;
    }
    public record Issued(UUID series, String secret, java.time.Instant expiresAt) {
        @Override public String toString() { return "Persistent login [redacted]"; }
    }
    public record Restored(AccountPrincipal principal, Issued rotated) {}

    public Issued issue(AccountPrincipal principal) {
        var user = users.findForUpdateById(principal.getAccountId()).orElseThrow(PersistentLoginService::invalid);
        if (!user.isEmailVerified() || !user.isActive() || user.getPasswordVersion() != principal.getPasswordVersion())
            throw new ro.superpont.common.DomainException(org.springframework.http.HttpStatus.UNAUTHORIZED, "Account unavailable");
        var secret = TokenSecrets.generate();
        var token = tokens.saveAndFlush(new PersistentLogin(user.getId(), user.getPasswordVersion(), TokenSecrets.hash(secret), clock.instant()));
        return new Issued(token.getId(), secret, token.getExpiresAt());
    }

    public Restored restore(UUID series, String secret) {
        var owner = tokens.findUserId(series).orElseThrow(PersistentLoginService::invalid);
        // Account first, then device: password changes and every restoration use the same lock order.
        var user = users.findForUpdateById(owner).orElseThrow(PersistentLoginService::invalid);
        var token = tokens.findForUpdateById(series).orElseThrow(PersistentLoginService::invalid);
        var now = clock.instant();
        if (!token.usableAt(now) || !user.isEmailVerified() || !user.isActive()
                || user.getPasswordVersion() != token.getPasswordVersion()) throw invalid();
        Issued rotated = null;
        if (TokenSecrets.matches(secret, token.getTokenHash())) {
            // Do not create a third generation while concurrent requests may still use the previous one.
            if (!token.previousAcceptedAt(now)) {
                var next = TokenSecrets.generate();
                token.rotate(TokenSecrets.hash(next), now);
                rotated = new Issued(series, next, token.getExpiresAt());
            }
        } else if (!token.previousAcceptedAt(now) || !TokenSecrets.matches(secret, token.getPreviousTokenHash())) {
            throw invalid();
        }
        return new Restored(new AccountPrincipal(user, series), rotated);
    }

    public void revoke(UUID series, String secret) {
        var owner = tokens.findUserId(series);
        if (owner.isEmpty()) return;
        users.findForUpdateById(owner.get());
        tokens.findForUpdateById(series).ifPresent(token -> {
            if (TokenSecrets.matches(secret, token.getTokenHash()) || TokenSecrets.matches(secret, token.getPreviousTokenHash())) token.revoke(clock.instant());
        });
    }
    public void revokeOwned(UUID series, UUID userId) {
        users.findForUpdateById(userId);
        tokens.findForUpdateById(series).filter(token -> token.getUserId().equals(userId))
                .ifPresent(token -> token.revoke(clock.instant()));
    }
    private static InvalidCookieException invalid() { return new InvalidCookieException("Persistent login unavailable"); }
}

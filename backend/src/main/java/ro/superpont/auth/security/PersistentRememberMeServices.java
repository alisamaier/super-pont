package ro.superpont.auth.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Clock;
import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.web.authentication.rememberme.AbstractRememberMeServices;
import org.springframework.security.web.authentication.rememberme.InvalidCookieException;
import org.springframework.stereotype.Component;
import ro.superpont.auth.service.PersistentLoginCleanup;
import ro.superpont.auth.service.PersistentLoginService;

@Component
public class PersistentRememberMeServices extends AbstractRememberMeServices {
    public static final String COOKIE = "SP_REMEMBER";
    private static final String RESTORING = PersistentRememberMeServices.class.getName();
    private static final String SESSION_SERIES = RESTORING + ".series";
    private final PersistentLoginService tokens;
    private final PersistentLoginCleanup cleanup;
    private final Clock clock;
    private final boolean secure;

    public PersistentRememberMeServices(UserDetailsService users, PersistentLoginService tokens,
            PersistentLoginCleanup cleanup, Clock clock,
            @Value("${server.servlet.session.cookie.secure:true}") boolean secure) {
        // This is the framework provider key, not a cookie signing key. DB-backed cookies survive its regeneration.
        super(TokenSecrets.generate(), users);
        this.tokens = tokens; this.cleanup = cleanup; this.clock = clock; this.secure = secure;
        setCookieName(COOKIE);
        setTokenValiditySeconds((int) Duration.ofDays(30).toSeconds());
    }
    public void passwordLogin(HttpServletRequest request, HttpServletResponse response, Authentication authentication, boolean remember) {
        revokePresented(request, SecurityContextHolder.getContext().getAuthentication());
        if (remember) onLoginSuccess(request, response, authentication);
        else cookie(response, "", 0);
    }
    @Override protected void onLoginSuccess(HttpServletRequest request, HttpServletResponse response, Authentication authentication) {
        cleanup.ifDue();
        var token = tokens.issue((AccountPrincipal) authentication.getPrincipal());
        request.getSession().setAttribute(SESSION_SERIES, token.series());
        issue(token, request, response);
    }
    @Override protected UserDetails processAutoLoginCookie(String[] parts, HttpServletRequest request, HttpServletResponse response) {
        request.setAttribute(RESTORING, true);
        var series = series(parts);
        cleanup.ifDue();
        var restored = tokens.restore(series, parts[1]);
        request.getSession().setAttribute(SESSION_SERIES, series);
        if (restored.rotated() != null) issue(restored.rotated(), request, response);
        return restored.principal();
    }
    private void issue(PersistentLoginService.Issued token, HttpServletRequest request, HttpServletResponse response) {
        int remaining = (int) Math.max(0, Math.min(getTokenValiditySeconds(), Duration.between(clock.instant(), token.expiresAt()).toSeconds()));
        setCookie(new String[] {token.series().toString(), token.secret()}, remaining, request, response);
    }
    @Override protected String[] decodeCookie(String value) {
        // Framework exceptions can contain the raw cookie; replace them before any framework debug logging.
        try {
            if (value.length() > 256) throw new IllegalArgumentException();
            return super.decodeCookie(value);
        } catch (RuntimeException invalid) { throw new InvalidCookieException("Invalid persistent login cookie"); }
    }
    private static UUID series(String[] parts) {
        if (parts.length != 2 || !parts[0].matches("[a-f0-9-]{36}") || !parts[1].matches("[a-f0-9]{64}"))
            throw new InvalidCookieException("Invalid persistent login cookie");
        try { return UUID.fromString(parts[0]); }
        catch (IllegalArgumentException invalid) { throw new InvalidCookieException("Invalid persistent login cookie"); }
    }
    @Override protected void setCookie(String[] values, int maxAge, HttpServletRequest request, HttpServletResponse response) {
        cookie(response, encodeCookie(values), maxAge);
    }
    private void cookie(HttpServletResponse response, String value, int maxAge) {
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(COOKIE, value).httpOnly(true)
                .secure(secure).sameSite("Lax").path("/api").maxAge(maxAge).build().toString());
    }
    @Override protected void cancelCookie(HttpServletRequest request, HttpServletResponse response) {
        // A late stale-tab response must not erase the fresh cookie issued by another response.
        // Invalid cookies authenticate nobody; explicit login/logout always clear them.
        if (!Boolean.TRUE.equals(request.getAttribute(RESTORING))) cookie(response, "", 0);
    }
    @Override public void logout(HttpServletRequest request, HttpServletResponse response, Authentication authentication) {
        revokePresented(request, authentication);
        cookie(response, "", 0);
    }
    private void revokePresented(HttpServletRequest request, Authentication authentication) {
        String cookie = extractRememberMeCookie(request);
        if (cookie != null) {
            try {
                var parts = decodeCookie(cookie);
                tokens.revoke(series(parts), parts[1]);
            } catch (InvalidCookieException ignored) { /* Malformed cookies have no authority. */ }
        }
        if (authentication != null && authentication.getPrincipal() instanceof AccountPrincipal principal
                && principal.getRememberSeries() != null) tokens.revokeOwned(principal.getRememberSeries(), principal.getAccountId());
        var session = request.getSession(false);
        if (session != null) {
            // Password-authenticated sessions also retain the non-secret device ID, so logout
            // revokes that device even if its persistent cookie has already disappeared.
            var linked = session.getAttribute(SESSION_SERIES);
            if (linked instanceof UUID series && authentication != null && authentication.getPrincipal() instanceof AccountPrincipal principal)
                tokens.revokeOwned(series, principal.getAccountId());
            session.removeAttribute(SESSION_SERIES);
        }
    }
}

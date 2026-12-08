package ro.superpont;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

import jakarta.servlet.http.Cookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.RememberMeAuthenticationProvider;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import ro.superpont.auth.model.User;
import ro.superpont.auth.repository.UserRepository;
import ro.superpont.auth.security.AuthRateLimiter;
import ro.superpont.auth.security.PersistentRememberMeServices;
import ro.superpont.auth.security.TokenSecrets;
import ro.superpont.auth.service.PasswordResetEmailSender;
import ro.superpont.auth.service.PersistentLoginCleanup;
import ro.superpont.auth.service.PersistentLoginService;
import ro.superpont.auth.service.VerificationEmailSender;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=${TEST_PERSISTENT_DATABASE_URL:jdbc:h2:mem:persistent_login;MODE=PostgreSQL;DB_CLOSE_DELAY=-1}",
    "spring.datasource.username=${TEST_PERSISTENT_DATABASE_USERNAME:sa}", "spring.datasource.password=${TEST_PERSISTENT_DATABASE_PASSWORD:}",
    "spring.flyway.locations=classpath:db/migration,classpath:db/devdata",
    "spring.flyway.placeholders.leaderboardDemo=false",
    "app.frontend-url=http://localhost:5173", "server.servlet.session.cookie.secure=false"
})
class PersistentLoginApiTests {
    private static final String EMAIL = "remember@example.test", PASSWORD = "Remember-password-2026!";
    private static final Instant NOW = Instant.parse("2026-11-01T12:00:00Z");
    @LocalServerPort int port;
    @Autowired JsonMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired UserRepository users;
    @Autowired PasswordEncoder passwords;
    @Autowired PersistentRememberMeServices remember;
    @Autowired PersistentLoginService tokens;
    @Autowired PersistentLoginCleanup cleanup;
    @Autowired UserDetailsService details;
    @MockitoBean Clock clock;
    @MockitoBean AuthRateLimiter limits;
    @MockitoBean VerificationEmailSender verification;
    @MockitoBean PasswordResetEmailSender resetMail;
    private UUID userId;

    @BeforeEach void setup() {
        when(clock.instant()).thenReturn(NOW);
        jdbc.update("DELETE FROM predictions");
        jdbc.update("DELETE FROM users");
        var user = new User("Remember tester", EMAIL, passwords.encode(PASSWORD));
        user.verifyEmail();
        userId = users.saveAndFlush(user).getId();
    }
    private HttpResponse<String> send(String method, String path, String cookie, String csrf, Object body) throws Exception {
        try (var client = HttpClient.newHttpClient()) {
            var request = HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/api" + path));
            if (cookie != null && !cookie.isEmpty()) request.header("Cookie", cookie);
            if (csrf != null) request.header("X-CSRF-TOKEN", csrf);
            if (body != null) request.header("Content-Type", "application/json");
            return client.send(request.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                    : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body))).build(), HttpResponse.BodyHandlers.ofString());
        }
    }
    private String cookie(HttpResponse<?> response, String name) {
        return response.headers().allValues("set-cookie").stream().filter(value -> value.startsWith(name + "=") && !value.contains("Max-Age=0"))
                .map(value -> value.split(";", 2)[0]).findFirst().orElse("");
    }
    private HttpResponse<String> signIn(boolean persistent) throws Exception {
        var csrf = send("GET", "/auth/csrf", null, null, null);
        var response = send("POST", "/auth/login", cookie(csrf, "JSESSIONID"), json.readTree(csrf.body()).get("token").asText(),
                Map.of("email", EMAIL, "password", PASSWORD, "rememberMe", persistent));
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        return response;
    }
    private String login(boolean persistent) throws Exception { return cookie(signIn(persistent), PersistentRememberMeServices.COOKIE); }
    private UUID series(String cookie) { return UUID.fromString(parts(cookie)[0]); }
    private String[] parts(String cookie) {
        return new String(Base64.getDecoder().decode(cookie.split("=", 2)[1]), java.nio.charset.StandardCharsets.UTF_8).split(":");
    }

    @Test void optInIssuesHashedThirtyDayCookieAndOptOutKeepsOnlyAnOrdinarySession() throws Exception {
        assertThat(login(false)).isEmpty();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM persistent_logins", Integer.class)).isZero();
        var cookie = login(true);
        var hash = jdbc.queryForObject("SELECT token_hash FROM persistent_logins WHERE id = ?", String.class, series(cookie));
        assertThat(hash).isEqualTo(TokenSecrets.hash(parts(cookie)[1])).isNotEqualTo(parts(cookie)[1]);
        assertThat(jdbc.queryForObject("SELECT expires_at FROM persistent_logins WHERE id = ?", java.time.OffsetDateTime.class, series(cookie)).toInstant())
                .isEqualTo(NOW.plus(Duration.ofDays(30)));
        var restored = send("GET", "/users/me", cookie, null, null); // Deliberately omit the in-memory session cookie.
        assertThat(restored.statusCode()).as(restored.body()).isEqualTo(200);
        assertThat(json.readTree(restored.body()).get("remembered").asBoolean()).isTrue();
        assertThat(restored.body()).doesNotContain(parts(cookie)[1], "tokenHash", "passwordHash");
        assertThat(cookie(restored, "JSESSIONID")).isNotEmpty();
        var header = restored.headers().allValues("set-cookie").stream().filter(value -> value.startsWith("SP_REMEMBER=")).findFirst().orElseThrow();
        assertThat(header).contains("HttpOnly", "SameSite=Lax", "Path=/api", "Max-Age=2592000").doesNotContain("Secure", "Domain=");
    }

    @Test void recreatedSecurityComponentWithANewProviderKeyRestoresUsingOnlyTheDatabase() throws Exception {
        var value = login(true).split("=", 2)[1];
        var restarted = new PersistentRememberMeServices(details, tokens, cleanup, clock, false);
        var request = new MockHttpServletRequest();
        request.setCookies(new Cookie("SP_REMEMBER", value));
        var auth = restarted.autoLogin(request, new MockHttpServletResponse());
        assertThat(restarted.getKey()).isNotEqualTo(remember.getKey());
        assertThat(new RememberMeAuthenticationProvider(restarted.getKey()).authenticate(auth).getName()).isEqualTo(userId.toString());
    }

    @Test void rotationPreservesAbsoluteExpiryAndInvalidatesPreviousSecretsAfterTheConcurrencyWindow() throws Exception {
        var first = login(true);
        when(clock.instant()).thenReturn(NOW.plus(Duration.ofDays(29)));
        var response = send("GET", "/users/me", first, null, null);
        var second = cookie(response, "SP_REMEMBER");
        assertThat(second).isNotEmpty().isNotEqualTo(first);
        assertThat(series(second)).isEqualTo(series(first));
        assertThat(response.headers().allValues("set-cookie").toString()).contains("Max-Age=86400");
        when(clock.instant()).thenReturn(NOW.plus(Duration.ofDays(29)).plusSeconds(61));
        var stale = send("GET", "/users/me", first, null, null);
        assertThat(stale.statusCode()).isEqualTo(401);
        assertThat(stale.headers().allValues("set-cookie").stream().noneMatch(value -> value.startsWith("SP_REMEMBER="))).isTrue();
        assertThat(send("GET", "/users/me", second, null, null).statusCode()).isEqualTo(200);
        when(clock.instant()).thenReturn(NOW.plus(Duration.ofDays(30)));
        assertThat(send("GET", "/users/me", second, null, null).statusCode()).isEqualTo(401);
    }

    @Test void concurrentTabsRotateOnlyOnceAndDoNotCreateDuplicateDeviceTokens() throws Exception {
        var original = login(true);
        var barrier = new CyclicBarrier(6);
        var responses = new ArrayList<HttpResponse<String>>();
        try (var executor = Executors.newFixedThreadPool(6)) {
            var calls = new ArrayList<java.util.concurrent.Future<HttpResponse<String>>>();
            for (int i = 0; i < 6; i++) calls.add(executor.submit(() -> {
                barrier.await(10, TimeUnit.SECONDS);
                return send("GET", "/users/me", original, null, null);
            }));
            for (var call : calls) responses.add(call.get(20, TimeUnit.SECONDS));
        }
        assertThat(responses).allSatisfy(response -> assertThat(response.statusCode()).as(response.body()).isEqualTo(200));
        assertThat(responses.stream().map(response -> cookie(response, "SP_REMEMBER")).filter(value -> !value.isEmpty())).hasSize(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM persistent_logins WHERE user_id = ? AND revoked_at IS NULL", Integer.class, userId)).isEqualTo(1);
    }

    @Test void rejectsInvalidRevokedUnconfirmedAndInactiveAccountsAndLoadsCurrentRoles() throws Exception {
        var valid = login(true);
        var invalid = "SP_REMEMBER=" + Base64.getEncoder().encodeToString((series(valid) + ":" + "0".repeat(64)).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        assertThat(send("GET", "/users/me", invalid, null, null).statusCode()).isEqualTo(401);
        assertThat(send("GET", "/users/me", "SP_REMEMBER=not-a-cookie", null, null).statusCode()).isEqualTo(401);
        jdbc.update("UPDATE users SET email_verified = FALSE WHERE id = ?", userId);
        assertThat(send("GET", "/users/me", valid, null, null).statusCode()).isEqualTo(401);
        jdbc.update("UPDATE users SET email_verified = TRUE, active = FALSE WHERE id = ?", userId);
        assertThat(send("GET", "/users/me", valid, null, null).statusCode()).isEqualTo(401);
        jdbc.update("UPDATE users SET active = TRUE, role = 'ADMIN' WHERE id = ?", userId);
        var restored = send("GET", "/users/me", valid, null, null);
        assertThat(json.readTree(restored.body()).get("role").asText()).isEqualTo("ADMIN");
        jdbc.update("UPDATE persistent_logins SET revoked_at = ? WHERE id = ?", java.sql.Timestamp.from(NOW), series(valid));
        assertThat(send("GET", "/users/me", valid, null, null).statusCode()).isEqualTo(401);
        verifyNoInteractions(verification, resetMail);
    }

    @Test void restoredSessionCanPredictWithFreshCsrfButSensitiveWritesRequirePasswordLogin() throws Exception {
        jdbc.update("UPDATE users SET role = 'ADMIN' WHERE id = ?", userId);
        var persistent = login(true);
        var anonymous = send("GET", "/auth/csrf", null, null, null);
        var restored = send("GET", "/users/me", persistent + "; " + cookie(anonymous, "JSESSIONID"), null, null);
        var session = cookie(restored, "JSESSIONID");
        assertThat(session).isNotEqualTo(cookie(anonymous, "JSESSIONID"));
        assertThat(send("GET", "/users/me", cookie(anonymous, "JSESSIONID"), null, null).statusCode()).isEqualTo(401);
        var match = "/matches/10000000-0000-0000-0000-000000000040/prediction";
        assertThat(send("PUT", match, session, null, Map.of("homeScore", 0, "awayScore", 0)).statusCode()).isEqualTo(403);
        assertThat(send("PUT", match, session, json.readTree(anonymous.body()).get("token").asText(), Map.of("homeScore", 0, "awayScore", 0)).statusCode()).isEqualTo(403);
        var csrf = send("GET", "/auth/csrf", session, null, null);
        var token = json.readTree(csrf.body()).get("token").asText();
        assertThat(send("PUT", match, session, token, Map.of("homeScore", 0, "awayScore", 0)).statusCode()).isIn(200, 201);
        assertThat(send("GET", "/predictions/me", session, null, null).statusCode()).isEqualTo(200);
        for (var path : List.of("/users/me/password", "/countries", "/admin/sportstats/sync")) {
            var denied = send(path.equals("/users/me/password") ? "PUT" : "POST", path, session, token, Map.of());
            assertThat(denied.statusCode()).as(denied.body()).isEqualTo(403);
            assertThat(denied.body()).contains("PASSWORD_REAUTHENTICATION_REQUIRED");
        }
        assertThat(send("POST", "/auth/logout", session, null, null).statusCode()).isEqualTo(403);
        var steppedUp = send("POST", "/auth/login", session, token, Map.of("email", EMAIL, "password", PASSWORD, "rememberMe", false));
        assertThat(steppedUp.statusCode()).as(steppedUp.body()).isEqualTo(200);
        assertThat(json.readTree(steppedUp.body()).get("remembered").asBoolean()).isFalse();
        var passwordSession = cookie(steppedUp, "JSESSIONID");
        var freshCsrf = send("GET", "/auth/csrf", passwordSession, null, null);
        assertThat(send("POST", "/countries", passwordSession, json.readTree(freshCsrf.body()).get("token").asText(), Map.of()).statusCode()).isEqualTo(400);
    }

    @Test void logoutRevokesOnlyThisDeviceAndItsRestoredSessions() throws Exception {
        var first = login(true);
        var second = login(true);
        var restored = send("GET", "/users/me", first, null, null);
        var session = cookie(restored, "JSESSIONID");
        var rotated = cookie(restored, "SP_REMEMBER");
        var csrf = send("GET", "/auth/csrf", session, null, null);
        var response = send("POST", "/auth/logout", session + "; " + rotated, json.readTree(csrf.body()).get("token").asText(), null);
        assertThat(response.statusCode()).isEqualTo(204);
        assertThat(response.headers().allValues("set-cookie").toString()).contains("SP_REMEMBER=", "Max-Age=0", "JSESSIONID=");
        assertThat(send("GET", "/users/me", session + "; " + first, null, null).statusCode()).isEqualTo(401);
        assertThat(send("GET", "/users/me", rotated, null, null).statusCode()).isEqualTo(401);
        assertThat(send("GET", "/users/me", second, null, null).statusCode()).isEqualTo(200);
    }

    @Test void logoutAlsoRevokesAPasswordAuthenticatedDeviceWhenThePersistentCookieIsMissing() throws Exception {
        var response = signIn(true);
        var persistent = cookie(response, "SP_REMEMBER");
        var session = cookie(response, "JSESSIONID");
        var csrf = send("GET", "/auth/csrf", session, null, null);
        assertThat(send("POST", "/auth/logout", session, json.readTree(csrf.body()).get("token").asText(), null).statusCode()).isEqualTo(204);
        assertThat(send("GET", "/users/me", persistent, null, null).statusCode()).isEqualTo(401);
    }

    @Test void passwordChangeAndResetRevokeEveryDeviceAndOldSessions() throws Exception {
        var first = login(true);
        var second = login(true);
        try (var full = new TestHttpSession(port, json)) {
            assertThat(full.request("POST", "/auth/login", Map.of("email", EMAIL, "password", PASSWORD), full.csrf()).statusCode()).isEqualTo(200);
            assertThat(full.request("PUT", "/users/me/password", Map.of("currentPassword", PASSWORD, "newPassword", "New-password-2026!"), full.csrf()).statusCode()).isEqualTo(204);
            assertThat(send("GET", "/users/me", first, null, null).statusCode()).isEqualTo(401);
            assertThat(send("GET", "/users/me", second, null, null).statusCode()).isEqualTo(401);
            assertThat(full.request("GET", "/users/me", null, null).statusCode()).isEqualTo(401);
        }
        // Restore the test password and issue new devices before testing reset via the public endpoint.
        jdbc.update("UPDATE users SET password_hash = ? WHERE id = ?", passwords.encode(PASSWORD), userId);
        var third = login(true);
        var fourth = login(true);
        var delivered = new ArrayList<String>();
        doAnswer(call -> { delivered.add(call.getArgument(1)); return null; }).when(resetMail).send(anyString(), anyString(), any());
        try (var guest = new TestHttpSession(port, json)) {
            assertThat(guest.request("POST", "/auth/password-reset/request", Map.of("email", EMAIL), guest.csrf()).statusCode()).isEqualTo(200);
            assertThat(guest.request("POST", "/auth/password-reset/confirm", Map.of("token", delivered.getFirst(), "newPassword", "Reset-password-2026!"), guest.csrf()).statusCode()).isEqualTo(204);
        }
        assertThat(send("GET", "/users/me", third, null, null).statusCode()).isEqualTo(401);
        assertThat(send("GET", "/users/me", fourth, null, null).statusCode()).isEqualTo(401);
    }

    @Test void productionCookieAttributesAreIndependentOfInternalHttpAndCleanupNeedsNoScheduler() throws Exception {
        var full = login(true);
        var secure = new PersistentRememberMeServices(details, tokens, cleanup, clock, true);
        var request = new MockHttpServletRequest();
        request.setCookies(new Cookie("SP_REMEMBER", full.split("=", 2)[1]));
        var response = new MockHttpServletResponse();
        assertThat(secure.autoLogin(request, response)).isNotNull();
        assertThat(response.getHeader("Set-Cookie")).contains("Secure", "HttpOnly", "SameSite=Lax", "Path=/api").doesNotContain("Domain=");
        when(clock.instant()).thenReturn(NOW.plus(Duration.ofDays(31)));
        cleanup.ifDue();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM persistent_logins", Integer.class)).isZero();
    }
}

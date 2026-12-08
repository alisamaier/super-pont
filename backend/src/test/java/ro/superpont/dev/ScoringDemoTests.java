package ro.superpont.dev;

import static org.assertj.core.api.Assertions.*;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import ro.superpont.TestHttpSession;
import ro.superpont.auth.service.VerificationEmailSender;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:scoring_demo;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "app.demo.scoring-enabled=true"
})
@ActiveProfiles({"dev", "test"})
class ScoringDemoTests {
    @Autowired ScoringDemo demo;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @LocalServerPort int port;
    @MockitoBean VerificationEmailSender mail;

    @Test void seedsIdempotentlyAndUsesRealApiScoringWithoutChangingOtherAccountsOrSuperliga() throws Exception {
        var existingId = UUID.randomUUID();
        jdbc.update("INSERT INTO users (id,display_name,email,password_hash,role,created_at,email_verified) VALUES (?,'Unchanged account','unchanged@demo.example.test','unchanged-hash','ADMIN',CURRENT_TIMESTAMP,TRUE)", existingId);
        try {
            var before = jdbc.queryForMap("SELECT * FROM users WHERE id = ?", existingId);
            int count = jdbc.queryForObject("SELECT COUNT(*) FROM predictions", Integer.class);
            demo.run(new DefaultApplicationArguments());
            demo.run(new DefaultApplicationArguments());
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM predictions", Integer.class)).isEqualTo(count);
            assertThat(jdbc.queryForMap("SELECT * FROM users WHERE id = ?", existingId)).isEqualTo(before);
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM football_matches WHERE season_id = ?", Integer.class, ScoringDemo.id(4))).isEqualTo(10);
            assertThat(jdbc.queryForObject("SELECT kickoff > CURRENT_TIMESTAMP FROM football_matches WHERE id = ?", Boolean.class, ScoringDemo.id(208))).isTrue();
            try (var owner = new TestHttpSession(port, json); var viewer = new TestHttpSession(port, json)) {
                assertThat(owner.request("POST", "/auth/login", Map.of("email", ScoringDemo.EMAIL, "password", ScoringDemo.PASSWORD), owner.csrf()).statusCode()).isEqualTo(200);
                JsonNode own = get(owner, "/predictions/me").get("items");
                int[] totals = {10,9,8,6,5,4,3,0};
                int[] outcomes = {5,5,5,5,5,0,0,0};
                int[] precision = {5,4,3,1,0,4,3,0};
                String[] categories = {"EXACT_SCORE","CORRECT_RESULT","CORRECT_RESULT","CORRECT_RESULT","CORRECT_RESULT","PRECISION_BONUS","PRECISION_BONUS","ZERO"};
                for (int i = 0; i < totals.length; i++) {
                    var result = item(own, ScoringDemo.id(200+i)).get("result");
                    assertThat(result.get("points").asInt()).isEqualTo(totals[i]);
                    assertThat(result.get("outcomePoints").asInt()).isEqualTo(outcomes[i]);
                    assertThat(result.get("accuracyBonus").asInt()).isEqualTo(precision[i]);
                    assertThat(result.get("category").asText()).isEqualTo(categories[i]);
                }
                assertThat(item(own, ScoringDemo.id(208)).get("result").isNull()).isTrue();
                assertThat(own.size()).isEqualTo(9);
                var superliga = get(owner, "/leaderboard/superliga?size=100");
                assertThat(superliga.get("totalElements").asInt()).isEqualTo(jdbc.queryForObject("SELECT COUNT(*) FROM users", Integer.class) - 1);
                for (var row : superliga.get("items")) assertThat(row.get("userId").asText()).isNotEqualTo(ScoringDemo.id(1).toString());
                // A separate ordinary local account sees the future prediction hidden, including its evaluation.
                jdbc.update("UPDATE users SET password_hash = (SELECT password_hash FROM users WHERE id = ?) WHERE id = ?", ScoringDemo.id(1), existingId);
                assertThat(viewer.request("POST", "/auth/login", Map.of("email", "unchanged@demo.example.test", "password", ScoringDemo.PASSWORD), viewer.csrf()).statusCode()).isEqualTo(200);
                String path = "/leaderboard/users/" + ScoringDemo.id(1) + "/predictions?competitionId=" + ScoringDemo.id(3) + "&seasonId=" + ScoringDemo.id(4);
                var publicView = get(viewer, path);
                assertThat(publicView.get("totalPoints").asInt()).isEqualTo(45);
                var hidden = item(publicView.get("predictions").get("items"), ScoringDemo.id(208));
                assertThat(hidden.get("visibility").asText()).isEqualTo("HIDDEN");
                assertThat(hidden.has("predictedScore")).isFalse();
                assertThat(hidden.get("result").isNull()).isTrue();
                assertThat(owner.request("PUT", "/matches/" + ScoringDemo.id(200) + "/prediction", Map.of("homeScore",9,"awayScore",9), owner.csrf()).statusCode()).isEqualTo(409);
            }
        } finally { jdbc.update("DELETE FROM users WHERE id = ?", existingId); }
    }

    @ParameterizedTest
    @ValueSource(strings = {"jdbc:postgresql://ep-example.neon.tech/db", "jdbc:postgresql://db/superpont", "jdbc:h2:tcp://remote/test", "jdbc:postgresql://127.0.0.1/db?PGHOST=remote", "jdbc:postgresql://localhost,remote/db"})
    void rejectsNonlocalOrAmbiguousDatabaseUrls(String url) {
        assertThatThrownBy(() -> ScoringDemo.requireLocalDatabase(url)).isInstanceOf(IllegalStateException.class);
    }

    private JsonNode get(TestHttpSession session, String path) throws Exception {
        var response = session.request("GET", path, null, null);
        assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
        return json.readTree(response.body());
    }
    private JsonNode item(JsonNode items, UUID id) {
        for (var item : items) if (item.get("matchId").asText().equals(id.toString())) return item;
        throw new AssertionError("Missing match " + id);
    }
}

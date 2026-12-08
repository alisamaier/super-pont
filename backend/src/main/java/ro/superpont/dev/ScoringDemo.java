package ro.superpont.dev;

import java.net.URI;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Opt-in local fixtures. Points are NOT seeded: normal prediction reads evaluate them. */
@Component
@Profile("dev & !prod")
@ConditionalOnProperty(name = "app.demo.scoring-enabled", havingValue = "true")
public class ScoringDemo implements ApplicationRunner {
    public static final String EMAIL = "punctaj@demo.example.test";
    public static final String PASSWORD = "DemoPunctaj2026!";
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final Clock clock;
    private final String databaseUrl;

    public ScoringDemo(JdbcTemplate jdbc, PasswordEncoder passwords, Clock clock,
                       @Value("${spring.datasource.url}") String databaseUrl) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.clock = clock;
        this.databaseUrl = databaseUrl;
    }

    public static UUID id(int value) {
        return UUID.fromString("d3000000-0000-0000-0000-%012d".formatted(value));
    }

    static void requireLocalDatabase(String url) {
        // Intentionally excludes remote hosts (including Neon), H2 TCP and JDBC multi-host URLs.
        if (url.matches("jdbc:h2:mem:[A-Za-z0-9_]+(;MODE=PostgreSQL)?(;DB_CLOSE_DELAY=-1)?")) return;
        try {
            if (url.startsWith("jdbc:postgresql://")) {
                var uri = URI.create(url.substring(5));
                if (uri.getUserInfo() == null && uri.getQuery() == null && uri.getFragment() == null &&
                        uri.getHost() != null && Set.of("localhost", "127.0.0.1", "[::1]").contains(uri.getHost())) return;
            }
        } catch (IllegalArgumentException ignored) { /* Fail closed before any demo write. */ }
        throw new IllegalStateException("Scoring demo requires a loopback PostgreSQL URL or isolated in-memory test database");
    }

    @Override
    @Transactional
    public void run(ApplicationArguments arguments) {
        requireLocalDatabase(databaseUrl);
        var now = OffsetDateTime.ofInstant(clock.instant(), ZoneOffset.UTC);
        if (!exists("users", 1)) {
            // A conflicting email/name fails the transaction; never reuse or alter another account.
            jdbc.update("""
                INSERT INTO users (id, display_name, email, password_hash, role, created_at,
                                   email_verified, hide_predictions_until_kickoff)
                VALUES (?, 'Demo punctaj', ?, ?, 'USER', ?, TRUE, TRUE)
                """, id(1), EMAIL, passwords.encode(PASSWORD), now);
        } else if (!EMAIL.equals(jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, id(1)))) {
            throw new IllegalStateException("Scoring demo account ID collision");
        }
        if (!exists("countries", 2)) jdbc.update("INSERT INTO countries (id,name,iso_code) VALUES (?, 'Demo local punctaj', 'XD')", id(2));
        if (!exists("competitions", 3)) jdbc.update("INSERT INTO competitions (id,country_id,code,name) VALUES (?,?,'DEMO-PUNCTAJ','Demo punctaj')", id(3), id(2));
        if (!exists("seasons", 4)) jdbc.update("INSERT INTO seasons (id,competition_id,name,start_date,end_date) VALUES (?,?,'Exemple de punctaj',?,?)", id(4), id(3), now.minusDays(30).toLocalDate(), now.plusYears(1).toLocalDate());
        // Refresh only this demo season's dates and the future fixture. Existing predictions remain untouched.
        jdbc.update("UPDATE seasons SET start_date = LEAST(start_date, ?), end_date = GREATEST(end_date, ?) WHERE id = ?",
                now.minusDays(30).toLocalDate(), now.plusYears(1).toLocalDate(), id(4));
        if (jdbc.queryForObject("SELECT COUNT(*) FROM leaderboard_account_scopes WHERE user_id = ? AND season_id = ?", Integer.class, id(1), id(4)) == 0)
            jdbc.update("INSERT INTO leaderboard_account_scopes VALUES (?,?)", id(1), id(4));
        if (!exists("competition_phases", 5)) jdbc.update("""
            INSERT INTO competition_phases (id,season_id,code,name,format,position,win_points,draw_points,loss_points)
            VALUES (?,?,'EXEMPLE','Exemple de punctaj','LEAGUE',1,3,1,0)
            """, id(5), id(4));
        if (!exists("rounds", 6)) jdbc.update("INSERT INTO rounds (id,season_id,phase_id,round_number,name) VALUES (?,?,?,1,'Etapa demo punctaj')", id(6), id(4), id(5));

        int[][] cases = {{2,1,2,1}, {5,0,4,0}, {1,1,0,0}, {5,0,1,0}, {6,0,1,0}, {1,0,0,0}, {1,0,0,1}, {5,0,0,5}, {0,0,2,1}, {3,2,-1,-1}};
        String[] names = {"Scor exact", "Rezultat și precizie 4", "Egal corect", "Rezultat și precizie 1", "Rezultat fără bonus", "Bonus de precizie 4", "Bonus de precizie 3", "Zero puncte", "Meci viitor", "Fără pronostic"};
        for (int i = 0; i < cases.length; i++) {
            for (int team = 0; team < 2; team++) {
                int teamId = 100 + i * 2 + team;
                if (!exists("teams", teamId)) jdbc.update("INSERT INTO teams (id,country_id,name,short_name) VALUES (?,?,?,?)",
                        id(teamId), id(2), names[i] + (team == 0 ? " · Gazde" : " · Oaspeți"), team == 0 ? "Gazde" : "Oaspeți");
                if (jdbc.queryForObject("SELECT COUNT(*) FROM season_teams WHERE season_id = ? AND team_id = ?", Integer.class, id(4), id(teamId)) == 0)
                    jdbc.update("INSERT INTO season_teams VALUES (?,?)", id(4), id(teamId));
            }
            var kickoff = i == 8 ? now.plusDays(7) : now.minusDays(12 - i);
            if (!exists("football_matches", 200 + i)) jdbc.update("""
                INSERT INTO football_matches (id,season_id,round_id,home_team_id,away_team_id,kickoff,venue,status,home_score,away_score)
                VALUES (?,?,?,?,?,?,'Stadion demo local',?,?,?)
                """, id(200+i), id(4), id(6), id(100+i*2), id(101+i*2), kickoff,
                    i == 8 ? "SCHEDULED" : "FINISHED", i == 8 ? null : cases[i][0], i == 8 ? null : cases[i][1]);
            if (i == 8) jdbc.update("UPDATE football_matches SET kickoff = ? WHERE id = ? AND status = 'SCHEDULED'", kickoff, id(208));
            if (cases[i][2] >= 0 && jdbc.queryForObject("SELECT COUNT(*) FROM predictions WHERE user_id = ? AND match_id = ?", Integer.class, id(1), id(200+i)) == 0) {
                jdbc.update("INSERT INTO predictions (id,user_id,match_id,home_score,away_score,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
                        id(300+i), id(1), id(200+i), cases[i][2], cases[i][3], kickoff.minusDays(1), kickoff.minusDays(1));
            }
        }
    }

    private boolean exists(String table, int value) {
        // Table names are compile-time constants above, never user input.
        return jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE id = ?", Integer.class, id(value)) > 0;
    }
}

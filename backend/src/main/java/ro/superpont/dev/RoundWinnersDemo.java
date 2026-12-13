package ro.superpont.dev;

import java.time.*;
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

/** Local, opt-in examples. Winners and points are evaluated by normal leaderboard reads. */
@Component
@Profile("dev & !prod")
@ConditionalOnProperty(name = "app.demo.round-winners-enabled", havingValue = "true")
public class RoundWinnersDemo implements ApplicationRunner {
    public static final String PASSWORD = "DemoTrofee2026!";
    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwords;
    private final Clock clock;
    private final String databaseUrl;

    public RoundWinnersDemo(JdbcTemplate jdbc, PasswordEncoder passwords, Clock clock,
            @Value("${spring.datasource.url}") String databaseUrl) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.clock = clock;
        this.databaseUrl = databaseUrl;
    }

    public static UUID id(int value) {
        return UUID.fromString("d4000000-0000-0000-0000-%012d".formatted(value));
    }

    @Override
    @Transactional
    public void run(ApplicationArguments arguments) {
        ScoringDemo.requireLocalDatabase(databaseUrl);
        var now = clock.instant().atOffset(ZoneOffset.UTC);
        insert("countries", 2, "INSERT INTO countries (id,name,iso_code) VALUES (?,'Demo local trofee','XT')");
        insert("competitions", 3, "INSERT INTO competitions (id,country_id,code,name) VALUES (?,?,'DEMO-TROFEE','Demo trofee')", id(2));
        if (!"DEMO-TROFEE".equals(jdbc.queryForObject("SELECT code FROM competitions WHERE id=?", String.class, id(3))))
            throw new IllegalStateException("Round winners demo competition ID collision");
        insert("seasons", 4, "INSERT INTO seasons (id,competition_id,name,start_date,end_date) VALUES (?,?,'Exemple trofee',?,?)",
                id(3), now.minusYears(1).toLocalDate(), now.plusYears(1).toLocalDate());
        jdbc.update("UPDATE seasons SET start_date=LEAST(start_date,?), end_date=GREATEST(end_date,?) WHERE id=? AND competition_id=?",
                now.minusYears(1).toLocalDate(), now.plusYears(1).toLocalDate(), id(4), id(3));
        for (int i = 0; i < 2; i++) insert("competition_phases", 5+i, """
                INSERT INTO competition_phases (id,season_id,code,name,format,position,win_points,draw_points,loss_points)
                VALUES (?,?,?,?, 'LEAGUE',?,3,1,0)
                """, id(4), i == 0 ? "REGULAR" : "PLAYOFF", i == 0 ? "Sezon regulat" : "Play-off", i+1);
        String[] people = {"Ana", "Bogdan", "Clara", "Dan"};
        for (int i = 0; i < people.length; i++) {
            String email = people[i].toLowerCase(java.util.Locale.ROOT) + "@trofee.example.test";
            insert("users", 100+i, """
                    INSERT INTO users (id,display_name,email,password_hash,role,created_at,email_verified)
                    VALUES (?,?,?,?,'USER',?,TRUE)
                    """, "Demo trofee " + people[i], email, passwords.encode(PASSWORD), now);
            if (!email.equals(jdbc.queryForObject("SELECT email FROM users WHERE id=?", String.class, id(100+i))))
                throw new IllegalStateException("Round winners demo account ID collision");
            if (jdbc.queryForObject("SELECT COUNT(*) FROM leaderboard_account_scopes WHERE user_id=? AND season_id=?", Integer.class, id(100+i), id(4)) == 0)
                jdbc.update("INSERT INTO leaderboard_account_scopes VALUES (?,?)", id(100+i), id(4));
        }
        int[] numbers = {16,19,19,20,21,22};
        for (int i = 0; i < numbers.length; i++) insert("rounds", 50+i,
                "INSERT INTO rounds (id,season_id,phase_id,round_number,name) VALUES (?,?,?,?,?)",
                id(4), id(i == 2 ? 6 : 5), numbers[i], "Etapa " + numbers[i]);
        // Single winner (16), tie (19), another phase (19), unfinished (20), cancelled-only (21), no predictions (22).
        int[] round = {50,51,52,53,53,54,55};
        String[] status = {"FINISHED","FINISHED","FINISHED","FINISHED","POSTPONED","CANCELLED","FINISHED"};
        int[][] finals = {{2,1},{1,0},{0,2},{3,0},{0,0},{0,0},{1,1}};
        int[][] predictions = {{2,1,0,0,0,0,0,0}, {1,0,1,0,0,0,0,0}, {0,0,0,0,0,2,0,0}, {0,0,0,0,0,0,3,0}, {0,0,0,0,0,0,1,0}};
        for (int i = 0; i < round.length; i++) {
            for (int side = 0; side < 2; side++) {
                int team = 200+i*2+side;
                insert("teams", team, "INSERT INTO teams (id,country_id,name,short_name) VALUES (?,?,?,?)",
                        id(2), "Trofee " + (side == 0 ? "Gazde " : "Oaspeți ") + (i+1), side == 0 ? "Gazde" : "Oaspeți");
                if (jdbc.queryForObject("SELECT COUNT(*) FROM season_teams WHERE season_id=? AND team_id=?", Integer.class, id(4), id(team)) == 0)
                    jdbc.update("INSERT INTO season_teams VALUES (?,?)", id(4), id(team));
            }
            var kickoff = now.minusDays(10-i);
            boolean finished = status[i].equals("FINISHED");
            insert("football_matches", 500+i, """
                    INSERT INTO football_matches (id,season_id,round_id,home_team_id,away_team_id,kickoff,status,home_score,away_score)
                    VALUES (?,?,?,?,?,?,?,?,?)
                    """, id(4), id(round[i]), id(200+i*2), id(201+i*2), kickoff, status[i], finished ? finals[i][0] : null, finished ? finals[i][1] : null);
            if (i < predictions.length) for (int user = 0; user < people.length; user++) {
                if (jdbc.queryForObject("SELECT COUNT(*) FROM predictions WHERE user_id=? AND match_id=?", Integer.class, id(100+user), id(500+i)) == 0)
                    insert("predictions", 700+i*10+user, "INSERT INTO predictions (id,user_id,match_id,home_score,away_score,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
                            id(100+user), id(500+i), predictions[i][user*2], predictions[i][user*2+1], kickoff.minusDays(1), kickoff.minusDays(1));
            }
        }
    }

    private void insert(String table, int value, String sql, Object... values) {
        if (jdbc.queryForObject("SELECT COUNT(*) FROM " + table + " WHERE id=?", Integer.class, id(value)) > 0) return;
        Object[] arguments = new Object[values.length+1];
        arguments[0] = id(value);
        System.arraycopy(values, 0, arguments, 1, values.length);
        jdbc.update(sql, arguments);
    }
}

package ro.superpont.dev;

import static org.assertj.core.api.Assertions.*;
import static ro.superpont.dev.RoundWinnersDemo.id;

import java.util.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import ro.superpont.TestHttpSession;
import ro.superpont.auth.security.AuthRateLimiter;
import ro.superpont.auth.service.VerificationEmailSender;
import ro.superpont.football.match.dto.ResultRequest;
import ro.superpont.football.match.model.MatchStatus;
import ro.superpont.football.match.service.MatchService;
import ro.superpont.football.prediction.dto.LeaderboardRow;
import ro.superpont.football.prediction.service.LeaderboardService;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:round_winners;MODE=PostgreSQL;DB_CLOSE_DELAY=-1",
    "spring.datasource.username=sa", "spring.datasource.password=",
    "app.demo.round-winners-enabled=true"
})
@ActiveProfiles({"dev", "test"})
class RoundWinnersDemoTests {
    @Autowired RoundWinnersDemo demo;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired LeaderboardService leaderboard;
    @Autowired MatchService matches;
    @LocalServerPort int port;
    @MockitoBean AuthRateLimiter limits;
    @MockitoBean VerificationEmailSender mail;

    @BeforeEach void resetDemoResults() {
        int[][] scores = {{2,1},{1,0},{0,2},{3,0},{0,0},{0,0},{1,1}};
        String[] statuses = {"FINISHED","FINISHED","FINISHED","FINISHED","POSTPONED","CANCELLED","FINISHED"};
        for (int i = 0; i < statuses.length; i++) jdbc.update(
                "UPDATE football_matches SET status=?,home_score=?,away_score=? WHERE id=?",
                statuses[i], statuses[i].equals("FINISHED") ? scores[i][0] : null,
                statuses[i].equals("FINISHED") ? scores[i][1] : null, id(500+i));
    }

    List<LeaderboardRow> standings() { return leaderboard.selectedSeason(id(3), id(4), 0, 100).items(); }
    LeaderboardRow row(int user) { return standings().stream().filter(row -> row.userId().equals(id(user))).findFirst().orElseThrow(); }
    Set<UUID> wins(int user) { return row(user).wonRounds().stream().map(win -> win.roundId()).collect(java.util.stream.Collectors.toSet()); }

    @Test void exposesSingleTiedMultipleAndUnfinishedExamplesWithStableIdentities() throws Exception {
        assertThat(wins(100)).containsExactlyInAnyOrder(id(50), id(51));
        assertThat(wins(101)).containsExactly(id(51));
        assertThat(wins(102)).containsExactly(id(52));
        assertThat(wins(103)).isEmpty();
        assertThat(row(100).wonRounds()).extracting(win -> win.roundNumber()).containsExactly(16, 19);
        assertThat(row(100).wonRounds().get(0).phaseRequired()).isFalse();
        assertThat(row(100).wonRounds().get(1).phaseRequired()).isTrue();
        assertThat(row(102).wonRounds().get(0).phaseName()).isEqualTo("Play-off");
        assertThat(row(100).wonRounds()).allSatisfy(win -> {
            assertThat(win.competitionId()).isEqualTo(id(3));
            assertThat(win.seasonId()).isEqualTo(id(4));
        });
        // The API associates the same metadata with the user's UUID, not their displayed name or page position.
        try (var session = new TestHttpSession(port, json)) {
            assertThat(session.request("POST", "/auth/login", Map.of("email", "ana@trofee.example.test", "password", RoundWinnersDemo.PASSWORD), session.csrf()).statusCode()).isEqualTo(200);
            String path = "/leaderboard?competitionId=" + id(3) + "&seasonId=" + id(4) + "&size=1";
            for (int page = 0; page < 4; page++) {
                var response = session.request("GET", path + "&page=" + page, null, null);
                assertThat(response.statusCode()).as(response.body()).isEqualTo(200);
                var items = json.readTree(response.body()).get("items");
                var user = UUID.fromString(items.get(0).get("userId").asText());
                assertThat(items.get(0).get("wonRounds").size()).isEqualTo(standings().stream()
                        .filter(row -> row.userId().equals(user)).findFirst().orElseThrow().wonRounds().size());
            }
        }
    }

    @Test void recalculatesAndReassignsAfterTheNormalResultUpdateAndWithdrawsReopenedRounds() {
        var oldRank = row(100).rank();
        matches.updateResult(id(500), new ResultRequest(MatchStatus.FINISHED, 0, 0));
        assertThat(wins(100)).containsExactly(id(51));
        for (int user : new int[] {101,102,103}) assertThat(wins(user)).contains(id(50));
        matches.updateResult(id(500), new ResultRequest(MatchStatus.FINISHED, 0, 0));
        assertThat(row(101).wonRounds().stream().filter(win -> win.roundId().equals(id(50))).count()).isEqualTo(1);
        matches.updateResult(id(500), new ResultRequest(MatchStatus.POSTPONED, null, null));
        for (int user = 100; user <= 103; user++) assertThat(wins(user)).doesNotContain(id(50));
        matches.updateResult(id(500), new ResultRequest(MatchStatus.FINISHED, 2, 1));
        assertThat(wins(100)).contains(id(50));
        assertThat(row(100).rank()).isEqualTo(oldRank);
    }

    @Test void postponedBlocksButCancelledIsExcludedAndZeroPointWinnersAreAllowed() {
        assertThat(wins(103)).doesNotContain(id(53));
        matches.updateResult(id(504), new ResultRequest(MatchStatus.CANCELLED, null, null));
        assertThat(wins(103)).contains(id(53));
        for (int user = 100; user <= 103; user++) assertThat(wins(user)).doesNotContain(id(54), id(55));
        // All four predictions for this match earn zero; there is no extra threshold or tie-break.
        matches.updateResult(id(500), new ResultRequest(MatchStatus.FINISHED, 98, 99));
        for (int user = 100; user <= 103; user++) assertThat(wins(user)).contains(id(50));
        matches.updateResult(id(501), new ResultRequest(MatchStatus.LIVE, 1, 0));
        assertThat(wins(100)).doesNotContain(id(51));
        assertThat(wins(101)).doesNotContain(id(51));
    }

    @Test void repeatedInitializationKeepsFixturesPredictionsAndUnrelatedAccountsUntouched() {
        var users = jdbc.queryForList("SELECT id,display_name,password_hash FROM users ORDER BY id");
        var predictions = jdbc.queryForList("SELECT * FROM predictions ORDER BY id");
        var results = jdbc.queryForList("SELECT id,status,home_score,away_score FROM football_matches ORDER BY id");
        var before = standings();
        demo.run(new DefaultApplicationArguments());
        demo.run(new DefaultApplicationArguments());
        assertThat(standings()).isEqualTo(before);
        assertThat(jdbc.queryForList("SELECT * FROM predictions ORDER BY id")).isEqualTo(predictions);
        assertThat(jdbc.queryForList("SELECT id,display_name,password_hash FROM users ORDER BY id")).isEqualTo(users);
        assertThat(jdbc.queryForList("SELECT id,status,home_score,away_score FROM football_matches ORDER BY id")).isEqualTo(results);
        assertThat(leaderboard.currentSuperLiga(0,100).items()).noneSatisfy(row -> assertThat(row.userId().toString()).startsWith("d4000000"));
    }

    @Test @Transactional void isolatesCompetitionSeasonAndPhaseAndNeverTurnsPageLeadersIntoRoundWinners() {
        // A separate competition and an old season of the demo competition have independent winners.
        for (int i = 0; i < 2; i++) {
            UUID competition = i == 0 ? id(900) : id(3);
            UUID season = id(910+i), phase = id(920+i), round = id(930+i), match = id(940+i);
            if (i == 0) jdbc.update("INSERT INTO competitions (id,country_id,code,name) VALUES (?,?,'OTHER','Other demo')", competition, id(2));
            jdbc.update("INSERT INTO seasons (id,competition_id,name,start_date,end_date) VALUES (?,?,'Old test',DATE '2020-07-01',DATE '2021-06-30')", season, competition);
            jdbc.update("INSERT INTO competition_phases (id,season_id,code,name,format,position,win_points,draw_points,loss_points) VALUES (?,?,'REGULAR','Other phase','LEAGUE',1,3,1,0)", phase, season);
            jdbc.update("INSERT INTO rounds (id,season_id,phase_id,round_number,name) VALUES (?,?,?,19,'Other 19')", round, season, phase);
            jdbc.update("INSERT INTO season_teams VALUES (?,?),(?,?)", season, id(200), season, id(201));
            jdbc.update("INSERT INTO football_matches (id,season_id,round_id,home_team_id,away_team_id,kickoff,status,home_score,away_score) VALUES (?,?,?,?,?,TIMESTAMP WITH TIME ZONE '2021-01-01 12:00:00Z','FINISHED',2,1)", match, season, round, id(200), id(201));
            jdbc.update("INSERT INTO leaderboard_account_scopes VALUES (?,?)", id(103), season);
            jdbc.update("INSERT INTO predictions (id,user_id,match_id,home_score,away_score,created_at,updated_at) VALUES (?,?,?,2,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", id(950+i), id(103), match);
            var other = leaderboard.selectedSeason(competition, season, 0, 100).items().stream().filter(row -> row.userId().equals(id(103))).findFirst().orElseThrow();
            assertThat(other.wonRounds()).hasSize(1);
            assertThat(other.wonRounds().get(0).roundId()).isEqualTo(round);
            assertThat(other.wonRounds().get(0).phaseId()).isEqualTo(phase);
            assertThat(other.wonRounds().get(0).competitionId()).isEqualTo(competition);
        }
        assertThat(wins(103)).isEmpty();
        var all = standings();
        for (int page = 0; page < all.size(); page++) {
            var paginated = leaderboard.selectedSeason(id(3), id(4), page, 1).items().get(0);
            assertThat(paginated).isEqualTo(all.get(page));
        }
    }
}

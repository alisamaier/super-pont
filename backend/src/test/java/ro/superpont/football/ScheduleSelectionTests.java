package ro.superpont.football;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.when;

import jakarta.persistence.EntityManager;
import java.time.*;
import java.util.UUID;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.annotation.Transactional;
import ro.superpont.common.DomainException;
import ro.superpont.football.competition.model.Competition;
import ro.superpont.football.competition.service.ScheduleSelectionService;
import ro.superpont.football.country.model.Country;
import ro.superpont.football.match.model.*;
import ro.superpont.football.phase.model.*;
import ro.superpont.football.round.model.Round;
import ro.superpont.football.season.model.Season;
import ro.superpont.football.team.model.Team;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:schedule-selection;MODE=PostgreSQL;DB_CLOSE_DELAY=-1")
@ActiveProfiles("test")
@Transactional
class ScheduleSelectionTests {
    static final Instant NOW = Instant.parse("2026-12-13T20:00:00Z");
    @Autowired EntityManager em;
    @Autowired ScheduleSelectionService service;
    @MockitoBean Clock clock;
    Competition competition;
    Season season;
    Round past, next, other;
    Team home, away;
    int fixtureNumber;

    <T> T save(T entity) { em.persist(entity); return entity; }

    @BeforeEach
    void setUp() {
        when(clock.instant()).thenReturn(NOW);
        var country = save(new Country("Test", "ZZ"));
        competition = save(new Competition(country, "TEST", "Test"));
        season = save(new Season(competition, "2026/27", LocalDate.parse("2026-07-01"), LocalDate.parse("2027-06-30")));
        home = save(new Team(country, "Home", "H"));
        away = save(new Team(country, "Away", "A"));
        season.addTeam(home);
        season.addTeam(away);
        var phase = save(new CompetitionPhase(season, "REGULAR", "Regular", PhaseFormat.LEAGUE, 1, 3, 1, 0));
        other = save(new Round(phase, 3, "Other"));
        next = save(new Round(phase, 19, "Next"));
        past = save(new Round(phase, 18, "Past"));
        em.flush();
    }

    Match match(Round round, String kickoff, MatchStatus status) {
        var fixtureHome = save(new Team(home.getCountry(), "Home " + ++fixtureNumber, "H"));
        season.addTeam(fixtureHome);
        em.flush();
        return save(new Match(round, fixtureHome, away, OffsetDateTime.parse(kickoff), null, status,
                status == MatchStatus.FINISHED ? 1 : null, status == MatchStatus.FINISHED ? 0 : null));
    }

    UUID selected() { em.flush(); return service.select(competition.getId()).roundId(); }

    @Test
    void selectsTheNearestFutureKickoffAcrossTheWholeSeasonBeyondOneHundredMatches() {
        for (int i = 0; i < 105; i++) match(past, NOW.minusSeconds(10000 + i).atOffset(ZoneOffset.UTC).toString(), MatchStatus.FINISHED);
        match(other, "2026-12-16T18:00:00Z", MatchStatus.SCHEDULED);
        match(next, "2026-12-14T18:00:00Z", MatchStatus.SCHEDULED);
        assertThat(selected()).isEqualTo(next.getId());
        assertThat(service.select(competition.getId()).serverTime()).isEqualTo(NOW);
    }

    @Test
    void retainsAPartlyFinishedRoundWhenItsRemainingMatchIsNearest() {
        match(past, "2026-12-12T18:00:00Z", MatchStatus.FINISHED);
        match(past, "2026-12-14T18:00:00Z", MatchStatus.SCHEDULED);
        match(next, "2026-12-15T18:00:00Z", MatchStatus.SCHEDULED);
        assertThat(selected()).isEqualTo(past.getId());
    }

    @Test
    void usesTheUpdatedConfirmedDateRatherThanRoundNumberOrPreviousKickoff() {
        var postponed = match(past, "2026-12-12T18:00:00Z", MatchStatus.POSTPONED);
        postponed.updateImportedSchedule(past, home, away, OffsetDateTime.parse("2026-12-16T18:00:00Z"), null, NOW);
        postponed.updateResult(MatchStatus.SCHEDULED, null, null);
        match(next, "2026-12-15T18:00:00Z", MatchStatus.SCHEDULED);
        assertThat(selected()).isEqualTo(next.getId());
        postponed.updateImportedSchedule(past, home, away, OffsetDateTime.parse("2026-12-14T18:00:00Z"), null, NOW);
        assertThat(selected()).isEqualTo(past.getId());
    }

    @Test
    void excludesCancelledPostponedFinishedAndUnconfirmedFutureMatches() {
        for (var status : new MatchStatus[] { MatchStatus.CANCELLED, MatchStatus.POSTPONED,
                MatchStatus.FINISHED, MatchStatus.UNKNOWN, MatchStatus.LIVE, MatchStatus.SUSPENDED }) {
            match(past, "2026-12-14T18:00:00Z", status);
        }
        match(next, "2026-12-15T18:00:00Z", MatchStatus.SCHEDULED);
        assertThat(selected()).isEqualTo(next.getId());
    }

    @Test
    void fallsBackToTheLatestStartedMatchIncludingTheExactServerInstant() {
        match(other, "2026-12-12T18:00:00Z", MatchStatus.FINISHED);
        match(past, "2026-12-13T19:00:00Z", MatchStatus.FINISHED);
        match(next, "2026-12-13T22:00:00+02:00", MatchStatus.LIVE);
        match(other, "2026-12-16T18:00:00Z", MatchStatus.CANCELLED);
        assertThat(selected()).isEqualTo(next.getId());
    }

    @Test
    void comparesInstantsWithOffsetsAndRequiresAStrictlyFutureKickoff() {
        match(past, "2026-12-13T22:00:00+02:00", MatchStatus.SCHEDULED);
        match(next, "2026-12-13T15:00:01-05:00", MatchStatus.SCHEDULED);
        match(other, "2026-12-14T01:30:00+05:00", MatchStatus.SCHEDULED);
        assertThat(selected()).isEqualTo(next.getId());
    }

    @Test
    void returnsNoRoundForAnEmptySeasonOrOnlyUnconfirmedMatches() {
        assertThat(selected()).isNull();
        match(past, "2026-12-14T18:00:00Z", MatchStatus.POSTPONED);
        match(next, "2026-12-12T18:00:00Z", MatchStatus.CANCELLED);
        assertThat(selected()).isNull();
        assertThat(service.select(competition.getId()).seasonId()).isEqualTo(season.getId());
    }

    @Test
    void isolatesCompetitionsAndUsesTheServerUtcDateForTheCurrentSeason() {
        match(next, "2026-12-14T18:00:00Z", MatchStatus.SCHEDULED);
        var another = save(new Competition(home.getCountry(), "OTHER", "Other"));
        assertThat(service.select(another.getId()).roundId()).isNull();
        assertThat(service.select(another.getId()).seasonId()).isNull();
        when(clock.instant()).thenReturn(Instant.parse("2027-07-01T00:00:00Z"));
        assertThat(service.select(competition.getId()).seasonId()).isNull();
        assertThatThrownBy(() -> service.select(UUID.randomUUID())).isInstanceOf(DomainException.class);
    }
}

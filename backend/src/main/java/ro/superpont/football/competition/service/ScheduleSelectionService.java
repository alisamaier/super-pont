package ro.superpont.football.competition.service;

import static ro.superpont.common.RepositorySupport.require;

import java.time.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ro.superpont.football.competition.dto.ScheduleSelection;
import ro.superpont.football.competition.repository.CompetitionRepository;
import ro.superpont.football.match.model.MatchStatus;
import ro.superpont.football.match.repository.MatchRepository;
import ro.superpont.football.season.repository.SeasonRepository;

@Service
@Transactional(readOnly = true)
public class ScheduleSelectionService {
    private final CompetitionRepository competitions;
    private final SeasonRepository seasons;
    private final MatchRepository matches;
    private final Clock clock;

    public ScheduleSelectionService(CompetitionRepository competitions, SeasonRepository seasons,
            MatchRepository matches, Clock clock) {
        this.competitions = competitions;
        this.seasons = seasons;
        this.matches = matches;
        this.clock = clock;
    }

    public ScheduleSelection select(UUID competitionId) {
        require(competitions, competitionId, "Competition");
        var now = clock.instant();
        var today = LocalDate.ofInstant(now, ZoneOffset.UTC);
        var season = seasons.findFirstByCompetitionIdAndStartDateLessThanEqualAndEndDateGreaterThanEqualOrderByStartDateDescIdAsc(
                competitionId, today, today);
        if (season.isEmpty()) return new ScheduleSelection(competitionId, null, null, now);
        var seasonId = season.get().getId();
        var timestamp = now.atOffset(ZoneOffset.UTC);
        // Query the entire season before limiting to one row, independently of API pagination.
        // POSTPONED retains its last known kickoff until a confirmed SCHEDULED update.
        var match = matches.findFirstBySeasonIdAndStatusAndKickoffGreaterThanOrderByKickoffAscIdAsc(
                seasonId, MatchStatus.SCHEDULED, timestamp)
                .or(() -> matches.findFirstBySeasonIdAndStatusNotInAndKickoffLessThanEqualOrderByKickoffDescIdAsc(
                        seasonId, List.of(MatchStatus.CANCELLED, MatchStatus.POSTPONED, MatchStatus.UNKNOWN), timestamp));
        return new ScheduleSelection(competitionId, seasonId,
                match.map(item -> item.getRound().getId()).orElse(null), now);
    }
}

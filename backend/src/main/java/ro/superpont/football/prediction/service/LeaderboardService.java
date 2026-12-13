package ro.superpont.football.prediction.service;

import static ro.superpont.common.RepositorySupport.page;
import static ro.superpont.common.RepositorySupport.require;

import java.time.Clock;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import ro.superpont.common.DomainException;
import ro.superpont.common.PageView;
import ro.superpont.football.prediction.dto.LeaderboardRow;
import ro.superpont.football.prediction.dto.RoundWin;
import ro.superpont.football.prediction.repository.LeaderboardRepository;
import ro.superpont.football.prediction.repository.PredictionRepository;
import ro.superpont.football.match.repository.MatchRepository;
import ro.superpont.football.round.repository.RoundRepository;
import ro.superpont.football.season.model.Season;
import ro.superpont.football.season.repository.SeasonRepository;

@Service
@Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
public class LeaderboardService {
    private final SeasonRepository seasons;
    private final LeaderboardRepository leaderboard;
    private final Clock clock;
    private final PredictionRepository predictions;
    private final MatchRepository matches;
    private final RoundRepository rounds;

    public LeaderboardService(SeasonRepository seasons, LeaderboardRepository leaderboard, Clock clock,
            PredictionRepository predictions, MatchRepository matches, RoundRepository rounds) {
        this.seasons = seasons;
        this.leaderboard = leaderboard;
        this.clock = clock;
        this.predictions = predictions;
        this.matches = matches;
        this.rounds = rounds;
    }

    public PageView<LeaderboardRow> currentSuperLiga(int pageNumber, int size) {
        var paging = page(pageNumber, size, "id");
        return seasons.findCurrentSuperLiga(clock.instant())
                .map(season -> standings(season, paging)).orElseGet(() -> PageView.of(Page.empty(paging)));
    }

    public PageView<LeaderboardRow> selectedSeason(UUID competitionId, UUID seasonId, int pageNumber, int size) {
        var paging = page(pageNumber, size, "id");
        var season = require(seasons, seasonId, "Season");
        if (!season.getCompetition().getId().equals(competitionId)) throw DomainException.missing("Season");
        return standings(season, paging);
    }

    private PageView<LeaderboardRow> standings(Season season, Pageable paging) {
        var winners = roundWinners(season);
        var rows = leaderboard.findStandings(season.getCompetition().getId(), season.getId(),
                paging.getPageSize(), paging.getOffset()).stream()
                .map(row -> new LeaderboardRow(row.getRank(), UUID.fromString(row.getUserId()), row.getDisplayName(), row.getTotalPoints(),
                        winners.getOrDefault(UUID.fromString(row.getUserId()), List.of())))
                .toList();
        return PageView.of(new PageImpl<>(rows, paging, leaderboard.countEligible(season.getId())));
    }

    // Like points, awards are derived from the current results in this read snapshot.
    // No award rows or cache can survive a correction, repeat sync, or reopened round.
    private Map<UUID, List<RoundWin>> roundWinners(Season season) {
        var completed = new HashSet<>(matches.findCompletedRoundIds(season.getId()));
        if (completed.isEmpty()) return Map.of();
        Map<UUID, Map<UUID, Long>> totals = new HashMap<>();
        try (var evaluated = predictions.streamEvaluatedBySeasonId(season.getId(), season.getCompetition().getId(), null)) {
            evaluated.forEach(prediction -> {
                if (!completed.contains(prediction.getRoundId())) return;
                long points = PredictionScoring.points(prediction.getFinalHome(), prediction.getFinalAway(),
                        prediction.getPredictedHome(), prediction.getPredictedAway());
                totals.computeIfAbsent(prediction.getRoundId(), key -> new HashMap<>())
                        .merge(prediction.getUserId(), points, Long::sum);
            });
        }
        var seasonRounds = rounds.findAllBySeasonId(season.getId());
        var numbers = seasonRounds.stream().collect(Collectors.groupingBy(
                round -> round.getNumber(), Collectors.counting()));
        Map<UUID, List<RoundWin>> winners = new HashMap<>();
        for (var round : seasonRounds) {
            var scores = totals.get(round.getId());
            if (scores == null || scores.isEmpty()) continue;
            long maximum = Collections.max(scores.values());
            var phase = round.getPhase();
            var win = new RoundWin(season.getCompetition().getId(), season.getId(), phase.getId(),
                    phase.getName(), phase.getPosition(), round.getId(), round.getNumber(), numbers.get(round.getNumber()) > 1);
            scores.forEach((userId, points) -> {
                if (points == maximum) winners.computeIfAbsent(userId, key -> new ArrayList<>()).add(win);
            });
        }
        var order = Comparator.comparingInt(RoundWin::roundNumber).thenComparingInt(RoundWin::phasePosition)
                .thenComparing(RoundWin::roundId);
        winners.replaceAll((userId, wins) -> wins.stream().sorted(order).toList());
        return winners;
    }
}

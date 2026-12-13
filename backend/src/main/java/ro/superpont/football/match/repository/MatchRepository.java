package ro.superpont.football.match.repository;

import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import ro.superpont.football.match.model.Match;
import ro.superpont.football.match.model.MatchStatus;

import java.time.OffsetDateTime;
import java.util.*;

public interface MatchRepository extends JpaRepository<Match, UUID> {
    @Query("""
            select distinct m.round.id from Match m
            where m.season.id = :seasonId and m.status <> CANCELLED
              and not exists (
                select pending.id from Match pending
                where pending.round.id = m.round.id and pending.status <> CANCELLED
                  and (pending.status <> FINISHED or pending.homeScore is null or pending.awayScore is null
                       or pending.homeScore < 0 or pending.awayScore < 0)
              )
            """)
    List<UUID> findCompletedRoundIds(UUID seasonId);

    Optional<Match> findFirstBySeasonIdAndStatusAndKickoffGreaterThanOrderByKickoffAscIdAsc(
            UUID seasonId, MatchStatus status, OffsetDateTime now);

    Optional<Match> findFirstBySeasonIdAndStatusNotInAndKickoffLessThanEqualOrderByKickoffDescIdAsc(
            UUID seasonId, Collection<MatchStatus> excluded, OffsetDateTime now);

    Optional<Match> findByProviderAndExternalId(String provider, String externalId);

    @Override
    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    Page<Match> findAll(Pageable pageable);

    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    Page<Match> findBySeasonId(UUID seasonId, Pageable pageable);

    @EntityGraph(attributePaths = {"homeTeam", "awayTeam"})
    Page<Match> findByRoundId(UUID roundId, Pageable pageable);
}

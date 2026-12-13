package ro.superpont.football.round.repository;

import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;

import ro.superpont.football.round.model.Round;

import java.util.*;

public interface RoundRepository extends JpaRepository<Round, UUID> {
    Optional<Round> findByProviderAndPhaseIdAndExternalId(String provider, UUID phaseId, String externalId);

    Page<Round> findBySeasonId(UUID seasonId, Pageable pageable);

    @EntityGraph(attributePaths = "phase")
    List<Round> findAllBySeasonId(UUID seasonId);
}

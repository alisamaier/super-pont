package ro.superpont.football.prediction.dto;

import java.util.UUID;

public record RoundWin(UUID competitionId, UUID seasonId, UUID phaseId, String phaseName,
                       int phasePosition, UUID roundId, int roundNumber, boolean phaseRequired) {}

package ro.superpont.football.competition.dto;

import java.time.Instant;
import java.util.UUID;

public record ScheduleSelection(UUID competitionId, UUID seasonId, UUID roundId, Instant serverTime) {}

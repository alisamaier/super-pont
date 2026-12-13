package ro.superpont.football.prediction.dto;

import java.util.UUID;
import java.util.List;

public record LeaderboardRow(int rank, UUID userId, String displayName, long totalPoints, List<RoundWin> wonRounds) {}

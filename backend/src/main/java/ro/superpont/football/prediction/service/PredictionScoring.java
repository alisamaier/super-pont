package ro.superpont.football.prediction.service;

import ro.superpont.football.match.model.MatchStatus;
import ro.superpont.football.prediction.dto.PredictionView;

final class PredictionScoring {
    private PredictionScoring() {}

    static PredictionView.Result evaluate(
            MatchStatus status, Integer home, Integer away, int predictedHome, int predictedAway) {
        if (status != MatchStatus.FINISHED || home == null || away == null) return null;

        return breakdown(home, away, predictedHome, predictedAway);
    }

    static int points(int home, int away, int predictedHome, int predictedAway) {
        return breakdown(home, away, predictedHome, predictedAway).points();
    }

    private static PredictionView.Result breakdown(int home, int away, int predictedHome, int predictedAway) {
        int outcomePoints = Integer.compare(predictedHome, predictedAway) == Integer.compare(home, away) ? 5 : 0;
        long totalError = Math.abs((long) predictedHome - home) + Math.abs((long) predictedAway - away);
        int accuracyBonus = (int) Math.max(0, 5 - totalError);
        int total = outcomePoints + accuracyBonus;
        var category = home == predictedHome && away == predictedAway ? PredictionView.Category.EXACT_SCORE
                : outcomePoints > 0 ? PredictionView.Category.CORRECT_RESULT
                : accuracyBonus > 0 ? PredictionView.Category.PRECISION_BONUS : PredictionView.Category.ZERO;
        return new PredictionView.Result(home, away, total, outcomePoints, accuracyBonus, category);
    }
}

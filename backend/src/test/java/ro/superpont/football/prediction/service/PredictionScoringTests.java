package ro.superpont.football.prediction.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import ro.superpont.football.match.model.MatchStatus;


class PredictionScoringTests {
    @ParameterizedTest
    @CsvSource({
        "0, 0, 0, 0, 10",
        "0, 0, 1, 1, 8",
        "0, 0, 1, 0, 4",
        "1, 1, 0, 0, 8",
        "1, 0, 2, 0, 9",
        "1, 0, 0, 1, 3",
        "5, 0, 4, 0, 9",
        "5, 0, 3, 0, 8",
        "5, 0, 6, 1, 8",
        "5, 0, 1, 0, 6",
        "5, 0, 4, 4, 0",
        "1, 3, 0, 2, 8",
        "2147483647, 2147483647, 0, 0, 5"
    })
    void calculatesPointsForFinishedMatches(
            int home, int away, int predictedHome, int predictedAway, int points) {
        var result = PredictionScoring.evaluate(MatchStatus.FINISHED, home, away, predictedHome, predictedAway);
        assertThat(result.points()).isEqualTo(points);
        assertThat(result.homeScore()).isEqualTo(home);
        assertThat(result.awayScore()).isEqualTo(away);
        assertThat(result.outcomePoints() + result.accuracyBonus()).isEqualTo(points);
        assertThat(PredictionScoring.points(home, away, predictedHome, predictedAway)).isEqualTo(points);
    }

    @ParameterizedTest
    @CsvSource({"LIVE, 1, 2", "LIVE, , ", "SCHEDULED, , ", "FINISHED, 0, ", "FINISHED, , 0"})
    void waitsForBothFinalScores(MatchStatus status, Integer home, Integer away) {
        assertThat(PredictionScoring.evaluate(status, home, away, 1, 2)).isNull();
    }

    @ParameterizedTest
    @CsvSource({
        "2,1,2,1,5,5,EXACT_SCORE", "5,0,4,0,5,4,CORRECT_RESULT",
        "1,1,0,0,5,3,CORRECT_RESULT", "5,0,1,0,5,1,CORRECT_RESULT",
        "6,0,1,0,5,0,CORRECT_RESULT", "1,0,0,0,0,4,PRECISION_BONUS",
        "1,0,0,1,0,3,PRECISION_BONUS", "5,0,0,5,0,0,ZERO",
        "0,6,0,1,5,0,CORRECT_RESULT", "0,2,0,2,5,5,EXACT_SCORE"
    })
    void categorizesTheBackendBreakdownIncludingDrawsAndAwayWins(
            int home, int away, int predictedHome, int predictedAway, int outcome, int accuracy, String category) {
        var result = PredictionScoring.evaluate(MatchStatus.FINISHED, home, away, predictedHome, predictedAway);
        assertThat(result.outcomePoints()).isEqualTo(outcome);
        assertThat(result.accuracyBonus()).isEqualTo(accuracy);
        assertThat(result.category().name()).isEqualTo(category);
        assertThat(result.points()).isEqualTo(outcome + accuracy);
    }
}

import type { ScoreEvaluation } from "../types";
import { isRecord } from "./page";

export function isScoreEvaluation(value: unknown): value is ScoreEvaluation {
  return isRecord(value) &&
    typeof value.points === "number" && Number.isInteger(value.points) && value.points >= 0 && value.points <= 10 &&
    (value.outcomePoints === 0 || value.outcomePoints === 5) &&
    typeof value.accuracyBonus === "number" && Number.isInteger(value.accuracyBonus) && value.accuracyBonus >= 0 && value.accuracyBonus <= 5 &&
    value.points === value.outcomePoints + value.accuracyBonus &&
    ["EXACT_SCORE", "CORRECT_RESULT", "PRECISION_BONUS", "ZERO"].includes(String(value.category));
}

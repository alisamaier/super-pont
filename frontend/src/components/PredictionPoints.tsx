import { Info } from "lucide-react";
import type { ScoreEvaluation } from "../types";
import { DetailsPopover } from "./DetailsPopover";

const categories = {
  EXACT_SCORE: { label: "Scor exact", tone: "exact" },
  CORRECT_RESULT: { label: "Rezultat corect", tone: "correct" },
  PRECISION_BONUS: { label: "Rezultat greșit", tone: "precision" },
  ZERO: { label: "Rezultat greșit", tone: "zero" },
};
const pointsText = (points: number) => `${points} ${points === 1 ? "punct" : "puncte"}`;

/** Only renders the server's evaluation; never infers points from either score. */
export function PredictionPoints({ result, finished }: { result: ScoreEvaluation | null | undefined; finished: boolean }) {
  if (!finished || !result) return <span className="points-pending">
    {finished ? "Punctaj în curs de calcul" : "Punctaj în așteptare"}
  </span>;
  return <EvaluatedPoints result={result} />;
}

function EvaluatedPoints({ result }: { result: ScoreEvaluation }) {
  const { label, tone } = categories[result.category];
  return <DetailsPopover label={`Detalii punctaj: ${pointsText(result.points)}`}
    triggerClassName={`points-trigger points-${tone}`}
    trigger={<><strong>{pointsText(result.points)}</strong><Info size={14} aria-hidden="true" /></>}>
    <strong>{label}</strong>
    <p>Rezultat: {pointsText(result.outcomePoints)}</p>
    <p>Precizia scorului: {pointsText(result.accuracyBonus)}</p>
  </DetailsPopover>;
}

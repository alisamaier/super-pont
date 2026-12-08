import { Check, ClipboardList } from "lucide-react";
import type { Fixture, SavedPredictions } from "../types";
import { PredictionPoints } from "./PredictionPoints";

export function PredictionSummary({
  saved,
  fixtures,
  roundLabel,
  competitionName,
}: {
  saved: SavedPredictions;
  fixtures: readonly Fixture[];
  roundLabel: string;
  competitionName: string;
}) {
  const count = Object.keys(saved).length;
  return (
    <aside
      className="prediction-sidebar"
      aria-label="Rezumatul pronosticurilor"
    >
      <div className="summary-heading">
        <ClipboardList size={18} />
        <h2>Biletul etapei</h2>
        <span>{roundLabel}</span>
      </div>
      <p className="summary-context">{competitionName}</p>
      <div className="summary-count">
        <strong>{String(count).padStart(2, "0")}</strong>
        <span>
          / {String(fixtures.length).padStart(2, "0")}
          <small>meciuri completate</small>
        </span>
      </div>
      <div
        className="progress-segments"
        role="progressbar"
        aria-label="Pronosticuri salvate"
        aria-valuemin={0}
        aria-valuemax={fixtures.length}
        aria-valuenow={count}
      >
        {fixtures.map((fixture, index) => (
          <span key={fixture.id} className={index < count ? "filled" : ""} />
        ))}
      </div>
      <div className="summary-message">
        {fixtures.length > 0 && count === fixtures.length ? (
          <>
            <Check size={14} /> Bilet complet. Mult succes!
          </>
        ) : (
          "Fiecare meci, o nouă inspirație."
        )}
      </div>
      <p className="device-note">
        <span className="small-dot" />
        Salvare automată · progresul include doar pronosticurile confirmate
      </p>
      <div className="sidebar-saved">
        <div className="section-eyebrow">PRONOSTICURILE TALE</div>
        {count === 0 ? (
          <div className="summary-empty">
            <ClipboardList size={26} strokeWidth={1.3} />
            <span>Niciun pronostic salvat încă</span>
          </div>
        ) : (
          fixtures
            .filter((fixture) => saved[fixture.id])
            .map((fixture) => {
              const { home, away, result } = saved[fixture.id];
              return (
                <div className="saved-line" key={fixture.id}>
                  <span className="saved-match">{fixture.home.shortName} – {fixture.away.shortName}</span>
                  <strong>{home}<span>:</span>{away}</strong>
                  <PredictionPoints result={result} finished={fixture.status === "FINISHED"} />
                </div>
              );
            })
        )}
      </div>
    </aside>
  );
}

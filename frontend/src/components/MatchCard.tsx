import { CalendarClock, Check, CircleDot, CircleHelp, CircleX, Clock3, Flag, LoaderCircle, LockKeyhole, Pause, PencilLine, Trash2, TriangleAlert } from "lucide-react";
import { PredictionPoints } from "./PredictionPoints";
import { validatePrediction } from "../lib/predictions";
import { matchStatusLabels } from "../lib/fixtures";
import type { Fixture, SavedPrediction, ScoreDraft } from "../types";
import { TeamBadge } from "./TeamBadge";
import type { SaveState } from "../hooks/predictionAutosave";

interface Props {
  fixture: Fixture;
  draft: ScoreDraft;
  saved?: SavedPrediction;
  predictionState: "guest" | "loading" | "error" | "ready";
  disabled: boolean;
  locked: boolean;
  actionError?: string;
  showErrors: boolean;
  saveState?: SaveState;
  removing?: boolean;
  onChange: (draft: ScoreDraft) => void;
  onRetry: () => void;
  onRemove: () => void;
}

export function MatchCard({
  fixture,
  draft,
  saved,
  predictionState,
  disabled,
  locked,
  actionError,
  showErrors,
  saveState,
  removing = false,
  onChange,
  onRetry,
  onRemove,
}: Props) {
  const { prediction: parsed, errors } = validatePrediction(draft);
  const homeError = showErrors || draft.home !== "" ? errors.home : null;
  const awayError = showErrors || draft.away !== "" ? errors.away : null;
  const unchanged =
    !!saved && saved.home === parsed?.home && saved.away === parsed?.away;
  const state = saveState ?? (unchanged ? "saved" : draft.home !== "" || draft.away !== "" ? "waiting" : "idle");
  const confirmed = unchanged && state === "saved" && !actionError;
  const finished = fixture.status === "FINISHED";
  // Evaluation is supplied by the server, never calculated from a live score.
  const result = finished ? saved?.result : null;
  const homeScore = result?.home ?? fixture.homeScore;
  const awayScore = result?.away ?? fixture.awayScore;
  const hasScore = (finished || fixture.status === "LIVE") && homeScore !== null && awayScore !== null;
  const StatusIcon = {
    SCHEDULED: CalendarClock,
    LIVE: CircleDot,
    FINISHED: Flag,
    POSTPONED: Clock3,
    CANCELLED: CircleX,
    SUSPENDED: Pause,
    UNKNOWN: CircleHelp,
  }[fixture.status];
  return (
    <article
      className={`match-card${locked ? " is-locked" : confirmed ? " is-saved" : ""}`}
      aria-label={`${fixture.home.name} – ${fixture.away.name}`}
    >
      <div className="match-meta">
        <time dateTime={fixture.kickoff}>
          {fixture.date} <span className="meta-dot">·</span>{" "}
          <strong>{fixture.time}</strong>
        </time>
        <div className="match-header-status">
          <span className={`match-state match-state-${fixture.status.toLowerCase()}`}>
            <StatusIcon size={12} aria-hidden="true" />
            {matchStatusLabels[fixture.status]}
          </span>
          {locked && <span className="prediction-badge closed-state"><LockKeyhole size={11} aria-hidden="true" /> Pronostic închis</span>}
        </div>
      </div>
      {!locked && <div className="prediction-status" aria-live="polite">
        {confirmed ? (
          <span className="prediction-badge saved-state"><Check size={12} aria-hidden="true" /> Salvat</span>
        ) : (
          <span className="prediction-badge open-state"><PencilLine size={12} aria-hidden="true" /> Pronostic deschis</span>
        )}
      </div>}
      <div>
        <div className="match-teams">
          <div className="team">
            <TeamBadge team={fixture.home} />
            <h3>{fixture.home.name}</h3>
            <span>Gazde</span>
          </div>
          {locked ? (
            <div className={`match-score${fixture.status === "LIVE" ? " live-score" : ""}`}>
              {hasScore ? (
                <>
                  <span className="score-caption">{finished ? "Scor final" : "Scor live"}</span>
                  <strong className="official-score">{homeScore}<span>:</span>{awayScore}</strong>
                </>
              ) : (
                <>
                  <span className="match-versus">VS</span>
                  {(finished || fixture.status === "LIVE") && <span className="score-unavailable">Scor indisponibil</span>}
                </>
              )}
            </div>
          ) : <div className="score-entry">
            <span className="score-caption">SCORUL TĂU</span>
            <div className="score-inputs">
              <input
                type="text"
                disabled={disabled || removing}
                inputMode="numeric"
                required
                placeholder="–"
                aria-label={`Scor ${fixture.home.name}`}
                aria-invalid={!!homeError}
                aria-describedby={
                  homeError ? `${fixture.id}-home-error` : undefined
                }
                value={draft.home}
                onChange={(event) =>
                  onChange({ ...draft, home: event.target.value })
                }
              />
              <span className="score-separator">:</span>
              <input
                type="text"
                disabled={disabled || removing}
                inputMode="numeric"
                required
                placeholder="–"
                aria-label={`Scor ${fixture.away.name}`}
                aria-invalid={!!awayError}
                aria-describedby={
                  awayError ? `${fixture.id}-away-error` : undefined
                }
                value={draft.away}
                onChange={(event) =>
                  onChange({ ...draft, away: event.target.value })
                }
              />
            </div>
          </div>}
          <div className="team">
            <TeamBadge team={fixture.away} />
            <h3>{fixture.away.name}</h3>
            <span>Oaspeți</span>
          </div>
        </div>
        {!locked && (homeError || awayError) && (
          <div className="score-errors" role="alert">
            {homeError && (
              <p id={`${fixture.id}-home-error`}>Gazde: {homeError}</p>
            )}
            {awayError && (
              <p id={`${fixture.id}-away-error`}>Oaspeți: {awayError}</p>
            )}
          </div>
        )}
        {actionError && <p className="score-errors" role="alert">{actionError}</p>}
        {locked ? (
            <div className="closed-prediction">
              {predictionState === "ready" ? saved ? (
                <>
                  <div className="personal-prediction">
                    <span>Pronosticul tău</span>
                    <strong>{saved.home}<span>:</span>{saved.away}</strong>
                  </div>
                  <PredictionPoints result={result} finished={finished} />
                </>
              ) : <p>Nu ai pus un pronostic</p>
                : predictionState === "guest" ? <a href="/login">Intră în cont pentru a vedea pronosticul</a>
                : <p>{predictionState === "error" ? "Pronosticul nu a putut fi încărcat" : "Se încarcă pronosticul…"}</p>}
            </div>
        ) : <>
          {predictionState === "ready" && saved && <PredictionPoints result={null} finished={false} />}
          <div className="match-actions">
          <div className={`autosave-feedback autosave-${state}`} role="status" aria-live="polite">
            {state === "error" ? <><TriangleAlert size={14} aria-hidden="true" /><span>{removing ? "Ștergerea a eșuat" : "Salvarea a eșuat"}</span><button type="button" className="autosave-retry" disabled={disabled} onClick={onRetry}>Reîncearcă</button></>
              : state === "saving" || state === "deleting" ? <><LoaderCircle size={14} className="schedule-spinner" aria-hidden="true" />{state === "deleting" ? "Se șterge…" : "Se salvează…"}</>
              : state === "saved" && confirmed ? <><Check size={14} aria-hidden="true" />Salvat</>
              : state === "waiting" ? <><Clock3 size={14} aria-hidden="true" />Modificări nesalvate</>
              : <><PencilLine size={14} aria-hidden="true" />Completează ambele scoruri</>}
          </div>
          {(saved || draft.home !== "" || draft.away !== "" || state === "saving") && predictionState === "ready" && (
            <button
              className="icon-button remove-prediction"
              type="button"
              title="Șterge pronosticul"
              aria-label={`Șterge pronosticul ${fixture.home.name} – ${fixture.away.name}`}
              disabled={disabled || removing}
              onClick={onRemove}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div></>}
      </div>
    </article>
  );
}

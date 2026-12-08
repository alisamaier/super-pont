import { csrfHeaders } from "../api/auth";
import { predictionApi, PredictionWriteError } from "../api/predictions";
import { validatePrediction } from "../lib/predictions";
import type { Fixture, Prediction, SavedPredictions, ScoreDraft } from "../types";

export type SaveState = "idle" | "waiting" | "saving" | "saved" | "error" | "deleting";
interface Entry {
  draft?: ScoreDraft;
  editedAt: number;
  revision: number;
  timer?: number;
  running?: "save" | "delete" | "check";
  intent: "save" | "delete";
  error?: string;
  serverLocked?: boolean;
}
const same = (a: Prediction | null | undefined, b: Prediction | undefined) =>
  !!a && !!b && a.home === b.home && a.away === b.away;
export function predictionError(error: unknown) {
  return error instanceof Error && !["AbortError", "TimeoutError", "TypeError"].includes(error.name)
    ? error.message : "Sincronizarea pronosticurilor a eșuat. Încearcă din nou.";
}

// One queue per match. A failed write stops that queue until an explicit, read-first retry.
// PUT replaces both scores; DELETE follows a confirmed PUT, never races it.
export class PredictionAutosave {
  private listeners = new Set<() => void>();
  private controller?: AbortController;
  private entries = new Map<string, Entry>();
  private kickoffs = new Map<string, number>();
  private active = new Set<string>();
  private enabled = true;
  private deadlineTimer?: number;
  private refreshTimer?: number;
  private writeVersion = 0;
  private refreshing = false;
  private confirmed: SavedPredictions = {};
  private ready = false;
  private loading = false;
  private loadError?: string;
  private loadAttempt = 0;
  private snapshot = this.buildSnapshot();

  constructor(private userId: string | undefined) {}
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getSnapshot = () => this.snapshot;
  private entry(id: string) {
    let entry = this.entries.get(id);
    if (!entry) {
      entry = { editedAt: 0, revision: 0, intent: "save" };
      this.entries.set(id, entry);
    }
    return entry;
  }
  isClosed = (id: string) => !!this.entries.get(id)?.serverLocked || (this.kickoffs.get(id) ?? Infinity) <= Date.now();
  private dirty(id: string, entry: Entry) {
    if (!entry.draft) return false;
    if (!this.confirmed[id] && entry.draft.home === "" && entry.draft.away === "") return false;
    return !same(validatePrediction(entry.draft).prediction, this.confirmed[id]);
  }
  private buildSnapshot() {
    const drafts: Record<string, ScoreDraft> = {};
    const states: Record<string, SaveState> = {};
    const errors: Record<string, string | undefined> = {};
    const removing = new Set<string>();
    let hasUnsaved = false;
    for (const [id, entry] of this.entries) {
      if (entry.draft) drafts[id] = { ...entry.draft };
      const dirty = this.dirty(id, entry);
      if (entry.intent === "delete") removing.add(id);
      states[id] = entry.error ? "error" : entry.intent === "delete" ? "deleting" : entry.running ? "saving"
        : dirty ? "waiting" : this.confirmed[id] ? "saved" : "idle";
      errors[id] = entry.error;
      if (this.isClosed(id) && dirty && !entry.running) {
        errors[id] = entry.error ?? "Termenul a expirat. Modificările recente nu au fost salvate. Este afișat ultimul pronostic confirmat.";
      }
      if (this.isClosed(id) && entry.running) {
        errors[id] = "Termenul a expirat. Cererea în curs nu este încă confirmată; este afișat ultimul pronostic confirmat.";
      }
      hasUnsaved ||= !!entry.running || (!this.isClosed(id) && (dirty || !!entry.error || entry.intent === "delete"));
    }
    return { saved: { ...this.confirmed }, drafts, states, errors, removing,
      ready: this.ready, loading: this.loading, loadError: this.loadError, hasUnsaved };
  }
  private emit() { this.snapshot = this.buildSnapshot(); this.listeners.forEach(listener => listener()); }
  private cancel(entry: Entry) { window.clearTimeout(entry.timer); entry.timer = undefined; }
  private signal() { return AbortSignal.any([this.controller!.signal, AbortSignal.timeout(30_000)]); }
  private current(scope: AbortController) { return this.controller === scope && !scope.signal.aborted; }

  start = () => {
    this.entries.forEach(entry => {
      if (entry.running) {
        entry.running = undefined;
        entry.error = "Cererea a fost întreruptă. Reîncearcă pentru a verifica pronosticul de pe server.";
      }
    });
    this.controller = new AbortController();
    void this.load();
    window.addEventListener("focus", this.refresh);
    this.refreshTimer = window.setInterval(this.refresh, 60_000);
  };
  stop = () => {
    this.controller?.abort();
    this.entries.forEach(entry => this.cancel(entry));
    window.clearTimeout(this.deadlineTimer);
    window.clearInterval(this.refreshTimer);
    window.removeEventListener("focus", this.refresh);
  };
  load = async () => {
    if (!this.userId || !this.controller) return;
    const scope = this.controller;
    const attempt = ++this.loadAttempt;
    const current = () => this.current(scope) && this.loadAttempt === attempt;
    this.loading = true;
    this.loadError = undefined;
    this.emit();
    try {
      const data = await predictionApi.list(this.signal());
      if (!current()) return;
      this.confirmed = data;
      this.ready = true;
    } catch (error) {
      if (!current()) return;
      this.loadError = predictionError(error);
    } finally {
      if (current()) {
        this.loading = false;
        this.entries.forEach((_, id) => this.plan(id));
        this.emit();
      }
    }
  };
  private refresh = async () => {
    if (!this.ready || document.hidden || this.refreshing || [...this.entries.values()].some(e => e.running)) return;
    const scope = this.controller!;
    const version = this.writeVersion;
    this.refreshing = true;
    try {
      const data = await predictionApi.list(this.signal());
      if (this.current(scope) && version === this.writeVersion) { this.confirmed = data; this.emit(); }
    } catch { /* Retain confirmed data. Refresh never retries a write. */ }
    finally { this.refreshing = false; }
  };

  configure = (fixtures: readonly Pick<Fixture, "id" | "kickoff">[], enabled: boolean) => {
    this.active = new Set(fixtures.map(fixture => fixture.id));
    this.enabled = enabled;
    for (const fixture of fixtures) {
      const kickoff = Date.parse(fixture.kickoff);
      if (this.kickoffs.get(fixture.id) !== kickoff && this.entries.has(fixture.id)) this.entry(fixture.id).serverLocked = false;
      this.kickoffs.set(fixture.id, kickoff);
    }
    this.entries.forEach((_, id) => this.plan(id));
    this.watchDeadline();
    this.emit();
  };
  pause = () => { this.enabled = false; this.entries.forEach(entry => this.cancel(entry)); };
  private watchDeadline() {
    window.clearTimeout(this.deadlineTimer);
    const future = [...this.kickoffs.values()].filter(kickoff => kickoff > Date.now());
    if (future.length) this.deadlineTimer = window.setTimeout(() => {
      this.entries.forEach((entry, id) => { if (this.isClosed(id)) this.cancel(entry); });
      this.watchDeadline();
      this.emit();
    }, Math.min(2_147_483_647, Math.max(0, Math.min(...future) - Date.now())));
  }
  change = (id: string, draft: ScoreDraft) => {
    if (!this.ready || !this.enabled || !this.active.has(id) || this.isClosed(id)) return;
    const entry = this.entry(id);
    if (entry.intent === "delete") return;
    entry.draft = { ...draft };
    entry.editedAt = Date.now();
    entry.revision++;
    // Keep an error latched even after edits: uncertain writes need an explicit retry.
    this.plan(id);
    this.emit();
  };
  private plan(id: string) {
    const entry = this.entry(id);
    this.cancel(entry);
    if (!this.ready || !this.enabled || !this.active.has(id) || this.isClosed(id) || entry.running || entry.error || entry.intent === "delete") return;
    if (!entry.draft || !validatePrediction(entry.draft).prediction || !this.dirty(id, entry)) return;
    entry.timer = window.setTimeout(() => { entry.timer = undefined; void this.persist(id); }, Math.max(0, 500 - (Date.now() - entry.editedAt)));
  }
  private fail(id: string, error: unknown) {
    const entry = this.entry(id);
    const locked = error instanceof PredictionWriteError && error.locked;
    entry.serverLocked ||= locked;
    entry.error = locked ? "Modificarea nu a fost salvată: meciul a început. Este afișat ultimul pronostic confirmat." : predictionError(error);
  }
  private async persist(id: string) {
    const entry = this.entry(id);
    const score = entry.draft && validatePrediction(entry.draft).prediction;
    if (entry.running || entry.error || this.isClosed(id) || !score || same(score, this.confirmed[id])) return;
    const scope = this.controller!;
    const revision = entry.revision;
    entry.running = "save";
    this.writeVersion++;
    this.emit();
    try {
      const signal = this.signal();
      const csrf = await csrfHeaders(signal);
      if (!this.current(scope)) return;
      if (!this.enabled || !this.active.has(id) || entry.intent === "delete") return;
      if (this.isClosed(id)) throw new PredictionWriteError("Termenul a expirat.", true);
      const saved = await predictionApi.save(id, score, csrf, signal);
      if (!this.current(scope)) return;
      this.confirmed = { ...this.confirmed, [id]: saved };
      if (entry.revision === revision) entry.draft = undefined;
    } catch (error) {
      if (this.current(scope)) this.fail(id, error);
    } finally {
      if (this.current(scope)) {
        entry.running = undefined;
        this.writeVersion++;
        if (entry.intent === "delete" && !entry.error) void this.deleteConfirmed(id);
        else this.plan(id);
        this.emit();
      }
    }
  }
  remove = (id: string) => {
    if (!this.ready || !this.active.has(id) || this.isClosed(id)) return;
    const entry = this.entry(id);
    this.cancel(entry);
    entry.intent = "delete";
    entry.revision++;
    // A failed PUT must be reconciled explicitly, not followed by an automatic DELETE.
    if (!entry.running && !entry.error) void this.deleteConfirmed(id);
    else if (entry.error) entry.error = "Salvarea anterioară nu este confirmată. Reîncearcă pentru a verifica serverul și a șterge pronosticul.";
    this.emit();
  };
  private async deleteConfirmed(id: string) {
    const entry = this.entry(id);
    if (entry.running) return;
    if (this.isClosed(id)) {
      entry.error = "Pronosticul nu a fost șters: termenul a expirat. Este afișat ultimul pronostic confirmat.";
      this.emit();
      return;
    }
    const scope = this.controller!;
    entry.running = "delete";
    this.writeVersion++;
    this.emit();
    try {
      if (this.confirmed[id]) await predictionApi.remove(id, this.signal());
      if (!this.current(scope)) return;
      const next = { ...this.confirmed };
      delete next[id];
      this.confirmed = next;
      entry.draft = undefined;
      entry.intent = "save";
      entry.error = undefined;
    } catch (error) {
      if (this.current(scope)) this.fail(id, error);
    } finally {
      if (this.current(scope)) { entry.running = undefined; this.writeVersion++; this.emit(); }
    }
  }
  retry = async (id: string) => {
    const entry = this.entry(id);
    if (!entry.error || entry.running || this.isClosed(id) || !this.ready) return;
    const scope = this.controller!;
    entry.running = "check";
    entry.error = undefined;
    this.emit();
    try {
      // Reconcile just this match so a read cannot overwrite another match's newer confirmation.
      const data = await predictionApi.list(this.signal());
      if (!this.current(scope)) return;
      const next = { ...this.confirmed };
      if (data[id]) next[id] = data[id]; else delete next[id];
      this.confirmed = next;
    } catch (error) {
      if (this.current(scope)) this.fail(id, error);
    } finally {
      if (this.current(scope)) {
        entry.running = undefined;
        if (!entry.error) {
          if (entry.intent === "delete") void this.deleteConfirmed(id);
          else this.plan(id);
        }
        this.emit();
      }
    }
  };
}

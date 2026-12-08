import { useEffect, useMemo, useSyncExternalStore } from "react";
import { PredictionAutosave } from "./predictionAutosave";
import type { Fixture } from "../types";
export { predictionError } from "./predictionAutosave";

export function usePredictions(userId: string | undefined, fixtures: readonly Fixture[], enabled = true) {
  const store = useMemo(() => new PredictionAutosave(userId), [userId]);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const selection = JSON.stringify(fixtures.map(({ id, kickoff }) => ({ id, kickoff })));
  useEffect(() => { store.start(); return store.stop; }, [store]);
  useEffect(() => {
    store.configure(JSON.parse(selection) as Pick<Fixture, "id" | "kickoff">[], enabled);
  }, [store, selection, enabled]);
  const saved = Object.fromEntries(Object.entries(state.saved).filter(([id]) => fixtures.some(fixture => fixture.id === id)));
  return { ...state, saved, closed: new Set(fixtures.filter(fixture => Date.parse(fixture.kickoff) <= Date.now() || store.isClosed(fixture.id)).map(fixture => fixture.id)),
    change: store.change, remove: store.remove, retrySave: store.retry, retry: store.load, pause: store.pause };
}

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { csrfHeaders } from "../api/auth";
import { predictionApi, PredictionWriteError } from "../api/predictions";
import { matches } from "../api/football.test-data";
import { toFixture } from "../lib/fixtures";
import type { SavedPredictions } from "../types";
import { PredictionAutosave } from "./predictionAutosave";

vi.mock("../api/auth", () => ({ csrfHeaders: vi.fn() }));
vi.mock("../api/predictions", async original => ({ ...await original<typeof import("../api/predictions")>(), predictionApi: { list: vi.fn(), save: vi.fn(), remove: vi.fn() } }));
const fixtures = matches.slice(0, 3).map(toFixture);
const [a, b] = fixtures.map(fixture => fixture.id);
let server: SavedPredictions;
let stores: PredictionAutosave[];
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function setup() {
  const store = new PredictionAutosave("account");
  stores.push(store);
  store.start();
  store.configure(fixtures, true);
  await vi.advanceTimersByTimeAsync(0);
  return store;
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-01T18:00:00Z"));
  server = {};
  stores = [];
  vi.mocked(csrfHeaders).mockResolvedValue(new Headers({ "X-CSRF-TOKEN": "local" }));
  vi.mocked(predictionApi.list).mockImplementation(async () => structuredClone(server));
  vi.mocked(predictionApi.save).mockImplementation(async (id, score) => server[id] = { ...score, result: null });
  vi.mocked(predictionApi.remove).mockImplementation(async id => { delete server[id]; });
});
afterEach(() => { stores.forEach(store => store.stop()); vi.useRealTimers(); vi.resetAllMocks(); });

describe("autosave scheduling and confirmation", () => {
  it("saves 0–0 only after 500ms and advances progress only on confirmation", async () => {
    const response = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValue(response.promise);
    const store = await setup();
    store.change(a, { home: "0", away: "0" });
    expect(store.getSnapshot().states[a]).toBe("waiting");
    await vi.advanceTimersByTimeAsync(499);
    expect(predictionApi.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(store.getSnapshot().states[a]).toBe("saving");
    expect(store.getSnapshot().saved).toEqual({});
    expect(predictionApi.save).toHaveBeenCalledWith(a, { home: 0, away: 0 }, expect.any(Headers), expect.any(AbortSignal));
    response.resolve({ home: 0, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().states[a]).toBe("saved");
    expect(store.getSnapshot().saved[a].home).toBe(0);
    expect(store.getSnapshot().hasUnsaved).toBe(false);
  });
  it("resets the timer on every edit and saves two-digit numbers just once", async () => {
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(400);
    store.change(a, { home: "19", away: "0" });
    await vi.advanceTimersByTimeAsync(499);
    expect(predictionApi.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(predictionApi.save).toHaveBeenCalledTimes(1);
    expect(server[a]).toMatchObject({ home: 19, away: 0 });
  });
  it.each(["", "100", "-1", "+1", "1.5", "1e1", " 1", "abc"])("does not send an incomplete or invalid score %j", async home => {
    const store = await setup();
    store.change(a, { home, away: "0" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.save).not.toHaveBeenCalled();
  });
  it("deduplicates normalized values and never deletes by clearing fields", async () => {
    server[a] = { home: 0, away: 99, result: null };
    const store = await setup();
    store.change(a, { home: "00", away: "099" });
    await vi.advanceTimersByTimeAsync(500);
    expect(predictionApi.save).not.toHaveBeenCalled();
    store.change(a, { home: "", away: "" });
    await vi.advanceTimersByTimeAsync(500);
    expect(predictionApi.remove).not.toHaveBeenCalled();
    expect(store.getSnapshot().saved[a]).toEqual(server[a]);
    expect(store.getSnapshot().states[a]).toBe("waiting");
  });
  it("cancels a valid pending score as soon as either field becomes invalid", async () => {
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(400);
    store.change(a, { home: "1", away: "" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.save).not.toHaveBeenCalled();
  });
});

describe("concurrent requests", () => {
  it("serializes a match, preserves newer fields and waits 500ms from the latest edit", async () => {
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(300);
    store.change(a, { home: "21", away: "0" });
    await vi.advanceTimersByTimeAsync(100);
    first.resolve({ home: 1, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().drafts[a]).toEqual({ home: "21", away: "0" });
    expect(store.getSnapshot().states[a]).toBe("waiting");
    await vi.advanceTimersByTimeAsync(399);
    expect(predictionApi.save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(predictionApi.save).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().saved[a]).toMatchObject({ home: 21, away: 0 });
  });
  it("lets another match save while a previous match is in flight", async () => {
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.change(b, { home: "2", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    expect(store.getSnapshot().states[a]).toBe("saving");
    expect(store.getSnapshot().states[b]).toBe("saved");
    first.resolve({ home: 1, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(0);
  });
  it("does not mark a reverted draft saved while a different PUT is still in flight", async () => {
    server[a] = { home: 1, away: 0, result: null };
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.change(a, { home: "2", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.change(a, { home: "1", away: "0" });
    expect(store.getSnapshot().states[a]).toBe("saving");
    first.resolve({ home: 2, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(500);
    expect(predictionApi.save).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().saved[a].home).toBe(1);
  });
  it("waits for PUT before DELETE and cancels all queued updates", async () => {
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.change(a, { home: "3", away: "0" });
    store.remove(a);
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.remove).not.toHaveBeenCalled();
    first.resolve({ home: 1, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.remove).toHaveBeenCalledTimes(1);
    expect(predictionApi.save).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().saved[a]).toBeUndefined();
    expect(store.getSnapshot().drafts[a]).toBeUndefined();
  });
  it("cancels a scheduled first save on explicit deletion without sending a write", async () => {
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    store.remove(a);
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.save).not.toHaveBeenCalled();
    expect(predictionApi.remove).not.toHaveBeenCalled();
  });
});

describe("errors, deadlines and lifecycle", () => {
  it("keeps drafts on network failure, stops automatic retries and reconciles before explicit retry", async () => {
    vi.mocked(predictionApi.save).mockRejectedValueOnce(new TypeError("network"));
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.change(a, { home: "2", away: "0" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().states[a]).toBe("error");
    expect(store.getSnapshot().drafts[a].home).toBe("2");
    expect(predictionApi.save).toHaveBeenCalledTimes(1);
    await store.retry(a);
    await vi.advanceTimersByTimeAsync(0);
    expect(predictionApi.list).toHaveBeenCalledTimes(2);
    expect(predictionApi.save).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().saved[a].home).toBe(2);
  });
  it("does not repeat a PUT whose response was lost but whose values are confirmed by the retry read", async () => {
    vi.mocked(predictionApi.save).mockImplementationOnce(async (id, score) => {
      server[id] = { ...score, result: null };
      throw new TypeError("lost response");
    });
    const store = await setup();
    store.change(a, { home: "0", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    expect(store.getSnapshot().saved[a]).toBeUndefined();
    await store.retry(a);
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.save).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().states[a]).toBe("saved");
  });
  it("does not automatically delete after an uncertain PUT failure", async () => {
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.remove(a);
    server[a] = { home: 1, away: 0, result: null };
    first.reject(new TypeError("lost response"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.remove).not.toHaveBeenCalled();
    await store.retry(a);
    await vi.advanceTimersByTimeAsync(0);
    expect(predictionApi.remove).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().saved[a]).toBeUndefined();
  });
  it("cancels scheduled saves at kickoff and retains the last confirmed prediction", async () => {
    server[a] = { home: 2, away: 1, result: null };
    const store = await setup();
    store.configure([{ ...fixtures[0], kickoff: new Date(Date.now() + 300).toISOString() }], true);
    store.change(a, { home: "9", away: "9" });
    await vi.advanceTimersByTimeAsync(500);
    expect(predictionApi.save).not.toHaveBeenCalled();
    expect(store.isClosed(a)).toBe(true);
    expect(store.getSnapshot().saved[a]).toEqual(server[a]);
    expect(store.getSnapshot().errors[a]).toContain("nu au fost salvate");
  });
  it("closes on a server deadline conflict even if the client's clock is behind", async () => {
    vi.mocked(predictionApi.save).mockRejectedValueOnce(new PredictionWriteError("locked", true));
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    expect(store.isClosed(a)).toBe(true);
    expect(store.getSnapshot().errors[a]).toContain("Modificarea nu a fost salvată");
    expect(store.getSnapshot().saved).toEqual({});
  });
  it("rechecks the deadline after obtaining CSRF and before sending PUT", async () => {
    const token = deferred<Headers>();
    vi.mocked(csrfHeaders).mockReturnValue(token.promise);
    const store = await setup();
    store.configure([{ ...fixtures[0], kickoff: new Date(Date.now() + 600).toISOString() }], true);
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(700);
    token.resolve(new Headers());
    await vi.advanceTimersByTimeAsync(0);
    expect(predictionApi.save).not.toHaveBeenCalled();
  });
  it("cancels a save still waiting for CSRF when navigation is accepted", async () => {
    const token = deferred<Headers>();
    vi.mocked(csrfHeaders).mockReturnValue(token.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.pause();
    token.resolve(new Headers());
    await vi.advanceTimersByTimeAsync(0);
    expect(predictionApi.save).not.toHaveBeenCalled();
    expect(store.getSnapshot().drafts[a].home).toBe("1");
  });
  it("cancels a save waiting for CSRF when explicit deletion is requested", async () => {
    const token = deferred<Headers>();
    vi.mocked(csrfHeaders).mockReturnValue(token.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.remove(a);
    token.resolve(new Headers());
    await vi.advanceTimersByTimeAsync(0);
    expect(predictionApi.save).not.toHaveBeenCalled();
    expect(predictionApi.remove).not.toHaveBeenCalled();
    expect(store.getSnapshot().drafts[a]).toBeUndefined();
  });
  it("explains when a queued deletion reaches the deadline after PUT finishes", async () => {
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.configure([{ ...fixtures[0], kickoff: new Date(Date.now() + 700).toISOString() }], true);
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    store.remove(a);
    await vi.advanceTimersByTimeAsync(200);
    first.resolve({ home: 1, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(predictionApi.remove).not.toHaveBeenCalled();
    expect(store.getSnapshot().errors[a]).toContain("nu a fost șters");
    expect(store.getSnapshot().saved[a].home).toBe(1);
  });
  it("pauses timers on navigation, preserves drafts and ignores a disposed account's late response", async () => {
    const first = deferred<{ home: number; away: number; result: null }>();
    vi.mocked(predictionApi.save).mockReturnValueOnce(first.promise);
    const store = await setup();
    store.change(a, { home: "1", away: "0" });
    store.pause();
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.save).not.toHaveBeenCalled();
    expect(store.getSnapshot().drafts[a].home).toBe("1");
    store.configure(fixtures, true);
    await vi.advanceTimersByTimeAsync(0);
    store.stop();
    first.resolve({ home: 1, away: 0, result: null });
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().saved).toEqual({});
  });
  it("rejects stale refresh data that started before a write", async () => {
    const store = await setup();
    const read = deferred<SavedPredictions>();
    vi.mocked(predictionApi.list).mockReturnValueOnce(read.promise);
    window.dispatchEvent(new Event("focus"));
    store.change(a, { home: "1", away: "0" });
    await vi.advanceTimersByTimeAsync(500);
    read.resolve({});
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().saved[a].home).toBe(1);
  });
  it("ignores a late initial load after a newer retry has succeeded", async () => {
    const first = deferred<SavedPredictions>();
    vi.mocked(predictionApi.list).mockReturnValueOnce(first.promise);
    const store = await setup();
    server[a] = { home: 2, away: 1, result: null };
    await store.load();
    first.resolve({});
    await vi.advanceTimersByTimeAsync(0);
    expect(store.getSnapshot().saved[a]).toEqual(server[a]);
    expect(store.getSnapshot().loading).toBe(false);
  });
  it("does not write when explicit retry cannot read the current server state", async () => {
    vi.mocked(predictionApi.save).mockRejectedValueOnce(new TypeError("network"));
    const store = await setup();
    store.change(a, { home: "2", away: "1" });
    await vi.advanceTimersByTimeAsync(500);
    vi.mocked(predictionApi.list).mockRejectedValueOnce(new TypeError("network"));
    await store.retry(a);
    await vi.advanceTimersByTimeAsync(1000);
    expect(predictionApi.save).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().states[a]).toBe("error");
    expect(store.getSnapshot().drafts[a]).toEqual({ home: "2", away: "1" });
  });
  it("reconciles a lost DELETE response without recreating or deleting it twice", async () => {
    server[a] = { home: 2, away: 1, result: null };
    vi.mocked(predictionApi.remove).mockImplementationOnce(async id => { delete server[id]; throw new TypeError("lost response"); });
    const store = await setup();
    store.remove(a);
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().states[a]).toBe("error");
    expect(store.getSnapshot().saved[a]).toBeTruthy();
    await store.retry(a);
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getSnapshot().saved[a]).toBeUndefined();
    expect(predictionApi.remove).toHaveBeenCalledTimes(1);
    expect(predictionApi.save).not.toHaveBeenCalled();
  });
  it("debounces normal completion of a whole local matchday into one PUT per match", async () => {
    const store = await setup();
    const matchday = Array.from({ length: 16 }, (_, index) => ({ ...fixtures[0], id: `local-match-${index}` }));
    store.configure(matchday, true);
    for (const fixture of matchday) {
      store.change(fixture.id, { home: "1", away: "" });
      store.change(fixture.id, { home: "1", away: "0" });
      store.change(fixture.id, { home: "12", away: "0" });
    }
    await vi.advanceTimersByTimeAsync(499);
    expect(predictionApi.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(predictionApi.save).toHaveBeenCalledTimes(16);
    expect(csrfHeaders).toHaveBeenCalledTimes(16);
    expect(Object.keys(store.getSnapshot().saved)).toHaveLength(16);
  });
});

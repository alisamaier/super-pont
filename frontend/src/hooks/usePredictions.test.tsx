import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { predictionApi } from "../api/predictions";
import { matches } from "../api/football.test-data";
import { MatchCard } from "../components/MatchCard";
import { toFixture } from "../lib/fixtures";
import { usePredictions } from "./usePredictions";

vi.mock("../api/predictions", async (original) => ({ ...await original<typeof import("../api/predictions")>(), predictionApi: { list: vi.fn(), save: vi.fn(), remove: vi.fn() } }));
const fixtures = [toFixture(matches[0])];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

it.each([true, false])("closes the visible card at the exact deadline without a reload (saved: %s)", async (hasSaved) => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse(fixtures[0].kickoff) - 1000);
  vi.mocked(predictionApi.list).mockResolvedValue(hasSaved ? { [fixtures[0].id]: { home: 2, away: 1, result: null } } : {});
  function DeadlineCard() {
    const predictions = usePredictions("account", fixtures);
    return <MatchCard fixture={fixtures[0]} saved={predictions.saved[fixtures[0].id]}
      draft={{ home: "9", away: "9" }} predictionState={predictions.ready ? "ready" : "loading"}
      locked={predictions.closed.has(fixtures[0].id)} disabled={!predictions.ready}
      showErrors={false} onChange={vi.fn()} onRetry={vi.fn()} onRemove={vi.fn()} />;
  }
  await act(async () => { render(<DeadlineCard />); });
  expect(screen.getAllByRole("textbox")).toHaveLength(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(999); });
  expect(screen.queryByText("Pronostic închis")).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(screen.getByText("Pronostic închis")).toBeTruthy();
  expect(screen.getByText("De jucat")).toBeTruthy();
  expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  expect(screen.queryAllByRole("button")).toHaveLength(0);
  if (hasSaved) expect(document.querySelector(".personal-prediction strong")?.textContent).toBe("2:1");
  else expect(screen.getByText("Nu ai pus un pronostic")).toBeTruthy();
  expect(screen.queryByText("9:9")).toBeNull();
  expect(predictionApi.save).not.toHaveBeenCalled();
  expect(predictionApi.remove).not.toHaveBeenCalled();
});

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RoundTrophies } from "./RoundTrophies";
import { PredictionPoints } from "./PredictionPoints";
import type { RoundWin } from "../api/types";

const win: RoundWin = { competitionId: "competition", seasonId: "season", phaseId: "regular", phaseName: "Sezon regulat",
  phasePosition: 1, roundId: "round19", roundNumber: 19, phaseRequired: false };
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("has no trophy for unfinished rounds or participants without wins", () => {
  render(<RoundTrophies wins={[]} />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("shows a single compact trophy and only the requested explanation", () => {
  render(<RoundTrophies wins={[win]} />);
  const button = screen.getByRole("button", { name: "Etapă câștigată" });
  expect(button.querySelectorAll("svg")).toHaveLength(1);
  expect(button.textContent).toBe("");
  fireEvent.click(button);
  expect(screen.getByRole("tooltip").textContent).toBe("Câștigător etapa 19");
  expect(button.getAttribute("aria-describedby")).toBe(screen.getByRole("tooltip").id);
});

it("counts wins once, sorts numerically, and shows phase names only when the server flags ambiguity", () => {
  render(<RoundTrophies wins={[{ ...win, roundId: "play19", phaseId: "play", phaseName: "Play-off", phasePosition: 2, phaseRequired: true },
    { ...win, phaseRequired: true }, { ...win, roundId: "round16", roundNumber: 16 }]} />);
  const button = screen.getByRole("button", { name: "3 etape câștigate" });
  expect(button.querySelectorAll("svg")).toHaveLength(1);
  expect(button.textContent).toBe("3");
  fireEvent.click(button);
  expect([...screen.getByRole("tooltip").querySelectorAll("p")].map(p => p.textContent)).toEqual([
    "Câștigător etapa 16", "Câștigător etapa 19 · Sezon regulat", "Câștigător etapa 19 · Play-off",
  ]);
});

it("shares focus, click, Escape, outside dismissal and single-open behavior with points explanations", () => {
  render(<><RoundTrophies wins={[win]} /><PredictionPoints finished result={{ points: 10, outcomePoints: 5, accuracyBonus: 5, category: "EXACT_SCORE" }} /></>);
  const trophy = screen.getByRole("button", { name: "Etapă câștigată" });
  fireEvent.focus(trophy);
  expect(screen.getByRole("tooltip").textContent).toBe("Câștigător etapa 19");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(trophy);
  fireEvent.click(trophy);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(trophy);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.focus(trophy);
  fireEvent.blur(trophy);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(trophy);
  fireEvent.focus(screen.getByRole("button", { name: "Detalii punctaj: 10 puncte" }));
  expect(screen.getAllByRole("tooltip")).toHaveLength(1);
  expect(screen.getByRole("tooltip").textContent).toContain("Scor exact");
});

it("supports mouse hover and reachable content while touch uses click", () => {
  vi.useFakeTimers();
  const matchMedia = vi.fn().mockReturnValue({ matches: true });
  vi.stubGlobal("matchMedia", matchMedia);
  render(<RoundTrophies wins={[win]} />);
  const button = screen.getByRole("button");
  fireEvent.pointerEnter(button);
  fireEvent.pointerLeave(button);
  act(() => vi.advanceTimersByTime(100));
  fireEvent.pointerEnter(screen.getByRole("tooltip"));
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByRole("tooltip").textContent).toBe("Câștigător etapa 19");
  fireEvent.pointerLeave(screen.getByRole("tooltip"));
  act(() => vi.advanceTimersByTime(201));
  expect(screen.queryByRole("tooltip")).toBeNull();
  matchMedia.mockReturnValue({ matches: false });
  fireEvent.pointerEnter(button);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toBeTruthy();
});

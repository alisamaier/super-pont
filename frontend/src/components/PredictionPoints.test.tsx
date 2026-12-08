import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { PredictionPoints } from "./PredictionPoints";
import type { ScoreEvaluation } from "../types";

const evaluated: ScoreEvaluation = { points: 6, outcomePoints: 5, accuracyBonus: 1, category: "CORRECT_RESULT" };
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each([
  [10, 5, 5, "EXACT_SCORE", "Scor exact", "exact"],
  [9, 5, 4, "CORRECT_RESULT", "Rezultat corect", "correct"],
  [8, 5, 3, "CORRECT_RESULT", "Rezultat corect", "correct"],
  [6, 5, 1, "CORRECT_RESULT", "Rezultat corect", "correct"],
  [5, 5, 0, "CORRECT_RESULT", "Rezultat corect", "correct"],
  [4, 0, 4, "PRECISION_BONUS", "Rezultat greșit", "precision"],
  [3, 0, 3, "PRECISION_BONUS", "Rezultat greșit", "precision"],
  [0, 0, 0, "ZERO", "Rezultat greșit", "zero"],
] as const)("shows server total %i and its explanation", (points, outcomePoints, accuracyBonus, category, label, tone) => {
  render(<PredictionPoints result={{ points, outcomePoints, accuracyBonus, category }} finished />);
  expect(screen.getByText(`${points} puncte`)).toBeTruthy();
  expect(screen.queryByRole("tooltip")).toBeNull();
  expect(screen.queryByText(label)).toBeNull();
  const button = screen.getByRole("button", { name: `Detalii punctaj: ${points} puncte` });
  fireEvent.click(button);
  const details = screen.getByRole("tooltip");
  expect(button.getAttribute("aria-describedby")).toBe(details.id);
  expect(within(details).getByText(label)).toBeTruthy();
  expect(within(details).getByText(`Rezultat: ${outcomePoints} puncte`)).toBeTruthy();
  expect(within(details).getByText(`Precizia scorului: ${accuracyBonus} ${accuracyBonus === 1 ? "punct" : "puncte"}`)).toBeTruthy();
  expect(document.querySelector(`.points-${tone} svg`)).toBeTruthy();
});

it("opens on focus, pins with click, toggles, dismisses on Escape/outside, and closes on blur", () => {
  render(<PredictionPoints result={evaluated} finished />);
  const button = screen.getByRole("button");
  fireEvent.focus(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toBeTruthy();
  fireEvent.click(button);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(button);
  fireEvent.pointerDown(screen.getByRole("tooltip"));
  fireEvent.blur(button);
  expect(screen.getByRole("tooltip")).toBeTruthy();
  fireEvent.pointerUp(document);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.focus(button);
  fireEvent.blur(button);
  expect(screen.queryByRole("tooltip")).toBeNull();
});

it("keeps hover content reachable, delays leaving, and uses device capabilities rather than width", () => {
  vi.useFakeTimers();
  const matchMedia = vi.fn().mockReturnValue({ matches: true });
  vi.stubGlobal("matchMedia", matchMedia);
  render(<PredictionPoints result={evaluated} finished />);
  const button = screen.getByRole("button");
  fireEvent.pointerEnter(button);
  expect(matchMedia).toHaveBeenCalledWith("(hover: hover) and (pointer: fine)");
  fireEvent.pointerLeave(button);
  act(() => vi.advanceTimersByTime(100));
  const tooltip = screen.getByRole("tooltip");
  fireEvent.pointerEnter(tooltip);
  act(() => vi.advanceTimersByTime(300));
  expect(screen.getByRole("tooltip")).toBeTruthy();
  fireEvent.pointerLeave(tooltip);
  act(() => vi.advanceTimersByTime(201));
  expect(screen.queryByRole("tooltip")).toBeNull();
  matchMedia.mockReturnValue({ matches: false });
  fireEvent.pointerEnter(button);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.pointerDown(button);
  fireEvent.focus(button);
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole("tooltip")).toBeTruthy();
});

it("places the explanation outside the clipping card and keeps only one open", () => {
  render(<div style={{ overflow: "hidden" }}>
    <PredictionPoints result={evaluated} finished />
    <PredictionPoints result={{ ...evaluated, points: 0, outcomePoints: 0, accuracyBonus: 0, category: "ZERO" }} finished />
  </div>);
  fireEvent.click(screen.getAllByRole("button")[0]);
  expect(screen.getByRole("tooltip").parentElement).toBe(document.body);
  fireEvent.focus(screen.getAllByRole("button")[1]);
  expect(screen.getAllByRole("tooltip")).toHaveLength(1);
  expect(screen.getByRole("tooltip").textContent).toContain("Rezultat greșit");
});

it("handles singular totals and precision", () => {
  render(<PredictionPoints result={{ points: 1, outcomePoints: 0, accuracyBonus: 1, category: "PRECISION_BONUS" }} finished />);
  fireEvent.click(screen.getByRole("button", { name: "Detalii punctaj: 1 punct" }));
  expect(screen.getByText("Precizia scorului: 1 punct")).toBeTruthy();
});

it("keeps pending, missing evaluation and evaluated zero distinct, and ignores stale live results", () => {
  const result: ScoreEvaluation = { points: 10, outcomePoints: 5, accuracyBonus: 5, category: "EXACT_SCORE" };
  const view = render(<PredictionPoints result={result} finished={false} />);
  expect(screen.getByText("Punctaj în așteptare")).toBeTruthy();
  expect(screen.queryByText("10 puncte")).toBeNull();
  view.rerender(<PredictionPoints result={null} finished />);
  expect(screen.getByText("Punctaj în curs de calcul")).toBeTruthy();
  expect(screen.queryByText("0 puncte")).toBeNull();
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MatchCard } from "./MatchCard";
import { matches } from "../api/football.test-data";
import { toFixture } from "../lib/fixtures";
import type { ComponentProps } from "react";

const fixture = toFixture(matches[0]);
const base: ComponentProps<typeof MatchCard> = {
  fixture, draft: { home: "", away: "" }, predictionState: "ready", disabled: false,
  locked: false, showErrors: false, onChange: vi.fn(), onRetry: vi.fn(), onRemove: vi.fn(),
};
afterEach(cleanup);

describe("open predictions", () => {
  it("keeps the form and match status while temporarily disabled", () => {
    const view = render(<MatchCard {...base} />);
    expect(screen.getByText("De jucat")).toBeTruthy();
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Salvează pronosticul" })).toBeNull();
    expect(screen.queryByText(fixture.venue)).toBeNull();
    expect(document.querySelector(".match-location")).toBeNull();
    view.rerender(<MatchCard {...base} disabled />);
    expect(screen.getAllByRole<HTMLInputElement>("textbox").every(input => input.disabled)).toBe(true);
    expect(screen.queryByText("Pronostic închis")).toBeNull();
    expect(screen.queryByText("Pronostic deschis")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Completează ambele scoruri");
    expect(document.querySelector(".prediction-status")).toBeNull();
  });
  it("shows saved feedback alongside the match status and supports editing and deletion", () => {
    const saved = { home: 2, away: 1, result: null };
    const view = render(<MatchCard {...base} saved={saved} draft={{ home: "2", away: "1" }} />);
    expect(screen.getByText("De jucat")).toBeTruthy();
    expect(screen.getAllByText("Salvat")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toBe("Salvat");
    expect(screen.getByText("Punctaj în așteptare")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Șterge pronosticul/ }));
    expect(base.onRemove).toHaveBeenCalled();
    view.rerender(<MatchCard {...base} saved={saved} draft={{ home: "3", away: "1" }} />);
    expect(screen.queryByText("Salvat")).toBeNull();
    expect(screen.getByText("Modificări nesalvate")).toBeTruthy();
  });
  it.each([
    ["idle", "Completează ambele scoruri"],
    ["waiting", "Modificări nesalvate"],
    ["saving", "Se salvează…"],
    ["deleting", "Se șterge…"],
    ["error", "Salvarea a eșuatReîncearcă"],
  ] as const)("shows only the relevant autosave feedback for %s", (saveState, message) => {
    render(<MatchCard {...base} saveState={saveState} />);
    expect(document.querySelectorAll(".autosave-feedback")).toHaveLength(1);
    expect(document.querySelector(".autosave-feedback")?.textContent).toBe(message);
    expect(screen.queryByText("Pronostic deschis")).toBeNull();
    expect(document.querySelector(".prediction-status")).toBeNull();
    expect(screen.getByText("De jucat")).toBeTruthy();
  });
  it("shows the detailed error once with a working retry action", () => {
    const actionError = "Pronosticurile nu au putut fi sincronizate (HTTP 503).";
    render(<MatchCard {...base} saveState="error" actionError={actionError} />);
    expect(screen.getAllByText(actionError)).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toBe(`${actionError}Reîncearcă`);
    expect(screen.queryByText("Salvarea a eșuat")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reîncearcă" }));
    expect(base.onRetry).toHaveBeenCalled();
  });
});

describe("closed predictions", () => {
  it("shows confirmed scores as text even when the draft is invalid", () => {
    render(<MatchCard {...base} locked saved={{ home: 2, away: 1, result: null }} draft={{ home: "abc", away: "" }} showErrors />);
    expect(screen.getByText("Pronostic închis")).toBeTruthy();
    expect(document.querySelector(".closed-state svg")).toBeTruthy();
    expect(document.querySelector(".match-card.is-locked")).toBeTruthy();
    expect(document.querySelector(".personal-prediction strong")?.textContent).toBe("2:1");
    expect(screen.queryByText("Pronosticul nu mai poate fi modificat")).toBeNull();
    expect(document.querySelector(".match-meta .closed-state")).toBeTruthy();
    expect(document.querySelector(".match-location")).toBeNull();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Punctaj în așteptare")).toBeTruthy();
  });
  it("does not present an unsaved draft as a prediction or invent live status after kickoff", () => {
    render(<MatchCard {...base} locked draft={{ home: "4", away: "3" }} />);
    expect(screen.getByText("Nu ai pus un pronostic")).toBeTruthy();
    expect(screen.getByText("De jucat")).toBeTruthy();
    expect(screen.queryByText("4:3")).toBeNull();
    expect(screen.queryByText(/Scor live|Scor final|punct/i)).toBeNull();
  });
  it.each([
    ["guest", "Intră în cont pentru a vedea pronosticul"],
    ["loading", "Se încarcă pronosticul…"],
    ["error", "Pronosticul nu a putut fi încărcat"],
  ] as const)("does not claim a missing prediction for %s", (predictionState, message) => {
    render(<MatchCard {...base} locked predictionState={predictionState} />);
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByText("Nu ai pus un pronostic")).toBeNull();
    expect(screen.queryByText(/punct/i)).toBeNull();
    if (predictionState === "guest") expect(screen.getByRole("link").getAttribute("href")).toBe("/login");
  });
  it.each([10, 1, 0, null])("separates final score, personal prediction and server points (%s)", (points) => {
    render(<MatchCard {...base} locked fixture={{ ...fixture, status: "FINISHED", homeScore: 5, awayScore: 0 }}
      saved={{ home: 0, away: 1, result: points === null ? null : { home: 5, away: 0, points,
        outcomePoints: points === 10 ? 5 : 0, accuracyBonus: points === 10 ? 5 : points,
        category: points === 10 ? "EXACT_SCORE" : points === 0 ? "ZERO" : "PRECISION_BONUS" } }} />);
    expect(screen.getByText("Încheiat")).toBeTruthy();
    expect(screen.getByText("Scor final")).toBeTruthy();
    expect(document.querySelector(".official-score")?.textContent).toBe("5:0");
    expect(document.querySelector(".match-meta")?.textContent).not.toContain("5:0");
    expect(document.querySelector(".personal-prediction strong")?.textContent).toBe("0:1");
    expect(screen.getByText(points === null ? "Punctaj în curs de calcul" : `${points} ${points === 1 ? "punct" : "puncte"}`)).toBeTruthy();
    if (points === null) expect(screen.queryByText("0 puncte")).toBeNull();
  });
  it("shows final score without points when no prediction exists", () => {
    render(<MatchCard {...base} locked fixture={{ ...fixture, status: "FINISHED", homeScore: 0, awayScore: 0 }} />);
    expect(document.querySelector(".official-score")?.textContent).toBe("0:0");
    expect(screen.getByText("Nu ai pus un pronostic")).toBeTruthy();
    expect(screen.queryByText(/punct/i)).toBeNull();
  });
  it.each([true, false])("never awards points for live scores (available: %s)", (available) => {
    render(<MatchCard {...base} locked fixture={{ ...fixture, status: "LIVE", homeScore: available ? 0 : null, awayScore: available ? 0 : null }}
      saved={{ home: 2, away: 1, result: { home: 2, away: 1, points: 10, outcomePoints: 5, accuracyBonus: 5, category: "EXACT_SCORE" } }} />);
    expect(screen.getByText("În desfășurare")).toBeTruthy();
    expect(screen.getByText(available ? "Scor live" : "Scor indisponibil")).toBeTruthy();
    expect(screen.queryByText("Scor final")).toBeNull();
    expect(screen.getByText("Punctaj în așteptare")).toBeTruthy();
    expect(screen.queryByText("10 puncte")).toBeNull();
  });
  it.each(["POSTPONED", "CANCELLED"] as const)("preserves %s independently of the kickoff lock", (status) => {
    const view = render(<MatchCard {...base} fixture={{ ...fixture, status }} />);
    expect(screen.getByText(status === "POSTPONED" ? "Amânat" : "Anulat")).toBeTruthy();
    expect(screen.getAllByRole("textbox")).toHaveLength(2);
    view.rerender(<MatchCard {...base} fixture={{ ...fixture, status }} locked />);
    expect(screen.getByText("Pronostic închis")).toBeTruthy();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.queryByText(/Scor live|Scor final|punct/i)).toBeNull();
  });
});

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";
import { competitions, footballResponse, page, rounds } from "./api/football.test-data";

const fetcher = vi.fn<typeof fetch>();
const firstSelection = `competitionId=${competitions[0].id}&roundId=${rounds[0].id}`;
const secondSelection = `competitionId=${competitions[0].id}&roundId=${rounds[1].id}`;
const cupSelection = `competitionId=${competitions[1].id}&roundId=${rounds[3].id}`;

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T18:00:00Z"));
  fetcher.mockReset().mockImplementation(async input => {
    if (new URL(String(input)).pathname === "/api/users/me") return new Response(null, { status: 401 });
    return footballResponse(input);
  });
  vi.stubGlobal("fetch", fetcher);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function selected(index: number, match: string) {
  await screen.findByRole("article", { name: match });
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Etapă" }).value).toBe(rounds[index].id);
  expect(screen.getByRole("region", { name: `Etapa ${rounds[index].number}` })).toBeTruthy();
  expect(within(screen.getByRole("complementary", { name: "Rezumatul pronosticurilor" }))
    .getByText(`Etapa ${rounds[index].number}`, { exact: true })).toBeTruthy();
  expect(screen.getByRole("tab", { name: competitions[index === 3 ? 1 : 0].name }).getAttribute("aria-selected")).toBe("true");
}

it("keeps the selected round in the URL and restores synchronized content after remount", async () => {
  window.history.replaceState(null, "", "/?source=test&source=second#matches");
  const view = render(<App />);
  await selected(0, "Nord – Sud");
  fireEvent.change(screen.getByRole("combobox", { name: "Etapă" }), { target: { value: rounds[1].id } });
  await selected(1, "Finalista A – Finalista B");
  expect(window.location.search).toBe(`?source=test&source=second&${secondSelection}`);
  expect(window.location.hash).toBe("#matches");
  view.unmount();
  fetcher.mockClear();
  render(<App />);
  await selected(1, "Finalista A – Finalista B");
  expect(screen.queryByRole("article", { name: "Nord – Sud" })).toBeNull();
  const matchRequests = fetcher.mock.calls.map(([input]) => new URL(String(input)))
    .filter(url => url.pathname === "/api/matches");
  expect(matchRequests.map(url => url.searchParams.get("roundId"))).toEqual([rounds[1].id]);
});

it("waits for the URL competition and rounds without overwriting a valid deep link", async () => {
  window.history.replaceState(null, "", `/?${cupSelection}&source=shared#matches`);
  let releaseCompetitions!: (response: Response) => void;
  let releaseRounds!: (response: Response) => void;
  const original = fetcher.getMockImplementation()!;
  fetcher.mockImplementation((input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/competitions") return new Promise(resolve => { releaseCompetitions = resolve; });
    if (url.pathname === "/api/rounds") return new Promise(resolve => { releaseRounds = resolve; });
    return original(input, init);
  });
  render(<App />);
  expect(window.location.search).toBe(`?${cupSelection}&source=shared`);
  await act(async () => releaseCompetitions(Response.json(page(competitions))));
  await waitFor(() => expect(releaseRounds).toBeTypeOf("function"));
  expect(window.location.search).toBe(`?${cupSelection}&source=shared`);
  expect(fetcher.mock.calls.some(([input]) => new URL(String(input)).pathname === "/api/matches")).toBe(false);
  await act(async () => releaseRounds(Response.json(page([rounds[3]]))));
  await selected(3, "Echipa de cupă – Oaspeți de cupă");
  expect(window.location.search).toBe(`?${cupSelection}&source=shared`);
  expect(window.location.hash).toBe("#matches");
});

it("records competition changes in history and preserves other query parameters and the fragment", async () => {
  window.history.replaceState(null, "", `/?${secondSelection}&source=shared#matches`);
  render(<App />);
  await selected(1, "Finalista A – Finalista B");
  const push = vi.spyOn(window.history, "pushState");
  fireEvent.click(screen.getByRole("tab", { name: competitions[1].name }));
  await selected(3, "Echipa de cupă – Oaspeți de cupă");
  expect(push).toHaveBeenCalledTimes(1);
  expect(new URLSearchParams(window.location.search).get("competitionId")).toBe(competitions[1].id);
  expect(new URLSearchParams(window.location.search).get("roundId")).toBe(rounds[3].id);
  expect(new URLSearchParams(window.location.search).get("source")).toBe("shared");
  expect(window.location.hash).toBe("#matches");
  act(() => window.history.back());
  await selected(1, "Finalista A – Finalista B");
  act(() => window.history.forward());
  await selected(3, "Echipa de cupă – Oaspeți de cupă");
});

it("restores round changes on Back and Forward", async () => {
  window.history.replaceState(null, "", `/?${firstSelection}#matches`);
  render(<App />);
  await selected(0, "Nord – Sud");
  fireEvent.click(screen.getByRole("button", { name: "Etapa următoare" }));
  await selected(1, "Finalista A – Finalista B");
  act(() => window.history.back());
  await selected(0, "Nord – Sud");
  expect(window.location.search).toBe(`?${firstSelection}`);
  act(() => window.history.forward());
  await selected(1, "Finalista A – Finalista B");
  expect(window.location.search).toBe(`?${secondSelection}`);
});

it.each([
  "",
  "competitionId=missing&roundId=missing",
  `competitionId=${competitions[0].id}&roundId=missing`,
  `competitionId=${competitions[0].id}&roundId=${rounds[3].id}`,
])("falls back only for absent or unavailable selection: %s", async query => {
  window.history.replaceState(null, "", `/?source=test&${query}#matches`);
  render(<App />);
  await selected(0, "Nord – Sud");
  const params = new URLSearchParams(window.location.search);
  expect(params.get("competitionId")).toBe(competitions[0].id);
  expect(params.get("roundId")).toBe(rounds[0].id);
  expect(params.get("source")).toBe("test");
  expect(window.location.hash).toBe("#matches");
});

it("retains the requested round through a catalogue error and retry", async () => {
  window.history.replaceState(null, "", `/?${secondSelection}`);
  const original = fetcher.getMockImplementation()!;
  let failed = false;
  fetcher.mockImplementation(async (input, init) => {
    if (!failed && new URL(String(input)).pathname === "/api/rounds") {
      failed = true;
      return new Response(null, { status: 503 });
    }
    return original(input, init);
  });
  render(<App />);
  await screen.findByRole("button", { name: "Reîncearcă" });
  expect(window.location.search).toBe(`?${secondSelection}`);
  fireEvent.click(screen.getByRole("button", { name: "Reîncearcă" }));
  await selected(1, "Finalista A – Finalista B");
});

it("keeps the current selection when clicking the matches navigation", async () => {
  window.history.replaceState(null, "", `/?${secondSelection}`);
  render(<App />);
  await selected(1, "Finalista A – Finalista B");
  fireEvent.click(screen.getByRole("button", { name: "Meciuri" }));
  await selected(1, "Finalista A – Finalista B");
  expect(window.location.search).toBe(`?${secondSelection}`);
});

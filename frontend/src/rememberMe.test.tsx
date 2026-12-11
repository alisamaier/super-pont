import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import App from "./App";
import { footballResponse, page } from "./api/football.test-data";

const account = { id: "20000000-0000-0000-0000-000000000002", displayName: "Remember fan", email: "remember@example.test", role: "USER", remembered: true };
const fetcher = vi.fn<typeof fetch>();
let sessionStatus: number;
let sessionWait: Promise<Response> | undefined;
let remembered: boolean;
beforeEach(() => {
  sessionStatus = 401;
  sessionWait = undefined;
  remembered = true;
  window.history.replaceState(null, "", "/login");
  fetcher.mockReset().mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === "/api/users/me") return sessionWait ?? (sessionStatus === 200 ? Response.json({ ...account, remembered }) : new Response(null, { status: sessionStatus }));
    if (url.pathname === "/api/auth/csrf") return Response.json({ headerName: "X-CSRF-TOKEN", token: "fresh-csrf" });
    if (url.pathname === "/api/auth/login") {
      expect(init?.credentials).toBe("include");
      expect(new Headers(init?.headers).get("X-CSRF-TOKEN")).toBe("fresh-csrf");
      return Response.json({ ...account, remembered: false });
    }
    if (url.pathname === "/api/predictions/me") return Response.json(page([]));
    if (url.pathname.endsWith("/prediction") && init?.method === "PUT") {
      expect(init.credentials).toBe("include");
      expect(new Headers(init.headers).get("X-CSRF-TOKEN")).toBe("fresh-csrf");
      return Response.json({ matchId: url.pathname.split("/")[3], ...JSON.parse(String(init.body)), result: null });
    }
    if (url.pathname === "/api/leaderboard/superliga") return Response.json(page([]));
    if (url.pathname === "/api/users/me/settings") return Response.json({ hidePredictionsUntilKickoff: false });
    if (url.pathname === "/api/users/me/password") return Response.json({ code: "PASSWORD_REAUTHENTICATION_REQUIRED" }, { status: 403 });
    return footballResponse(input);
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it.each([false, true])("sends explicit rememberMe=%s only on login, with CSRF and no browser storage", async rememberMe => {
  const storage = vi.spyOn(Storage.prototype, "setItem");
  render(<App />);
  const checkbox = screen.getByRole<HTMLInputElement>("checkbox", { name: /Ține-mă minte/ });
  expect(checkbox.checked).toBe(false);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Intră în cont" });
  await waitFor(() => expect(button.disabled).toBe(false));
  if (rememberMe) fireEvent.click(checkbox);
  fireEvent.change(screen.getByLabelText("Adresă de email"), { target: { value: account.email } });
  fireEvent.change(screen.getByLabelText("Parolă"), { target: { value: "Remember-password-2026!" } });
  fireEvent.click(button);
  await screen.findByText(account.displayName);
  const request = fetcher.mock.calls.find(([url]) => String(url).endsWith("/api/auth/login"));
  expect(JSON.parse(String(request?.[1]?.body))).toEqual({ email: account.email, password: "Remember-password-2026!", rememberMe });
  expect(storage).not.toHaveBeenCalled();
});

it("keeps authentication unknown during a slow startup and does not request protected data", async () => {
  window.history.replaceState(null, "", "/clasament");
  let resolve!: (response: Response) => void;
  sessionWait = new Promise(done => { resolve = done; });
  render(<App />);
  expect(screen.getByText("Se verifică autentificarea…")).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Intră în cont" })).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/api/leaderboard"))).toHaveLength(0);
  await act(async () => { resolve(Response.json(account)); });
  await screen.findByText(account.displayName);
  expect(window.location.pathname).toBe("/clasament");
});

it.each([503, 502])("does not interpret HTTP %s as logout and retries the session lookup", async status => {
  window.history.replaceState(null, "", "/clasament");
  sessionStatus = status;
  render(<App />);
  const retry = await screen.findByRole("button", { name: "Reîncearcă verificarea" });
  expect(window.location.pathname).toBe("/clasament");
  expect(screen.queryByRole("link", { name: "Intră în cont" })).toBeNull();
  expect(fetcher.mock.calls.filter(([url]) => String(url).includes("/api/leaderboard"))).toHaveLength(0);
  sessionStatus = 200;
  fireEvent.click(retry);
  await screen.findByText(account.displayName);
  expect(screen.queryByRole("button", { name: "Reîncearcă verificarea" })).toBeNull();
});

it("keeps 401 as confirmed anonymous and permits password step-up for remembered sessions", async () => {
  sessionStatus = 200;
  render(<App />);
  expect(await screen.findByText("Confirmă autentificarea cu parola pentru operațiile sensibile.")).toBeTruthy();
  expect(screen.getByLabelText("Parolă")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Intră în cont" }).disabled).toBe(false);
});

it("offers password reauthentication in settings without exposing the password-change form", async () => {
  window.history.replaceState(null, "", "/setari-cont");
  sessionStatus = 200;
  render(<App />);
  const link = await screen.findByRole("link", { name: "Autentifică-te din nou cu parola" });
  expect(link.getAttribute("href")).toBe("/login?next=%2Fsetari-cont");
  expect(screen.queryByLabelText("Parola actuală")).toBeNull();
});

it("obtains fresh CSRF for autosave after backend-restored authentication", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-01T12:00:00Z"));
  window.history.replaceState(null, "", "/");
  sessionStatus = 200;
  render(<App />);
  const card = within(await screen.findByRole("article", { name: "Nord – Sud" }));
  const home = card.getByLabelText<HTMLInputElement>("Scor Nord");
  await waitFor(() => expect(home.disabled).toBe(false));
  fireEvent.change(home, { target: { value: "0" } });
  fireEvent.change(card.getByLabelText("Scor Sud"), { target: { value: "0" } });
  await card.findByText("Salvat", { selector: ".autosave-feedback" });
  const paths = fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname);
  expect(paths.indexOf("/api/users/me")).toBeLessThan(paths.indexOf("/api/auth/csrf"));
  expect(paths.indexOf("/api/auth/csrf")).toBeLessThan(paths.findIndex(path => path.endsWith("/prediction")));
  expect(paths).not.toContain("/api/auth/login");
});

it("permits explicit password reauthentication even when the page still remembers a full session", async () => {
  sessionStatus = 200;
  remembered = false;
  render(<App />);
  await screen.findByText(account.displayName);
  expect(screen.getByLabelText("Parolă")).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Intră în cont" }).disabled).toBe(false);
});

it("offers a login link when a backend restart downgraded a sensitive request to remembered authentication", async () => {
  window.history.replaceState(null, "", "/setari-cont");
  sessionStatus = 200;
  remembered = false;
  render(<App />);
  fireEvent.change(await screen.findByLabelText("Parola actuală"), { target: { value: "Old-password-2026!" } });
  fireEvent.change(screen.getByLabelText("Parola nouă"), { target: { value: "New-password-2026!" } });
  fireEvent.change(screen.getByLabelText("Confirmă parola nouă"), { target: { value: "New-password-2026!" } });
  fireEvent.click(screen.getByRole("button", { name: "Schimbă parola" }));
  expect(await screen.findByRole("link", { name: "Autentifică-te din nou cu parola" })).toBeTruthy();
  expect(screen.getByText(account.displayName)).toBeTruthy();
});

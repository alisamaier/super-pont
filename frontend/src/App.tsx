import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  ClipboardList,
  Goal,
  LayoutGrid,
  LoaderCircle,
  RotateCw,
  TriangleAlert,
  Trophy,
  X,
} from "lucide-react";
import { useFootballSchedule } from "./hooks/useFootballSchedule";
import { usePredictions } from "./hooks/usePredictions";
import { fixtureDays, matchdayLabel } from "./lib/fixtures";
import { footballSchedulePath, loginReturnPath, userPredictionsRoute } from "./lib/navigation";
import { isUuid } from "./lib/uuid";
import { MatchCard } from "./components/MatchCard";
import { LeaderboardPage } from "./components/LeaderboardPage";
import { RulesPage } from "./components/RulesPage";
import { UserPredictionsPage } from "./components/UserPredictionsPage";
import { PredictionSummary } from "./components/PredictionSummary";
import { CompetitionTabs } from "./components/CompetitionTabs";
import { authErrorMessage, getCurrentUser, logout, onSessionExpired, type AuthUser } from "./api/auth";
import { AuthPage } from "./components/AuthPage";
import { VerificationPage } from "./components/VerificationPage";
import { PasswordRecoveryPage, ResetPasswordPage } from "./components/PasswordRecoveryPage";
import { AccountMenu } from "./components/AccountMenu";
import { AccountSettingsPage } from "./components/AccountSettingsPage";
import "./App.css";
import "./components/Auth.css";

function App() {
  const [path, setPath] = useState(() => window.location.pathname + window.location.search + window.location.hash);
  const location = new URL(path, window.location.origin);
  const authPage = location.pathname === "/login" || location.pathname === "/register" ? location.pathname : null;
  const verificationPage = location.pathname === "/confirma-email";
  const recoveryPage = location.pathname === "/recuperare-parola";
  const resetPage = location.pathname === "/reseteaza-parola";
  const selectedUserId = userPredictionsRoute.exec(location.pathname)?.[1];
  const leaderboardPage = location.pathname === "/clasament" || !!selectedUserId;
  const rulesPage = location.pathname === "/regulament";
  const settingsPage = location.pathname === "/setari-cont";
  const protectedPage = settingsPage || leaderboardPage;
  const returnPath = loginReturnPath(location.searchParams.get("next"), window.location.origin);
  const authQuery = returnPath === "/" ? "" : `?next=${encodeURIComponent(returnPath)}`;
  const schedulePage = !authPage && !verificationPage && !recoveryPage && !resetPage && !leaderboardPage && !rulesPage && !settingsPage;
  const requestedPage = Number(location.searchParams.get("page") ?? "0");
  const leaderboardPageNumber = Number.isInteger(requestedPage) && requestedPage >= 0 && requestedPage <= 2147483647 ? requestedPage : 0;
  const competitionQuery = location.searchParams.get("competitionId");
  const seasonQuery = location.searchParams.get("seasonId");
  const leaderboardCompetitionId = isUuid(competitionQuery) ? competitionQuery : undefined;
  const leaderboardSeasonId = isUuid(seasonQuery) ? seasonQuery : undefined;
  const [user, setUser] = useState<AuthUser | null>();
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [sessionError, setSessionError] = useState("");
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [loginNotice, setLoginNotice] = useState("");
  const [signingOut, setSigningOut] = useState(false);

  const [sessionNotice, setSessionNotice] = useState("");
  useEffect(() => onSessionExpired(() => {
    setSessionNotice("Sesiunea a expirat. Modificările recente nu sunt confirmate. Intră din nou în cont.");
    setUser(null);
  }), []);

  useEffect(() => {
    if (protectedPage && user === null) {
      const destination = `/login?next=${encodeURIComponent(path)}`;
      window.history.replaceState(null, "", destination);
      setPath(destination);
    }
  }, [protectedPage, path, user]);

  useEffect(() => {
    const syncPath = () => {
      const destination = window.location.pathname + window.location.search + window.location.hash;
      if (destination === navigationRef.current.path) return;
      if (!navigationRef.current.confirm()) {
        window.history.pushState(null, "", navigationRef.current.path);
        return;
      }
      setPath(destination);
    };
    window.addEventListener("popstate", syncPath);
    window.addEventListener("hashchange", syncPath);
    return () => {
      window.removeEventListener("popstate", syncPath);
      window.removeEventListener("hashchange", syncPath);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSessionError("");
    getCurrentUser(AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]))
      .then((account) => {
        if (!controller.signal.aborted) setUser((current) => current === undefined ? account : current);
      })
      .catch(() => {
        if (!controller.signal.aborted) setSessionError("Nu am putut verifica autentificarea. Serverul poate fi în curs de pornire. Reîncearcă verificarea.");
      });
    return () => controller.abort();
  }, [sessionAttempt]);

  function navigate(destination: string, replace = false, skipWarning = false) {
    if (!replace && !skipWarning && destination !== path && !confirmNavigation()) return false;
    if (window.location.pathname + window.location.search + window.location.hash !== destination) {
      if (replace) window.history.replaceState(null, "", destination);
      else window.history.pushState(null, "", destination);
    }
    setPath(destination);
    return true;
  }

  function followLink(event: MouseEvent<HTMLAnchorElement>, destination: string) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    return navigate(destination);
  }

  async function signOut() {
    if (!confirmNavigation()) return;
    setSigningOut(true);
    try {
      await logout();
      resetPredictionEdits();
      setView("all");
      setDay("all");
      setUser(null);
      navigate("/", false, true);
    } catch (cause) {
      notify(authErrorMessage(cause));
    } finally {
      setSigningOut(false);
    }
  }

  const catalog = useFootballSchedule(schedulePage ? {
    competitionId: competitionQuery,
    roundId: location.searchParams.get("roundId"),
  } : undefined);
  const { competition, season, round, selectedRoundId, rounds, previousRound, nextRound } = catalog;
  const selectedCompetitionId = competition?.id;
  useEffect(() => {
    // Resolve both resources before filling defaults or replacing stale URL IDs.
    // A valid requested round remains authoritative throughout loading.
    if (!schedulePage || !selectedCompetitionId || !selectedRoundId) return;
    const destination = footballSchedulePath(path, selectedCompetitionId, selectedRoundId);
    if (destination === path) return;
    window.history.replaceState(window.history.state, "", destination);
    setPath(destination);
  }, [schedulePage, selectedCompetitionId, selectedRoundId, path]);
  const competitionPanelId = useId();
  const competitions = catalog.competitions.data ?? [];
  const showCompetitionTabs = competition && competitions.length > 1;
  const roundTitle = round ? matchdayLabel(round) : "Programul meciurilor";
  const schedule = catalog.schedule.data;
  const repeatedRoundNumber = round && schedule?.rounds.some(
    (item) => item.id !== round.id && item.number === round.number,
  );
  const phaseName = repeatedRoundNumber
    ? schedule?.phases.find((phase) => phase.id === round?.phaseId)?.name
    : undefined;
  const fixtures = catalog.matches.data ?? [];
  const days = fixtureDays(fixtures);
  const predictions = usePredictions(user?.id, fixtures, schedulePage && !signingOut);
  const { saved, closed } = predictions;
  const canEdit = predictions.ready && !signingOut;
  const drafts = Object.fromEntries(fixtures.map((fixture) => [fixture.id,
    predictions.drafts[fixture.id] ?? {
      home: saved[fixture.id]?.home.toString() ?? "",
      away: saved[fixture.id]?.away.toString() ?? "",
    },
  ]));
  const [view, setView] = useState<"all" | "saved">("all");
  const [day, setDay] = useState("all");
  const [notification, setNotification] = useState<{
    text: string;
    id: number;
  } | null>(null);
  const count = Object.keys(saved).length;
  const activeDay = days.some((item) => item.id === day) ? day : "all";
  const visible = fixtures.filter(
    (fixture) =>
      (activeDay === "all" || fixture.day === activeDay) &&
      (view === "all" || saved[fixture.id]),
  );
  const request = [
    { resource: catalog.competitions, label: "competițiile" },
    { resource: catalog.seasons, label: "sezoanele" },
    { resource: catalog.selection, label: "programul sezonului" },
    { resource: catalog.schedule, label: "etapele" },
    { resource: catalog.matches, label: "meciurile" },
  ].find(({ resource }) => resource.loading || resource.error);
  const empty = !competition
    ? "Nu sunt competiții disponibile."
    : !season
      ? "Această competiție nu are un sezon în desfășurare."
      : !round
        ? rounds?.length ? "Această etapă nu are meciuri." : "Acest sezon nu are etape."
        : !fixtures.length
          ? "Această etapă nu are meciuri."
          : "";

  useEffect(() => {
    if (!notification) return;
    const timeout = window.setTimeout(() => setNotification(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [notification]);

  function notify(text: string) {
    setNotification({ text, id: Date.now() });
  }

  function resetPredictionEdits() {
    setNotification(null);
    setSessionNotice("");
  }

  function confirmNavigation() {
    if (predictions.hasUnsaved && !window.confirm("Ai modificări nesalvate sau salvări în curs. Continui fără confirmarea salvării?")) return false;
    predictions.pause();
    return true;
  }
  const navigationRef = useRef({ path, confirm: confirmNavigation });
  useEffect(() => { navigationRef.current = { path, confirm: confirmNavigation }; });
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!predictions.hasUnsaved) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [predictions.hasUnsaved]);

  function changeRound(id: string | undefined) {
    if (!id || !competition || id === selectedRoundId || !rounds?.some(item => item.id === id) || !confirmNavigation()) return;
    navigate(footballSchedulePath(path, competition.id, id), false, true);
    setDay("all");
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href={authPage || verificationPage || recoveryPage || resetPage ? "#auth-content" : settingsPage ? "#account-settings" : rulesPage ? "#regulament" : selectedUserId ? "#user-predictions" : leaderboardPage ? "#clasament" : "#matches"}
        onClick={resetPage ? event => { event.preventDefault(); document.getElementById("auth-content")?.focus(); } : undefined}>
        {authPage ? "Sari la cont" : settingsPage ? "Sari la setări" : rulesPage ? "Sari la regulament" : leaderboardPage ? "Sari la clasament" : "Sari la meciuri"}
      </a>
      <header className="site-header">
        <div className="header-inner">
          <a
            href="/"
            className="brand"
            aria-label="Super Pont, prima pagină"
            onClick={(event) => {
              if (!followLink(event, "/")) return;
              setView("all");
              setDay("all");
            }}
          >
            <span className="brand-icon">
              <Goal size={24} strokeWidth={2.4} />
            </span>
            <span>
              SUPER<span className="brand-light">PONT</span>
              <small>FOTBAL. INSTINCT. PRONOSTIC.</small>
            </span>
          </a>
          <nav className="main-nav" aria-label="Navigare principală">
            <button
              className={view === "all" && schedulePage ? "nav-item active" : "nav-item"}
              aria-pressed={view === "all" && schedulePage}
              onClick={() => {
                if (!navigate(schedulePage ? path : "/")) return;
                setView("all");
                setDay("all");
              }}
            >
              <LayoutGrid size={16} />
              Meciuri
            </button>
            {user && <button
              className={view === "saved" && schedulePage ? "nav-item active" : "nav-item"}
              aria-pressed={view === "saved" && schedulePage}
              onClick={() => {
                if (!navigate(schedulePage ? path : "/")) return;
                setView("saved");
                setDay("all");
              }}
            >
              <ClipboardList size={16} />
              Pronosticurile mele<span className="nav-count">{count}</span>
            </button>}
            {user && <a
              className={leaderboardPage ? "nav-item active" : "nav-item"}
              href="/clasament"
              aria-current={leaderboardPage ? "page" : undefined}
              onClick={(event) => followLink(event, "/clasament")}
            >
              <Trophy size={16} aria-hidden="true" />
              Clasament
            </a>}
            <a
              className={rulesPage ? "nav-item active" : "nav-item"}
              href="/regulament"
              aria-current={rulesPage ? "page" : undefined}
              onClick={(event) => followLink(event, "/regulament")}
            >
              <BookOpen size={16} aria-hidden="true" />
              Regulament
            </a>
          </nav>
          <nav className="account-nav" aria-label="Cont" aria-busy={user === undefined}>
            {user ? (
              <>
                <AccountMenu displayName={user.displayName} onNavigate={followLink}
                  disabled={signingOut} onSignOut={signOut} />
              </>
            ) : user === null && (
              <>
                <a href={`/login${authQuery}`} onClick={(event) => followLink(event, `/login${authQuery}`)}>Intră în cont</a>
                <a href={`/register${authQuery}`} onClick={(event) => followLink(event, `/register${authQuery}`)}>Cont nou</a>
              </>
            )}
          </nav>
        </div>
      </header>

      {sessionNotice && <div className="main-container"><p className="prediction-notice" role="alert">{sessionNotice}</p></div>}
      {user === undefined && <div className="main-container">
        {sessionError ? <div className="prediction-notice" role="alert">{sessionError}{" "}<button className="text-button" onClick={() => setSessionAttempt(attempt => attempt + 1)}>Reîncearcă verificarea</button></div>
          : <p className="prediction-notice" role="status">Se verifică autentificarea…</p>}
      </div>}

      {recoveryPage && <PasswordRecoveryPage onNavigate={followLink} />}
      {resetPage && <ResetPasswordPage key={location.hash} token={new URLSearchParams(location.hash.slice(1)).get("token") ?? ""}
        onNavigate={followLink} onReset={() => {
          resetPredictionEdits();
          setUser(null);
          setRegisteredEmail("");
          setLoginNotice("Parola a fost resetată. Autentifică-te cu noua parolă.");
          navigate("/login", true);
        }} />}
      {authPage && (
        <AuthPage
          key={authPage}
          path={authPage}
          user={user}
          registeredEmail={registeredEmail}
          notice={loginNotice}
          returnTo={returnPath === "/" ? undefined : returnPath}
          onNavigate={followLink}
          onRegistered={(email) => {
            setLoginNotice("");
            setRegisteredEmail(email);
            navigate(`/confirma-email${authQuery}`);
          }}
          onLogin={(account) => {
            setLoginNotice("");
            resetPredictionEdits();
            setUser(account);
            setRegisteredEmail("");
            navigate(returnPath, true);
          }}
        />
      )}
      {verificationPage && <VerificationPage returnTo={returnPath === "/" ? undefined : returnPath}
        onNavigate={followLink} onConfirmed={(email) => {
          setRegisteredEmail(email);
          setLoginNotice("Contul a fost confirmat. Te poți autentifica.");
          navigate(`/login${authQuery}`, true);
        }} />}
      {leaderboardPage && user && (selectedUserId ? (
        <UserPredictionsPage key={`${selectedUserId}/${user?.id ?? "visitor"}`} userId={selectedUserId}
          leaderboardPage={leaderboardPageNumber} competitionId={leaderboardCompetitionId}
          seasonId={leaderboardSeasonId} onNavigate={followLink} />
      ) : (
        <LeaderboardPage currentUserId={user?.id} page={leaderboardPageNumber} onNavigate={followLink}
          competitions={competitions} competitionId={leaderboardCompetitionId} seasonId={leaderboardSeasonId}
          onRedirect={(destination) => navigate(destination, true)} />
      ))}
      {rulesPage && <RulesPage hash={location.hash} />}
      {settingsPage && user && <AccountSettingsPage key={user.id} user={user}
        onProfileSaved={updated => setUser(current => current?.id === updated.id ? updated : current)}
        onPasswordChanged={() => {
          resetPredictionEdits();
          setRegisteredEmail(user.email);
          setLoginNotice("Parola a fost schimbată. Autentifică-te din nou.");
          setUser(null);
          setView("all");
          setDay("all");
          navigate("/login", true);
        }} />}
      {protectedPage && !user && (
        <main className="main-container auth-main" id={settingsPage ? "account-settings" : selectedUserId ? "user-predictions" : "clasament"}>
          <p role="status">Se verifică sesiunea…</p>
        </main>
      )}
      <main className="main-container matchday-page" hidden={!schedulePage}>
        {showCompetitionTabs && (
          <CompetitionTabs
            competitions={competitions}
            activeId={competition.id}
            panelId={competitionPanelId}
            onSelect={(id) => {
              if (id === competition.id || !confirmNavigation()) return;
              navigate(footballSchedulePath(path, id), false, true);
              setDay("all");
            }}
          />
        )}
        <div
          className="content-layout"
          id={showCompetitionTabs ? competitionPanelId : undefined}
          role={showCompetitionTabs ? "tabpanel" : undefined}
          aria-labelledby={showCompetitionTabs ? `${competitionPanelId}-${competition.id}` : undefined}
          tabIndex={showCompetitionTabs ? 0 : undefined}
        >
          <section className="round-banner" aria-labelledby="round-title" aria-busy={catalog.matches.loading}>
            <img src="/stadium.jpg" alt="" className="stadium-image" />
            <div className="round-content">
              {competition && (
                <p className="league-label">
                  <Trophy size={15} aria-hidden="true" />
                  <span>{competition.name}</span>
                </p>
              )}
              <h1 id="round-title">{roundTitle}</h1>
              {phaseName && <p className="round-detail">{phaseName}</p>}
              {days.length > 0 && (
                <p className="round-dates">
                  <CalendarDays size={15} aria-hidden="true" />
                  <span>{days[0].date}{days.length > 1 && ` – ${days[days.length - 1].date}`}</span>
                </p>
              )}
            </div>
          </section>
          <section
            className="fixtures-section"
            id="matches"
            aria-labelledby="matches-title"
            aria-busy={catalog.matches.loading}
          >
            <div className="fixtures-heading">
              <h2 id="matches-title">
                {view === "all" ? "Meciurile etapei" : "Pronosticurile mele"}
                {view === "saved" && <span>{count}</span>}
              </h2>
              {competition && (
                <div className="matchday-controls" role="group" aria-label="Navigare etape">
                  <button
                    type="button"
                    aria-label="Etapa anterioară"
                    title="Etapa anterioară"
                    disabled={!previousRound}
                    onClick={() => changeRound(previousRound?.id)}
                  >
                    <ChevronLeft size={17} aria-hidden="true" />
                  </button>
                  <select
                    aria-label="Etapă"
                    value={selectedRoundId ?? ""}
                    disabled={!rounds?.length}
                    onChange={(event) => changeRound(event.target.value)}
                  >
                    {!selectedRoundId && <option value="">Etapă</option>}
                    {rounds?.map((item) => {
                      const repeatedNumber = rounds.some(
                        (candidate) => candidate.id !== item.id && candidate.number === item.number,
                      );
                      const phase = repeatedNumber
                        ? schedule?.phases.find((candidate) => candidate.id === item.phaseId) : undefined;
                      return (
                        <option key={item.id} value={item.id}>
                          {matchdayLabel(item)}{phase && ` · ${phase.name}`}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    aria-label="Etapa următoare"
                    title="Etapa următoare"
                    disabled={!nextRound}
                    onClick={() => changeRound(nextRound?.id)}
                  >
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                </div>
              )}
              {fixtures.length > 0 && (
                <span className="timezone">
                  <CircleDot size={13} />
                  Ora locală
                </span>
              )}
            </div>
            {view === "saved" && (
              <p className="scoring-help">
                <a href="/regulament#punctaj" onClick={(event) => followLink(event, "/regulament#punctaj")}>
                  Cum se calculează punctele?
                </a>
              </p>
            )}
            {days.length > 1 && (
              <div className="day-filters" aria-label="Filtrează după zi">
                <button
                  aria-pressed={activeDay === "all"}
                  className={
                    activeDay === "all" ? "day-filter selected" : "day-filter"
                  }
                  onClick={() => setDay("all")}
                >
                  Toate meciurile
                </button>
                {days.map((item) => (
                  <button
                    key={item.id}
                    aria-pressed={activeDay === item.id}
                    className={
                      activeDay === item.id
                        ? "day-filter selected"
                        : "day-filter"
                    }
                    onClick={() => setDay(item.id)}
                  >
                    <span className="full-day">{item.label}</span>
                    <span className="short-day">{item.short}</span>
                    <small>{item.date}</small>
                  </button>
                ))}
              </div>
            )}
            {user === null && (
              <p className="prediction-notice">
                <a href="/login" onClick={(event) => followLink(event, "/login")}>Intră în cont</a>
                {" pentru a completa și salva pronosticuri."}
              </p>
            )}
            {predictions.loading && (
              <p className="prediction-notice" role="status">
                Se încarcă pronosticurile…
              </p>
            )}
            {predictions.loadError && (
              <div className="prediction-notice" role="alert">
                {predictions.loadError}{" "}
                <button className="text-button" onClick={predictions.retry}>Reîncarcă pronosticurile</button>
              </div>
            )}
            <div className="matches-grid">
              {visible.map((fixture) => (
                <MatchCard
                  key={fixture.id}
                  fixture={fixture}
                  draft={drafts[fixture.id]}
                  saved={saved[fixture.id]}
                  predictionState={user === null ? "guest" : predictions.loadError ? "error" : predictions.ready ? "ready" : "loading"}
                  disabled={!canEdit}
                  locked={closed.has(fixture.id)}
                  actionError={predictions.errors[fixture.id]}
                  saveState={predictions.states[fixture.id]}
                  removing={predictions.removing.has(fixture.id)}
                  showErrors={false}
                  onChange={(draft) => predictions.change(fixture.id, draft)}
                  onRetry={() => { void predictions.retrySave(fixture.id); }}
                  onRemove={() => predictions.remove(fixture.id)}
                />
              ))}
            </div>
            {request ? (
              <div
                className="empty-state"
                role={request.resource.error ? "alert" : "status"}
              >
                {request.resource.error ? (
                  <TriangleAlert size={30} />
                ) : (
                  <LoaderCircle className="schedule-spinner" size={30} />
                )}
                <h3>
                  {request.resource.error
                    ? "Program indisponibil"
                    : `Se încarcă ${request.label}…`}
                </h3>
                {request.resource.error && (
                  <>
                    <p>{request.resource.error}</p>
                    <button
                      className="text-button"
                      onClick={request.resource.retry}
                    >
                      <RotateCw size={15} />
                      Reîncearcă
                    </button>
                  </>
                )}
              </div>
            ) : empty ? (
              <div className="empty-state" role="status">
                <CalendarDays size={30} />
                <h3>{empty}</h3>
              </div>
            ) : (
              !visible.length && (
                <div className="empty-state">
                  <CheckCheck size={36} strokeWidth={1.3} />
                  <h3>
                    {view === "saved"
                      ? "Niciun pronostic salvat"
                      : "Niciun meci în această zi"}
                  </h3>
                  <p>
                    {activeDay !== "all"
                      ? "Niciun rezultat pentru filtrul selectat."
                      : "Biletul tău pentru această etapă este încă gol."}
                  </p>
                  <button
                    className="text-button"
                    onClick={() => {
                      setView("all");
                      setDay("all");
                    }}
                  >
                    Vezi toate meciurile
                    <ArrowRight size={15} />
                  </button>
                </div>
              )
            )}
          </section>
          {round && competition && catalog.matches.data && (
            <PredictionSummary
              saved={saved}
              fixtures={fixtures}
              roundLabel={roundTitle}
              competitionName={competition.name}
            />
          )}
        </div>
        <footer className="site-footer">
          <span className="footer-brand">
            SUPER<span>PONT</span>
          </span>
          <span>Din pasiune pentru fotbal.</span>
          <span>Fără mize. Doar fotbal.</span>
        </footer>
      </main>
      <div
        className="notification-region"
        aria-live="polite"
        aria-atomic="true"
      >
        {notification && (
          <div className="toast" key={notification.id}>
            <span className="toast-icon">
              <Check size={18} />
            </span>
            <span>{notification.text}</span>
            <button
              className="icon-button"
              title="Închide confirmarea"
              aria-label="Închide confirmarea"
              onClick={() => setNotification(null)}
            >
              <X size={16} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;

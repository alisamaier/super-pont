export const userPredictionsRoute = /^\/clasament\/utilizatori\/([^/]+)$/;

export function footballSchedulePath(path: string, competitionId: string, roundId?: string): string {
  const url = new URL(path, window.location.origin);
  url.searchParams.set("competitionId", competitionId);
  if (roundId) url.searchParams.set("roundId", roundId);
  else url.searchParams.delete("roundId");
  return url.pathname + url.search + url.hash;
}

export function loginReturnPath(next: string | null, origin: string): string {
  if (!next) return "/";
  try {
    const url = new URL(next, origin);
    const protectedPage = url.pathname === "/setari-cont" || url.pathname === "/clasament"
      || userPredictionsRoute.test(url.pathname);
    return url.origin === origin && protectedPage ? url.pathname + url.search + url.hash : "/";
  } catch {
    return "/";
  }
}

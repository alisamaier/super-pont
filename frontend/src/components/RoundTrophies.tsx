import { Trophy } from "lucide-react";
import type { RoundWin } from "../api/types";
import { DetailsPopover } from "./DetailsPopover";
import "./RoundTrophies.css";

export function RoundTrophies({ wins }: { wins: readonly RoundWin[] }) {
  if (!wins.length) return null;
  const ordered = [...wins].sort((a, b) => a.roundNumber - b.roundNumber
    || a.phasePosition - b.phasePosition || a.roundId.localeCompare(b.roundId));
  return <DetailsPopover label={wins.length === 1 ? "Etapă câștigată" : `${wins.length} etape câștigate`}
    triggerClassName="round-trophy"
    trigger={<><Trophy size={15} aria-hidden="true" />{wins.length > 1 && <span>{wins.length}</span>}</>}>
    {ordered.map(win => <p key={win.roundId}>Câștigător etapa {win.roundNumber}{win.phaseRequired ? ` · ${win.phaseName}` : ""}</p>)}
  </DetailsPopover>;
}

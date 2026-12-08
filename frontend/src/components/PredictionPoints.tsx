import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import type { ScoreEvaluation } from "../types";
import "./PredictionPoints.css";

const categories = {
  EXACT_SCORE: { label: "Scor exact", tone: "exact" },
  CORRECT_RESULT: { label: "Rezultat corect", tone: "correct" },
  PRECISION_BONUS: { label: "Rezultat greșit", tone: "precision" },
  ZERO: { label: "Rezultat greșit", tone: "zero" },
};
const pointsText = (points: number) => `${points} ${points === 1 ? "punct" : "puncte"}`;

/** Only renders the server's evaluation; never infers points from either score. */
export function PredictionPoints({ result, finished }: { result: ScoreEvaluation | null | undefined; finished: boolean }) {
  if (!finished || !result) return <span className="points-pending">
    {finished ? "Punctaj în curs de calcul" : "Punctaj în așteptare"}
  </span>;
  return <EvaluatedPoints result={result} />;
}

function EvaluatedPoints({ result }: { result: ScoreEvaluation }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pinned = useRef(false);
  const pointerFocus = useRef(false);
  const panelPointerDown = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { label, tone } = categories[result.category];

  function cancelClose() { clearTimeout(closeTimer.current); }
  function close() {
    cancelClose();
    pinned.current = false;
    setOpen(false);
  }
  function hover(event: PointerEvent) {
    // Touch on a hybrid device must still use tap, even if a mouse is connected.
    if (event.pointerType === "touch" || !window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) return;
    cancelClose();
    setOpen(true);
  }
  function leave() {
    cancelClose();
    if (!pinned.current && document.activeElement !== trigger.current) closeTimer.current = setTimeout(close, 200);
  }

  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !trigger.current?.contains(event.target) && !panel.current?.contains(event.target)) {
        pinned.current = false;
        clearTimeout(closeTimer.current);
        setOpen(false);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        pinned.current = false;
        clearTimeout(closeTimer.current);
        setOpen(false);
      }
    }
    function otherPopover(event: Event) {
      if (event instanceof CustomEvent && event.detail !== id) {
        pinned.current = false;
        clearTimeout(closeTimer.current);
        setOpen(false);
      }
    }
    function releasePointer() { panelPointerDown.current = false; }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("pointerup", releasePointer);
    document.addEventListener("keydown", escape);
    document.addEventListener("superpont:points-open", otherPopover);
    document.dispatchEvent(new CustomEvent("superpont:points-open", { detail: id }));
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("pointerup", releasePointer);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("superpont:points-open", otherPopover);
      panelPointerDown.current = false;
    };
  }, [open, id]);

  useLayoutEffect(() => {
    if (!open) return;
    function position() {
      const button = trigger.current;
      const popover = panel.current;
      if (!button || !popover) return;
      const viewport = window.visualViewport;
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      const x = viewport?.offsetLeft ?? 0;
      const y = viewport?.offsetTop ?? 0;
      const margin = 12;
      popover.style.width = `${Math.max(0, Math.min(244, width - margin * 2))}px`;
      popover.style.maxHeight = `${Math.max(0, height - margin * 2)}px`;
      const anchor = button.getBoundingClientRect();
      const box = popover.getBoundingClientRect();
      const below = y + height - anchor.bottom - margin;
      const above = anchor.top - y - margin;
      const top = below >= box.height + 8 || below >= above ? anchor.bottom + 8 : anchor.top - box.height - 8;
      popover.style.left = `${Math.max(x + margin, Math.min(anchor.right - box.width, x + width - box.width - margin))}px`;
      popover.style.top = `${Math.max(y + margin, Math.min(top, y + height - box.height - margin))}px`;
      popover.style.visibility = "visible";
    }
    position();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(position);
    if (trigger.current) observer?.observe(trigger.current);
    if (panel.current) observer?.observe(panel.current);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" className={`points-trigger points-${tone}`}
      aria-label={`Detalii punctaj: ${pointsText(result.points)}`}
      aria-expanded={open} aria-controls={open ? id : undefined} aria-describedby={open ? id : undefined}
      onPointerEnter={hover} onPointerLeave={leave}
      onPointerDown={() => { pointerFocus.current = true; }}
      onPointerUp={() => { pointerFocus.current = false; }}
      onPointerCancel={() => { pointerFocus.current = false; }}
      onFocus={() => { if (!pointerFocus.current) { cancelClose(); setOpen(true); } }}
      onBlur={() => { pointerFocus.current = false; if (!panelPointerDown.current) close(); }}
      onClick={() => {
        pointerFocus.current = false;
        if (pinned.current) close();
        else { cancelClose(); pinned.current = true; setOpen(true); }
      }}>
      <strong>{pointsText(result.points)}</strong><Info size={14} aria-hidden="true" />
    </button>
    {open && createPortal(<div ref={panel} id={id} role="tooltip" className="points-popover"
      onPointerDown={() => { panelPointerDown.current = true; }}
      onPointerEnter={cancelClose} onPointerLeave={leave}>
      <strong>{label}</strong>
      <p>Rezultat: {pointsText(result.outcomePoints)}</p>
      <p>Precizia scorului: {pointsText(result.accuracyBonus)}</p>
    </div>, document.body)}
  </>;
}

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { lanes, type Lane, type Card } from "./board";

export function useCardDrag(move: (card: Card, to: Lane) => void) {
  const [drag, setDrag] = useState<Card["id"] | null>(null);
  const [over, setOver] = useState<Lane | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const moved = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Remove the floating card and native pointer listeners if the board unmounts mid-drag.
  useEffect(() => () => stop.current?.(), []);
  function begin(e: ReactPointerEvent<HTMLButtonElement>, card: Card) {
    if (!e.isPrimary || e.button !== 0) return;
    stop.current?.();
    moved.current = false;
    const button = e.currentTarget;
    const board = button.closest<HTMLElement>("[data-kanban-grid]");
    const doc = button.ownerDocument;
    const win = doc.defaultView;
    if (!board || !win) return;
    const { clientX: startX, clientY: startY, pointerId } = e;
    const rect = button.getBoundingClientRect();
    let x = startX,
      y = startY;
    let ghost: HTMLElement | null = null;
    let frame = 0;
    const target = () => {
      const section = doc.elementFromPoint(x, y)?.closest<HTMLElement>("[data-kanban-lane]");
      return section && board.contains(section)
        ? lanes.find((l) => l === section.dataset.kanbanLane)
        : undefined;
    };
    const scroll = () => {
      const bounds = board.getBoundingClientRect();
      if (y >= bounds.top && y <= bounds.bottom) {
        const dx = x < bounds.left + 36 ? -12 : x > bounds.right - 36 ? 12 : 0;
        if (dx) {
          board.scrollLeft += dx;
          setOver(target() ?? null);
        }
      }
      frame = win.requestAnimationFrame(scroll);
    };
    const track = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      x = event.clientX;
      y = event.clientY;
      if (!ghost) {
        if (Math.hypot(x - startX, y - startY) < 5) return;
        moved.current = true;
        ghost = button.cloneNode(true) as HTMLElement;
        ghost.setAttribute("aria-hidden", "true");
        ghost.inert = true;
        Object.assign(ghost.style, {
          position: "fixed",
          left: "0",
          top: "0",
          width: rect.width + "px",
          height: rect.height + "px",
          margin: "0",
          pointerEvents: "none",
          zIndex: "9999",
          transition: "none",
        });
        doc.body.append(ghost);
        setDrag(card.id);
        frame = win.requestAnimationFrame(scroll);
      }
      ghost.style.transform =
        "translate3d(" + (rect.left + x - startX) + "px," + (rect.top + y - startY) + "px,0)";
      setOver(target() ?? null);
    };
    const cancel = () => {
      stop.current = null;
      win.cancelAnimationFrame(frame);
      ghost?.remove();
      win.removeEventListener("pointermove", track);
      win.removeEventListener("pointerup", release);
      win.removeEventListener("pointercancel", cancel);
      win.removeEventListener("blur", cancel);
      win.removeEventListener("keydown", escape);
      button.removeEventListener("lostpointercapture", cancel);
      if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
      setDrag(null);
      setOver(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    const release = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      x = event.clientX;
      y = event.clientY;
      const to = ghost ? target() : undefined;
      cancel();
      if (to) move(card, to);
    };
    stop.current = cancel;
    button.setPointerCapture(pointerId);
    button.addEventListener("lostpointercapture", cancel);
    win.addEventListener("pointermove", track);
    win.addEventListener("pointerup", release);
    win.addEventListener("pointercancel", cancel);
    win.addEventListener("blur", cancel);
    win.addEventListener("keydown", escape);
  }
  return { drag, over, begin, wasDragged: () => moved.current };
}

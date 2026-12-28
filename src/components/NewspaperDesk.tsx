import { type ReactNode, useLayoutEffect, useRef } from 'react';

export type DeskPose = 'closed' | 'open-right' | 'open-left' | 'back';

export type DeskMove =
  | 'none'
  | 'flip-open'
  | 'flip-close'
  | 'flip-then-slide'
  | 'slide-then-close'
  | 'slide'
  | 'flip-over'
  | 'flip-over-from-open'
  | 'flip-back'
  | 'flip-back-to-open-right'
  | 'flip-back-to-open-left';

interface NewspaperDeskProps {
  pose: DeskPose;
  move: DeskMove;
  hidden: boolean;
  front: ReactNode;
  left: ReactNode;
  right: ReactNode;
  back: ReactNode;
  onFocusLeft: () => void;
  onFocusRight: () => void;
}

/**
 * Single physical 4-page folded broadsheet newspaper resting on the walnut desk.
 *
 * One DOM tree — no overlays, no clones, no swaps, no reloads:
 *   - Leaf 1 (hinged on center spine, left: 50% desktop / 0% mobile, origin: 0% 50%):
 *       Front face (local +3px): Page 1 — Front Page (BoardView)
 *       Back face  (local -1px): Page 2 — Ledger (PortfolioView)
 *   - Leaf 2 (flat right half when reading P1/P2/P3):
 *       Front face (local +1px): Page 3 — Mint Desk (NewsDropView)
 *       Back face  (local -4px): Page 4 — Back Page / Trade (TokenDetailView)
 *
 * Poses:
 *   - closed (`board`):         book (-25%, 0°), leaf1 (0°)    → Page 1 centered on desk
 *   - open-right (`news`):      book (0%, 0°),   leaf1 (-180°) → [Page 2 | Page 3] spread
 *   - open-left (`portfolio`):  book (0%/100%),  leaf1 (-180°) → [Page 2 | Page 3] spread
 *   - back (`token`):           book (-25%,-180°), leaf1 (0°)  → Page 4 centered face-up
 */
export function NewspaperDesk({
  pose,
  move,
  hidden,
  front,
  left,
  right,
  back,
  onFocusLeft,
  onFocusRight,
}: NewspaperDeskProps) {
  const bookRef = useRef<HTMLDivElement | null>(null);
  const frontContentRef = useRef<HTMLDivElement | null>(null);
  const leftContentRef = useRef<HTMLDivElement | null>(null);
  const rightContentRef = useRef<HTMLDivElement | null>(null);
  const backContentRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef<DeskPose>(pose);
  poseRef.current = pose;

  useLayoutEffect(() => {
    const syncHeight = () => {
      const book = bookRef.current;
      if (!book) return;
      const isDesktop = window.innerWidth >= 1024;
      const currentPose = poseRef.current;

      const frontH = frontContentRef.current?.offsetHeight || 0;
      const leftH = leftContentRef.current?.offsetHeight || 0;
      const rightH = rightContentRef.current?.offsetHeight || 0;
      const backH = backContentRef.current?.offsetHeight || 0;

      let targetH = frontH;
      if (currentPose === 'back') {
        targetH = backH;
      } else if (currentPose !== 'closed') {
        if (isDesktop) {
          targetH = Math.max(leftH, rightH);
        } else {
          targetH = currentPose === 'open-left' ? leftH : rightH;
        }
      }

      if (targetH > 0) {
        book.style.height = `${Math.ceil(targetH)}px`;
      }
    };

    syncHeight();

    const ro = new ResizeObserver(syncHeight);
    if (frontContentRef.current) ro.observe(frontContentRef.current);
    if (leftContentRef.current) ro.observe(leftContentRef.current);
    if (rightContentRef.current) ro.observe(rightContentRef.current);
    if (backContentRef.current) ro.observe(backContentRef.current);
    window.addEventListener('resize', syncHeight);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, [pose, hidden]);

  return (
    <div
      className={`np-desk-stage ${hidden ? 'hidden' : ''}`}
      data-book-pose={pose}
      data-book-move={move}
    >
      <div ref={bookRef} className="np-desk-book">
        {/* Leaf 2 (Right sheet): Page 3 (Mint Desk) on front, Page 4 (Trade Back Page) on reverse */}
        <div className="np-desk-sheet-right">
          {/* Front face: Page 3 (Mint Desk) */}
          <section
            aria-label="Mint Desk"
            aria-hidden={pose === 'closed' || pose === 'back'}
            data-focus={pose === 'open-right' ? 'true' : 'false'}
            className="np-desk-page np-desk-page--right"
            onClick={() => {
              if (pose === 'open-left') onFocusRight();
            }}
          >
            <div ref={rightContentRef} className="np-desk-page-inner">
              {right}
            </div>
            <div className="np-desk-focus-bar" aria-hidden="true" />
            <div className="np-desk-spine-shadow np-desk-spine-shadow--right" aria-hidden="true" />
            <div className="np-desk-cover-shadow" aria-hidden="true" />
          </section>

          {/* Back face: Page 4 (Back Page — Trade / Edition Detail) */}
          <section
            aria-label="Trade Page"
            aria-hidden={pose !== 'back'}
            className="np-desk-page np-desk-page--back"
          >
            <div ref={backContentRef} className="np-desk-page-inner">
              {back}
            </div>
            <div className="np-desk-spine-shadow np-desk-spine-shadow--back-page" aria-hidden="true" />
          </section>

          {/* Physical 3D paper thickness walls tying Pages 1–4 into one solid folded object */}
          <div className="np-desk-spine-wall" aria-hidden="true" />
          <div className="np-desk-fore-edge" aria-hidden="true" />
        </div>

        {/* Leaf 1 (Spine-hinged front cover): Page 1 (Front Page) on front, Page 2 (Ledger) on reverse */}
        <div className="np-desk-leaf">
          <section
            aria-label="Front Page"
            aria-hidden={pose !== 'closed'}
            className="np-desk-face np-desk-face--front"
          >
            <div ref={frontContentRef} className="np-desk-page-inner">
              {front}
            </div>
            <div className="np-desk-spine-shadow np-desk-spine-shadow--front" aria-hidden="true" />
            <div className="np-desk-light np-desk-light--front" aria-hidden="true" />
          </section>

          <section
            aria-label="Ledger"
            aria-hidden={pose === 'closed' || pose === 'back'}
            data-focus={pose === 'open-left' ? 'true' : 'false'}
            className="np-desk-face np-desk-face--back"
            onClick={() => {
              if (pose === 'open-right') onFocusLeft();
            }}
          >
            <div ref={leftContentRef} className="np-desk-page-inner">
              {left}
            </div>
            <div className="np-desk-focus-bar" aria-hidden="true" />
            <div className="np-desk-spine-shadow np-desk-spine-shadow--back" aria-hidden="true" />
            <div className="np-desk-light np-desk-light--back" aria-hidden="true" />
          </section>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, type ReactNode } from 'react';
import type { Direction } from '../nav/useScreen';
import { Button } from './Button';
import styles from './Screen.module.css';

export interface ScreenShared {
  /** Which way the visitor moved, so the screen slides in from the matching side. */
  direction: Direction;
  /** Move focus to the heading when the screen appears (not on the first page load). */
  focusOnEnter: boolean;
}

interface Props extends ScreenShared {
  id: string;
  title: string;
  /** Small line above the title, for example "Step 2 of 5". */
  kicker?: string;
  lead?: ReactNode;
  /** The welcome screen gets a larger, more open composition. */
  variant?: 'welcome';
  children: ReactNode;
  /** The Back and Next row. Omitted on the welcome screen, which has its own choices. */
  nav?: ReactNode;
}

/**
 * One screen: an entering transition, a heading that takes focus, the content, and a Back and Next row.
 * It is mounted fresh for each screen, so the transition and the focus move run once per visit.
 */
export function Screen({ id, title, kicker, lead, variant, direction, focusOnEnter, children, nav }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const navRow = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusOnEnter) heading.current?.focus({ preventScroll: true });
  }, [focusOnEnter]);

  // The Back and Next row wraps on narrow screens, so its height is measured, not assumed. The page reserves that
  // much room at the bottom when scrolling to a focused element, so focus never lands under the sticky row.
  const hasNav = Boolean(nav);
  useEffect(() => {
    const row = navRow.current;
    const root = document.documentElement;
    if (!row || typeof ResizeObserver === 'undefined') return;
    let mine = '';
    const publish = () => {
      mine = `${row.offsetHeight}px`;
      root.style.setProperty('--nav-live-h', mine);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(row);
    return () => {
      observer.disconnect();
      // Only clear the value this screen set; a screen that mounted after it owns the property now.
      if (root.style.getPropertyValue('--nav-live-h') === mine) root.style.removeProperty('--nav-live-h');
    };
  }, [hasNav]);

  return (
    <section className={styles.screen} aria-labelledby="screen-title" data-screen={id} data-dir={direction} data-variant={variant}>
      <header className={styles.head}>
        {kicker && <p className={styles.kicker}>{kicker}</p>}
        <h1 id="screen-title" ref={heading} tabIndex={-1} className={styles.title}>
          {title}
        </h1>
        {lead && <p className={styles.lead}>{lead}</p>}
      </header>
      <div className={styles.body}>{children}</div>
      {nav && (
        <div ref={navRow} className={styles.nav} data-screen-nav>
          {nav}
        </div>
      )}
    </section>
  );
}

interface NavProps {
  /** Where Back goes; omitted when there is nowhere to go back to. */
  onBack?: () => void;
  backLabel?: string;
  /** The right side: the Next button and any secondary choices beside it. */
  children?: ReactNode;
}

/** Back on the left, the way forward on the right. */
export function ScreenNav({ onBack, backLabel = 'Back', children }: NavProps) {
  return (
    <>
      <div>
        {onBack && (
          <Button variant="quiet" arrow="back" onClick={onBack}>
            {backLabel}
          </Button>
        )}
      </div>
      <div className={styles.forward}>{children}</div>
    </>
  );
}

import type { ButtonHTMLAttributes } from 'react';
import styles from './Button.module.css';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Primary is the one main action on a screen; secondary and quiet step back from it. */
  variant?: 'primary' | 'secondary' | 'quiet';
  size?: 'md' | 'lg';
  /** A drawn arrow before (back) or after (next) the label. */
  arrow?: 'next' | 'back';
}

function Arrow({ direction }: { direction: 'next' | 'back' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false" className={styles.arrow}>
      {direction === 'next' ? (
        <path d="M3 8h10m0 0L9 4m4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M13 8H3m0 0 4-4M3 8l4 4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function Button({ variant = 'secondary', size = 'md', arrow, className, children, type = 'button', ...rest }: Props) {
  const cls = [styles.button, styles[variant], size === 'lg' ? styles.lg : '', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} {...rest}>
      {arrow === 'back' && <Arrow direction="back" />}
      {children}
      {arrow === 'next' && <Arrow direction="next" />}
    </button>
  );
}

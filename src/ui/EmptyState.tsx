import { Button } from './Button';
import styles from './EmptyState.module.css';

interface Props {
  title: string;
  text: string;
  /** The first action: what to press to get something here. */
  action: string;
  onAction: () => void;
}

/** What belongs on a screen that has nothing yet, and how to get it. */
export function EmptyState({ title, text, action, onAction }: Props) {
  return (
    <div className={styles.empty}>
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.text}>{text}</p>
      <div>
        <Button onClick={onAction}>{action}</Button>
      </div>
    </div>
  );
}

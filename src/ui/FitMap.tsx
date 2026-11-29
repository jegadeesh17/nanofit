import { Fragment, type MouseEvent } from 'react';
import type { FitMapGroup, FitMapRow } from '../samples/fitMap';
import { Button } from './Button';
import { VERDICT_TEXT } from './VerdictBlock';
import styles from './FitMap.module.css';

interface Props {
  groups: FitMapGroup[];
  /** Open a sample's recorded result. */
  onOpen: (id: string) => void;
}

const COLUMNS = 7;

const countText = (n: number) => `${n} ${n === 1 ? 'sample' : 'samples'}`;

/** The verdict as text, with a break allowed after each underscore so a long mode name can wrap on a narrow screen. */
function VerdictChip({ row }: { row: FitMapRow }) {
  const parts = VERDICT_TEXT[row.verdict].split('_');
  return (
    <span className={`${styles.chip} mono`}>
      {parts.map((part, i) => (
        <Fragment key={part}>
          {part}
          {i < parts.length - 1 && (
            <>
              _<wbr />
            </>
          )}
        </Fragment>
      ))}
    </span>
  );
}

/** A score as its number, then a bar the same proportion of a fixed track. The bar is decoration; the number is the value. */
function Score({ value }: { value: number }) {
  return (
    <>
      <span className={`${styles.score} num`}>{value}%</span>
      <span className={styles.track} aria-hidden="true">
        <span className={styles.fill} style={{ width: `${value}%` }} />
      </span>
    </>
  );
}

/**
 * The ten bundled samples as one read-only table, grouped by recorded verdict. There is no sorting, filtering or
 * search: the only control in a row is "Open result". Scores are numbers first; the bars repeat them for the eye.
 */
export function FitMap({ groups, onOpen }: Props) {
  return (
    <table className={styles.table}>
      <caption className="sr-only">Recorded Nano and cloud scores for each bundled sample, grouped by verdict</caption>
      <thead className={styles.head}>
        <tr>
          <th scope="col">Sample</th>
          <th scope="col">Task type</th>
          <th scope="col">Nano</th>
          <th scope="col">Cloud</th>
          <th scope="col">Gap</th>
          <th scope="col">Verdict</th>
          <th scope="col">
            <span className="sr-only">Action</span>
          </th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody key={group.verdict} className={styles.group}>
          <tr className={styles.groupRow}>
            <th scope="rowgroup" colSpan={COLUMNS} className={styles.groupName}>
              {group.heading} ({countText(group.rows.length)})
            </th>
          </tr>
          {group.rows.map((row) => (
            <tr key={row.id} className={styles.row}>
              <th scope="row" className={styles.name}>
                {row.name}
              </th>
              <td className={styles.type}>{row.taskType}</td>
              <td className={styles.cell} data-label="Nano">
                <Score value={row.nanoScore} />
              </td>
              <td className={styles.cell} data-label="Cloud">
                <Score value={row.cloudScore} />
              </td>
              <td className={`${styles.gap} num`} data-label="Gap">
                {row.gapLabel}
              </td>
              <td className={styles.verdict}>
                <VerdictChip row={row} />
              </td>
              <td className={styles.action}>
                <Button aria-label={`Open result: ${row.name}`} onClick={() => onOpen(row.id)}>
                  Open result
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}

interface LinkProps {
  href: string;
  onOpen: () => void;
  children: string;
  className?: string;
}

/**
 * A link to the fit map. A plain left click opens it inside the app; a click with a modifier key, or a middle click,
 * keeps the browser's own behaviour (a new tab), because the address alone shows the fit map.
 */
export function FitMapLink({ href, onOpen, children, className }: LinkProps) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  };
  return (
    <a href={href} onClick={onClick} className={[styles.link, className].filter(Boolean).join(' ')}>
      {children}
    </a>
  );
}

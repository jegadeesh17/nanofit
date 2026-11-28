import { useId, useState } from 'react';
import { answerText, MARK_LABEL, type CaseRowData, type RowSide } from '../run/view';
import { Mark } from './Mark';
import styles from './CaseRow.module.css';

export function Chevron({ open }: { open: boolean }) {
  return (
    <svg className={`${styles.chevron} ${open ? styles.chevronOpen : ''}`} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const truncate = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);

export interface HelpLink {
  reason: string;
  url?: string;
}

interface Props {
  row: CaseRowData;
  nanoHelp: HelpLink | null;
  cloudModel: string;
}

function AnswerPane({ title, engine, side, help }: { title: string; engine: string; side: RowSide; help: HelpLink | null }) {
  const unavailable = side.mark === 'unavailable';
  const timeoutNote = side.output?.status === 'timeout' ? side.output.message : undefined;
  const label = timeoutNote ? `${MARK_LABEL[side.mark]}: ${timeoutNote}` : side.label;
  return (
    <div className={styles.answer} data-side={title}>
      <h4 className={styles.answerTitle}>
        <span className={styles.which}>{title}</span> <span className={styles.engine}>{engine}</span>
      </h4>
      <p>
        <Mark kind={side.mark} label={label} />
      </p>
      {unavailable && help ? (
        <p className={styles.reason}>
          {help.reason}
          {help.url && (
            <>
              {' '}
              <a href={help.url} target="_blank" rel="noreferrer">
                How to enable Nano
              </a>
            </>
          )}
        </p>
      ) : (
        <pre className={styles.text}>{answerText(side)}</pre>
      )}
    </div>
  );
}

/** One case: a collapsed audit row that expands to the full input and both answers side by side. */
export function CaseRow({ row, nanoHelp, cloudModel }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const number = row.index + 1;

  return (
    <li className={styles.row} data-case={number}>
      <h3 className={styles.heading}>
        <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
          <span className={`${styles.number} num`}>Case {number}</span>
          <span className={styles.input}>{truncate(row.input, 160)}</span>
          <span className={styles.marks}>
            <span className={styles.markCell}>
              <span className={styles.markSide}>On-device</span>
              <Mark kind={row.nano.mark} label={row.nano.label} compact />
            </span>
            <span className={styles.markCell}>
              <span className={styles.markSide}>Cloud</span>
              <Mark kind={row.cloud.mark} label={row.cloud.label} compact />
            </span>
          </span>
          <Chevron open={open} />
        </button>
      </h3>
      <div id={panelId} className={styles.panel} hidden={!open}>
        <div className={styles.facts}>
          <div>
            <h4 className={styles.factTitle}>Input</h4>
            <pre className={styles.longText}>{row.input}</pre>
          </div>
          <div>
            <h4 className={styles.factTitle}>Expected</h4>
            <pre className={styles.longText}>{row.expected}</pre>
          </div>
        </div>
        <div className={styles.answers}>
          <AnswerPane title="On-device" engine="Gemini Nano" side={row.nano} help={nanoHelp} />
          <AnswerPane title="Cloud" engine={cloudModel} side={row.cloud} help={null} />
        </div>
      </div>
    </li>
  );
}

interface ListProps {
  rows: CaseRowData[];
  nanoHelp: HelpLink | null;
  cloudModel: string;
}

/** The case rows as one ruled list. */
export function CaseList({ rows, nanoHelp, cloudModel }: ListProps) {
  return (
    <ul className={styles.list}>
      {rows.map((r) => (
        <CaseRow key={r.index} row={r} nanoHelp={nanoHelp} cloudModel={cloudModel} />
      ))}
    </ul>
  );
}

interface SectionProps extends ListProps {
  id: string;
  title: string;
  summary?: string;
  empty?: string;
}

/** A titled list of cases, with a sentence in its place when there are none. */
export function CaseSection({ id, title, summary, rows, nanoHelp, cloudModel, empty }: SectionProps) {
  const headingId = `${id}-heading`;

  return (
    <section aria-labelledby={headingId} id={id}>
      <h2 id={headingId} className={styles.sectionTitle}>
        <span>{title}</span>
        {summary && <span className={styles.summary}>{summary}</span>}
      </h2>
      {rows.length === 0 ? <p className={styles.empty}>{empty}</p> : <CaseList rows={rows} nanoHelp={nanoHelp} cloudModel={cloudModel} />}
    </section>
  );
}

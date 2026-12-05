import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./result-pages.module.css";

export const pageSize = 50;

export function pageIndex(value: number, count: number) {
  if (!Number.isSafeInteger(value) || value < 0 || !count) return 0;
  return Math.min(value, count - 1);
}

export function ResultPages({ label, index, count, onChange }: {
  label: string;
  index: number;
  count: number;
  onChange: (index: number) => void;
}) {
  if (count < 2) return null;
  return (
    <div className={`result-pages ${styles.pager}`} role="group" aria-label={label}>
      <button type="button" aria-label="Previous page" title="Previous page"
        disabled={!index} onClick={() => onChange(index - 1)}>
        <ChevronLeft aria-hidden="true" size={17} />
      </button>
      <span className={styles.jump} title="Go to page">
        <span aria-hidden="true"><strong>{index + 1}</strong> / {count}</span>
        <ChevronDown aria-hidden="true" size={13} />
        <select aria-label="Page" value={index} onChange={(event) => onChange(Number(event.target.value))}>
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={i}>Page {i + 1} of {count}</option>
          ))}
        </select>
      </span>
      <button type="button" aria-label="Next page" title="Next page"
        disabled={index + 1 === count} onClick={() => onChange(index + 1)}>
        <ChevronRight aria-hidden="true" size={17} />
      </button>
    </div>
  );
}

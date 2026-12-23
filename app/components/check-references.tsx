import { APP_REQUIREMENT_NOTE, type CheckReference } from "../lib/accessibility-checks";

/**
 * Links to the standards behind a check. They open in a new tab so leaving
 * doesn't clear a manual review in progress.
 */
export default function CheckReferences({ references }: { references: CheckReference[] }) {
  if (references.length === 0) return <p>{APP_REQUIREMENT_NOTE}</p>;
  return (
    <ul className="check-about-references">
      {references.map((reference) => (
        <li key={reference.label}>
          <a href={reference.href} rel="noopener noreferrer" target="_blank">
            {reference.label}
            <span className="sr-only"> (opens in a new tab)</span>
            <span aria-hidden="true"> ↗</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

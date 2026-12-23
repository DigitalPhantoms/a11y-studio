import type { CheckResult, CheckStatus } from "../lib/accessibility-checks";
import CheckReferences from "./check-references";

export const STATUS_LABELS: Record<CheckStatus, string> = {
  pass: "Passed",
  issue: "Needs attention",
  review: "Review",
  "not-applicable": "Not applicable",
};

const STATUS_ICONS: Record<CheckStatus, string> = {
  pass: "✓",
  issue: "!",
  review: "•",
  "not-applicable": "–",
};

export function CheckIcon({ status }: { status: CheckStatus }) {
  return (
    <span className={`result-icon result-icon-${status}`} aria-hidden="true">
      {STATUS_ICONS[status]}
    </span>
  );
}

/**
 * Automated check results, each with what it checks, what it can't confirm,
 * and the standards it comes from. Shared by the document checker and the
 * PDF audit, so a result means the same thing on both.
 */
export default function CheckResultList({ checks }: { checks: CheckResult[] }) {
  return (
    <ul className="check-list">
      {checks.map((check) => (
        <li className="check-row" key={check.id}>
          <CheckIcon status={check.status} />
          <div>
            <h3>{check.title}</h3>
            <p>{check.detail}</p>
            <details className="disclosure check-about">
              <summary>
                About this check
                <span className="sr-only">: {check.title}</span>
              </summary>
              <dl>
                <dt>What it checks</dt>
                <dd>{check.about.checks}</dd>
                <dt>What it can’t confirm</dt>
                <dd>{check.about.limits}</dd>
                <dt>Based on</dt>
                <dd>
                  <CheckReferences references={check.about.references} />
                </dd>
              </dl>
            </details>
          </div>
          <span className={`status-label status-${check.status}`}>
            {STATUS_LABELS[check.status]}
          </span>
        </li>
      ))}
    </ul>
  );
}

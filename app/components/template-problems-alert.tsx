"use client";

import type { TemplateSaveProblem } from "../lib/template-validation";

const visibleElement = (id: string | undefined) => {
  const element = id ? document.getElementById(id) : null;
  return element && element.getClientRects().length > 0 ? element : null;
};

/**
 * Moves focus to the field to fix. The field may be in another tab or a closed
 * block, so `onReveal` shows it first, and focus follows once it has loaded. A
 * table caption only exists inside the table dialog, so that is opened too.
 */
function goToProblem(
  problem: TemplateSaveProblem,
  onReveal: (problem: TemplateSaveProblem) => void,
) {
  onReveal(problem);
  let dialogOpened = false;
  let framesLeft = 120; // About two seconds.
  const waitForField = () => {
    const field = visibleElement(problem.fieldId);
    if (field) {
      field.scrollIntoView({ block: "center" });
      field.focus();
      return;
    }
    const opener = dialogOpened ? null : visibleElement(problem.openerId);
    if (opener) {
      dialogOpened = true;
      // The dialog returns focus to whatever was focused when it opened.
      opener.focus();
      opener.click();
    }
    if (framesLeft-- > 0) requestAnimationFrame(waitForField);
  };
  requestAnimationFrame(waitForField);
}

/**
 * The problems that stop a template being saved or a document being exported,
 * each a link to the field to fix. Renders nothing when there are none.
 */
export default function TemplateProblemsAlert({
  problems,
  action,
  onReveal,
}: {
  problems: TemplateSaveProblem[];
  /** What the problems block, e.g. "saving or downloading this template". */
  action: string;
  /** Shows the part of the editor that holds the problem's field. */
  onReveal: (problem: TemplateSaveProblem) => void;
}) {
  if (problems.length === 0) return null;
  return (
    <div className="storage-alert" role="alert">
      <p>
        Fix {problems.length === 1 ? "this problem" : "these problems"} before{" "}
        {action}:
      </p>
      <ul>
        {problems.map((problem) => (
          <li key={problem.fieldId ?? problem.message}>
            {problem.fieldId ? (
              <a
                href={`#${problem.openerId ?? problem.fieldId}`}
                onClick={(event) => {
                  event.preventDefault();
                  goToProblem(problem, onReveal);
                }}
              >
                {problem.message}
              </a>
            ) : (
              problem.message
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

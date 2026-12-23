# wcag-audit

Runs accessibility compliance checks against rendered DOM using axe-core. Verifies WCAG 2.1 AA compliance, heading hierarchy, skip links, focus order, color contrast, and ARIA APG patterns.

## Trigger
Model-invoked. Use when:
- Testing a new component or page for accessibility
- Fixing accessibility bugs (contrast, semantics, focus)
- Validating skip links, keyboard navigation
- Before shipping a feature to verify WCAG compliance

## Implementation
1. Install axe-core (if not present): `npm install --save-dev @axe-core/playwright`
2. Create `.claude/skills/wcag-audit/SKILL.md` with this file
3. Create `.claude/skills/wcag-audit/index.mjs` to run checks

## Skill Steps
When invoked:
1. Identify component/page under test (from diff, file path, or URL)
2. Write a minimal Puppeteer/Playwright script to render the target
3. Run axe-core scan against the rendered DOM
4. Report violations by WCAG criteria (color contrast, semantic structure, ARIA, keyboard access)
5. For failing tests, suggest specific fixes with line numbers

## Example Output
```
❌ WCAG 2.1 AA Violations
├─ color-contrast (critical)
│  └─ Button.tsx:42 - Text contrast 3.5:1 < 4.5:1 required
├─ heading-order (serious)
│  └─ page.tsx:15 - h3 follows h1 (missing h2)
├─ aria-required-attr (critical)
│  └─ Dialog.tsx:8 - <dialog> missing role="alertdialog"
└─ keyboard-trap (serious)
   └─ Modal.tsx:103 - Tab key does not escape modal
```

## Configuration
Runs against:
- Current branch's rendered pages (via Puppeteer/Playwright pointing to localhost:3000)
- Component storybook or isolated test fixture
- Production URL (optional, for regression)

## Notes
- Requires `npm run dev` or `npm run build` running to test against localhost
- Skips axe rules not applicable to Next.js (e.g., ARIA landmark checks for SPAs)
- Integrates with existing test suite (Jest/Playwright fixtures)

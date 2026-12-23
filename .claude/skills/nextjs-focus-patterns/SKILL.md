# nextjs-focus-patterns

Encodes this repo's conventions for focus management during route changes, modal/dialog interactions, and keyboard-only test fixtures. Verifies focus behavior meets WCAG 2.1 and improves keyboard accessibility.

## Trigger
Model-invoked. Use when:
- Building or testing focus traps in modals/dialogs
- Implementing route-change focus management
- Writing keyboard-only Playwright tests
- Reviewing focus management code
- Testing against keyboard-only users

## Conventions

### Route-Change Focus Management
After client-side navigation (Next.js `useRouter.push()`):
- Focus moves to skip link *or* main content heading (configurable per page)
- Never remains on the trigger link that initiated navigation
- Skip link is always first focusable element (position: fixed, offscreen)
- Uses `useEffect` with `ref.current?.focus()` or `.scrollIntoView({ behavior: 'smooth' })`

**Example pattern:**
```tsx
useEffect(() => {
  if (pathname !== prevPathname) {
    const mainContent = document.querySelector('[data-focus-target="main"]');
    mainContent?.focus();
    mainContent?.scrollIntoView({ behavior: 'smooth' });
  }
}, [pathname]);
```

### Modal/Dialog Focus Traps
When modal opens:
1. Focus moves into modal (first focusable element or explicit trap)
2. Focus stays within modal (Tab/Shift+Tab cycle, ESC closes)
3. Focus returns to trigger element on close
4. Uses `<dialog>` element with `showModal()` or Radix `<Dialog>` with `autoFocus`

**Example pattern:**
```tsx
<Dialog open={isOpen} onOpenChange={setIsOpen}>
  <DialogContent onEscapeKeyDown={() => setIsOpen(false)}>
    <DialogTitle ref={titleRef}>Modal Title</DialogTitle>
    {/* Content here */}
    <button onClick={() => setIsOpen(false)}>Close</button>
  </DialogContent>
</Dialog>
```

### Keyboard-Only Test Fixtures
Playwright tests for keyboard navigation use:
- `page.keyboard.press('Tab')` to move focus forward
- `page.keyboard.press('Shift+Tab')` to move focus backward
- `page.keyboard.press('Enter')` or `page.keyboard.press('Space')` to activate
- `page.keyboard.press('Escape')` to close modals
- Never use mouse events in a11y test flows

**Example test:**
```typescript
test('modal focus trap', async ({ page }) => {
  await page.goto('/page-with-modal');
  
  // Open modal via keyboard
  await page.keyboard.press('Tab'); // Focus trigger button
  await page.keyboard.press('Enter'); // Open modal
  
  // Verify focus is in modal
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
  expect(focused).toBe('modal-title');
  
  // Tab through modal elements
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  
  // Close with ESC
  await page.keyboard.press('Escape');
  expect(await page.locator('[role="dialog"]').isVisible()).toBe(false);
});
```

## Skill Steps
When invoked:
1. Identify component/page with focus requirements
2. Check for skip link (must be first focusable, offscreen by default)
3. Verify route-change focus management (useEffect + ref.focus())
4. If modal/dialog present:
   - Confirm focus trap on open (first focusable element)
   - Verify ESC closes modal and returns focus
   - Test Tab/Shift+Tab cycles within modal
5. Write or update Playwright test for keyboard-only flow
6. Suggest focus management improvements

## Testing Checklist
- [ ] Skip link is first tab stop, moves focus to main content
- [ ] After route navigation, focus is predictable and visible
- [ ] Modal opens with focus inside (not outside)
- [ ] Tab key cycles within modal, doesn't escape
- [ ] Shift+Tab cycles backward without leaving modal
- [ ] ESC key closes modal and restores focus to trigger
- [ ] All interactive elements reachable via keyboard only

## Notes
- Integrates with existing Next.js `useRouter` patterns
- Works with native `<dialog>` or Radix UI `<Dialog>`
- Assumes Tailwind CSS for styling (`.sr-only` for skip links)
- Keyboard tests use Puppeteer or Playwright fixtures

#!/usr/bin/env node
/**
 * nextjs-focus-patterns skill
 * Encodes focus management conventions for route changes, modals, and keyboard tests
 * Model-invoked skill for keyboard accessibility verification
 */

import fs from 'fs';
import path from 'path';

/**
 * Check and enforce Next.js focus management patterns
 * Verifies skip links, route-change focus, modal focus traps
 */
export async function nextjsFocusPatterns(context) {
  const { fileChanged, branch } = context;

  console.log('⌨️  Checking Next.js focus management patterns...\n');

  const findings = [];

  // Check for skip link
  findings.push(...checkSkipLink());

  // Check route-change focus management
  if (hasRouterUsage(fileChanged)) {
    findings.push(...checkRouteFocusManagement(fileChanged));
  }

  // Check modal/dialog focus traps
  if (hasModalUsage(fileChanged)) {
    findings.push(...checkModalFocusTrap(fileChanged));
  }

  // Report findings
  if (findings.length === 0) {
    console.log('✅ All focus management patterns verified!\n');
    return;
  }

  console.log(`⚠️  ${findings.length} focus management issue(s) found:\n`);
  findings.forEach((f, i) => {
    console.log(`${i + 1}. ${f.title}`);
    console.log(`   ${f.description}\n`);
  });

  console.log('📋 Checklist:');
  console.log('  [ ] Skip link is first focusable element');
  console.log('  [ ] Route navigation moves focus to main content');
  console.log('  [ ] Modal open focuses inside modal (not outside)');
  console.log('  [ ] Modal Tab/Shift+Tab cycles correctly');
  console.log('  [ ] Modal ESC closes and restores focus\n');
}

function checkSkipLink() {
  const findings = [];
  const layoutFile = 'src/app/layout.tsx';

  if (!fs.existsSync(layoutFile)) {
    return findings;
  }

  const content = fs.readFileSync(layoutFile, 'utf-8');

  if (!content.includes('skip') && !content.includes('sr-only')) {
    findings.push({
      title: 'Missing skip link',
      description: 'Layout should include a skip link to main content. Use <a href="#main-content" className="sr-only">Skip to main content</a>'
    });
  }

  return findings;
}

function hasRouterUsage(files = []) {
  if (!files?.length) return false;
  return files.some(f =>
    f.includes('.tsx') || f.includes('.ts')
  );
}

function checkRouteFocusManagement(files = []) {
  const findings = [];

  files?.forEach(file => {
    if (!file.includes('.tsx')) return;
    if (!fs.existsSync(file)) return;

    const content = fs.readFileSync(file, 'utf-8');

    if (content.includes('useRouter') && !content.includes('.focus()')) {
      findings.push({
        title: `Missing focus management in ${path.basename(file)}`,
        description: 'Route changes should update focus. Add: useEffect(() => { mainContentRef?.current?.focus(); }, [pathname]);'
      });
    }
  });

  return findings;
}

function hasModalUsage(files = []) {
  if (!files?.length) return false;
  return files.some(f =>
    f.toLowerCase().includes('modal') ||
    f.toLowerCase().includes('dialog')
  );
}

function checkModalFocusTrap(files = []) {
  const findings = [];

  files?.forEach(file => {
    if (!fs.existsSync(file)) return;

    const content = fs.readFileSync(file, 'utf-8');
    const fileName = path.basename(file);

    // Check for modal/dialog element
    if (!content.includes('<dialog') && !content.includes('Dialog')) {
      return;
    }

    // Check for focus trap
    if (!content.includes('autoFocus') && !content.includes('.focus()')) {
      findings.push({
        title: `Missing focus trap in ${fileName}`,
        description: 'Modal should focus on first element when opened. Use autoFocus or ref.current?.focus() on mount.'
      });
    }

    // Check for ESC handling
    if (!content.includes('Escape') && !content.includes('onKeyDown')) {
      findings.push({
        title: `Missing ESC key handler in ${fileName}`,
        description: 'Modal should close on ESC key. Add onKeyDown handler or use Radix Dialog which handles this.'
      });
    }
  });

  return findings;
}

export default nextjsFocusPatterns;

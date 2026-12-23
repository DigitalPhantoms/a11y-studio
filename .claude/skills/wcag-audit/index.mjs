#!/usr/bin/env node
/**
 * wcag-audit skill
 * Runs axe-core accessibility checks against rendered DOM
 * Model-invoked skill for WCAG 2.1 AA compliance verification
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';

const execAsync = promisify(exec);

/**
 * Run accessibility audit using axe-core with Playwright
 * Checks WCAG 2.1 AA compliance on rendered component/page
 */
export async function wcagAudit(context) {
  const { fileChanged, branch } = context;

  console.log('🔍 Starting WCAG 2.1 AA audit...\n');

  // Check if axe-core is installed
  try {
    await execAsync('npm list @axe-core/playwright');
  } catch {
    console.warn('⚠️  @axe-core/playwright not found. Install with:');
    console.warn('   npm install --save-dev @axe-core/playwright');
    console.log('\nTo run full audit after install, re-invoke this skill.\n');
    return;
  }

  // Identify component under test from changed files
  const componentPath = fileChanged?.[0] || 'src/components';
  console.log(`📄 Testing: ${componentPath}`);
  console.log('🌐 Ensure localhost:3000 is running (npm run dev)\n');

  // Create temporary test script
  const testScript = generatePlaywrightScript(componentPath);
  const scriptPath = path.join(process.cwd(), '.tmp-a11y-audit.mjs');
  fs.writeFileSync(scriptPath, testScript);

  try {
    console.log('⏳ Running axe-core scan...\n');
    const { stdout, stderr } = await execAsync(`npx tsx ${scriptPath}`);

    if (stdout) console.log(stdout);
    if (stderr) console.error('⚠️ ', stderr);

    console.log('\n✅ Audit complete. Review results above.\n');
  } catch (error) {
    console.error('❌ Audit failed:', error.message);
    console.log('\nCommon fixes:');
    console.log('  • npm run dev (is the dev server running?)');
    console.log('  • npm install --save-dev @axe-core/playwright');
  } finally {
    // Cleanup
    if (fs.existsSync(scriptPath)) fs.unlinkSync(scriptPath);
  }
}

/**
 * Generate Playwright script to run axe-core scan
 */
function generatePlaywrightScript(targetPath) {
  return `
import { chromium } from 'playwright';
import { injectAxe, checkA11y, getViolations } from 'axe-playwright';

const browser = await chromium.launch();
const page = await browser.newPage();

try {
  // Navigate to localhost (adjust path as needed)
  await page.goto('http://localhost:3000');

  // Inject and run axe
  await injectAxe(page);
  await checkA11y(page, null, {
    detailedReport: true,
    detailedReportOptions: { html: false }
  });

  const violations = await getViolations(page);

  if (violations.length === 0) {
    console.log('✅ No WCAG 2.1 AA violations found!');
  } else {
    console.log('❌ WCAG 2.1 AA Violations Found:\\n');
    violations.forEach(v => {
      console.log(\`\${v.id} (\${v.impact}):\`);
      console.log(\`  Help: \${v.help}\`);
      console.log(\`  Nodes: \${v.nodes.length}\`);
      v.nodes.slice(0, 2).forEach(n => {
        console.log(\`    - \${n.html.substring(0, 60)}...\`);
      });
      console.log();
    });
  }
} finally {
  await browser.close();
}
`;
}

export default wcagAudit;

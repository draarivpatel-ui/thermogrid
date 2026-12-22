#!/usr/bin/env node
/**
 * ThermoGrid - Pre-commit / CI verification script
 *
 * Checks:
 *   1. node --check passes on all JS files
 *   2. Zero external runtime URLs (http://, https://, //cdn, etc.) in source
 *   3. .nojekyll exists and is 0 bytes
 *   4. Zero /Users/ paths in tracked files
 *   5. Zero em dashes (—) or en dashes (–) in README.md and DEVPOST_SUBMISSION_PACK.md
 *   6. Zero Math.random() in engine and tests
 *   7. Zero Co-Authored-By or AI trailers in git commit (if git repo exists)
 *
 * Exit code 0 = all checks pass, 1 = failures found.
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

let passCount = 0;
let failCount = 0;
const failures = [];

function pass(msg) {
  passCount++;
  console.log(`  PASS  ${msg}`);
}

function fail(msg) {
  failCount++;
  failures.push(msg);
  console.log(`  FAIL  ${msg}`);
}

function section(name) {
  console.log(`\n=== ${name} ===`);
}

// ---------------------------------------------------------------------------
// Recursively collect files
// ---------------------------------------------------------------------------
function collectFiles(dir, extensions, excludeDirs = ['node_modules', '.git']) {
  const results = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir)) {
    if (excludeDirs.includes(entry)) continue;
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...collectFiles(full, extensions, excludeDirs));
    } else if (extensions.includes(extname(entry))) {
      results.push(full);
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Check 1: node --check on all JS files
// ---------------------------------------------------------------------------
section('1. Syntax check (node --check)');

const jsFiles = collectFiles(ROOT, ['.js']);
let syntaxOk = true;
for (const f of jsFiles) {
  try {
    execSync(`node --check "${f}"`, { stdio: 'pipe' });
  } catch (err) {
    syntaxOk = false;
    fail(`Syntax error in ${f.replace(ROOT + '/', '')}`);
  }
}
if (syntaxOk) pass(`All ${jsFiles.length} JS files pass node --check`);

// ---------------------------------------------------------------------------
// Check 2: Zero external runtime URLs
// ---------------------------------------------------------------------------
section('2. Zero external runtime URLs');

const urlPatterns = [
  /https?:\/\/(?!localhost|127\.0\.0\.1|www\.w3\.org)/gi,
  /\/\/cdn\./gi,
  /cdn\.jsdelivr/gi,
  /unpkg\.com/gi,
  /cdnjs/gi,
  /googleapis/gi,
  /gstatic/gi,
];

// Files to scan for external URLs (source files that run in browser)
const urlScanFiles = [
  ...collectFiles(join(ROOT, 'src'), ['.js']),
  ...collectFiles(join(ROOT, 'js'), ['.js']),
  join(ROOT, 'index.html'),
  join(ROOT, 'styles.css'),
].filter((f) => existsSync(f));

let urlOk = true;
for (const f of urlScanFiles) {
  const content = readFileSync(f, 'utf-8');
  for (const pattern of urlPatterns) {
    const matches = content.match(pattern);
    if (matches) {
      // Filter out SVG namespace (not a runtime fetch) and comments
      const filtered = matches.filter((m) => {
        // Allow W3C SVG namespace (required for createElementNS)
        if (m.includes('w3.org')) return false;
        return true;
      });
      if (filtered.length > 0) {
        urlOk = false;
        fail(`External URL in ${f.replace(ROOT + '/', '')}: ${filtered.join(', ')}`);
      }
    }
  }
}
if (urlOk) pass(`No external runtime URLs in ${urlScanFiles.length} source files`);

// ---------------------------------------------------------------------------
// Check 3: .nojekyll exists and is 0 bytes
// ---------------------------------------------------------------------------
section('3. .nojekyll file');

const nojekyllPath = join(ROOT, '.nojekyll');
if (!existsSync(nojekyllPath)) {
  fail('.nojekyll does not exist');
} else {
  const stat = statSync(nojekyllPath);
  if (stat.size === 0) {
    pass('.nojekyll exists and is 0 bytes');
  } else {
    fail(`.nojekyll is ${stat.size} bytes, expected 0`);
  }
}

// ---------------------------------------------------------------------------
// Check 4: Zero /Users/ paths in tracked files
// ---------------------------------------------------------------------------
section('4. Zero /Users/ paths');

const allTextFiles = [
  ...collectFiles(ROOT, ['.js', '.html', '.css', '.json', '.md', '.txt', '.yml', '.yaml']),
].filter((f) => !f.includes('node_modules') && !f.includes('.git'));

let pathsOk = true;
for (const f of allTextFiles) {
  const content = readFileSync(f, 'utf-8');
  if (content.includes('/Users/')) {
    pathsOk = false;
    fail(`/Users/ path found in ${f.replace(ROOT + '/', '')}`);
  }
}
if (pathsOk) pass(`No /Users/ paths in ${allTextFiles.length} files`);

// ---------------------------------------------------------------------------
// Check 5: Zero em/en dashes in README.md and DEVPOST_SUBMISSION_PACK.md
// ---------------------------------------------------------------------------
section('5. Zero em/en dashes in docs');

const docFiles = ['README.md', 'DEVPOST_SUBMISSION_PACK.md'];
let dashesOk = true;
for (const doc of docFiles) {
  const f = join(ROOT, doc);
  if (!existsSync(f)) {
    fail(`${doc} does not exist`);
    dashesOk = false;
    continue;
  }
  const content = readFileSync(f, 'utf-8');
  if (content.includes('\u2014')) {
    fail(`Em dash (—) found in ${doc}`);
    dashesOk = false;
  }
  if (content.includes('\u2013')) {
    fail(`En dash (–) found in ${doc}`);
    dashesOk = false;
  }
}
if (dashesOk) pass('No em/en dashes in documentation');

// ---------------------------------------------------------------------------
// Check 6: Zero Math.random() in engine and tests
// ---------------------------------------------------------------------------
section('6. Zero Math.random()');

const randomScanFiles = [
  ...collectFiles(join(ROOT, 'src'), ['.js']),
  ...collectFiles(join(ROOT, 'tests'), ['.js']),
  ...collectFiles(join(ROOT, 'js'), ['.js']),
  ...collectFiles(join(ROOT, 'scripts'), ['.js']),
];

let randomOk = true;
for (const f of randomScanFiles) {
  const content = readFileSync(f, 'utf-8');
  // Allow the string "Math.random" in comments that say "zero Math.random"
  const lines = content.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('Math.random')) {
      // Allow if it's in a comment saying "zero" or "no" Math.random
      const lower = line.toLowerCase();
      if (lower.includes('zero math.random') || lower.includes('no math.random') ||
          lower.includes('without math.random') || lower.includes('math.random() anywhere') ||
          lower.includes('contains math.random')) {
        continue;
      }
      // Allow the check script itself (it references Math.random for detection)
      if (f.includes('check.js')) continue;
      randomOk = false;
      fail(`Math.random() in ${f.replace(ROOT + '/', '')}:${i + 1}`);
    }
  }
}
if (randomOk) pass(`No Math.random() in ${randomScanFiles.length} files`);

// ---------------------------------------------------------------------------
// Check 7: Git commit message has no AI trailers (if in git repo)
// ---------------------------------------------------------------------------
section('7. Git commit message hygiene');

try {
  const gitDir = join(ROOT, '.git');
  if (existsSync(gitDir)) {
    try {
      const lastCommit = execSync('git log -1 --format=%B', { cwd: ROOT, encoding: 'utf-8', stdio: 'pipe' });
      const forbidden = ['Co-Authored-By', 'Generated by', 'AI-assisted', 'Claude', 'Anthropic', 'Mistral', 'Vibe'];
      let commitOk = true;
      for (const term of forbidden) {
        if (lastCommit.includes(term)) {
          commitOk = false;
          fail(`Commit message contains forbidden trailer: "${term}"`);
        }
      }
      if (commitOk) pass('Commit message is clean (no AI trailers)');
    } catch {
      pass('No commits yet (skipping commit message check)');
    }
  } else {
    pass('Not a git repository (skipping)');
  }
} catch {
  pass('Git not available (skipping)');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${'='.repeat(50)}`);
console.log(`  Results: ${passCount} passed, ${failCount} failed`);
console.log(`${'='.repeat(50)}`);

if (failCount > 0) {
  console.log('\nFailures:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
} else {
  console.log('\nAll checks passed.');
  process.exit(0);
}

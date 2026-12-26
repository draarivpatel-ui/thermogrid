/**
 * ThermoGrid - Convergence, Presets, and Export Tests
 * Deterministic: zero Math.random(). Run with: node --test tests/
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateOrder,
  runConvergenceStudy,
  compareOrder,
  richardsonExtrapolate,
  formatConvergenceTable,
} from '../src/engine/convergence.js';
import {
  PRESETS,
  getPreset,
  listPresets,
  getPresetsByEngine,
  CPU_DIE_HOTSPOT,
  FOURIER_EIGENMODE,
  DOUBLE_SLIT,
  SYMPLECTIC_DRIFT_AUDIT,
} from '../src/engine/presets.js';
import {
  gridToCSV,
  historyToCSV,
  nbodyHistoryToCSV,
  nbodyPositionsToCSV,
  toJSON,
  gridToJSON,
  generateReport,
  heatVerificationSection,
  waveVerificationSection,
  nbodyVerificationSection,
} from '../src/engine/export.js';
import { Heat2D, createGrid } from '../src/engine/heat2d.js';
import { Wave2D } from '../src/engine/wave2d.js';
import { NBodySimulation, makeKeplerCircular } from '../src/engine/nbody.js';

// ---------------------------------------------------------------------------
// Convergence: estimateOrder
// ---------------------------------------------------------------------------

describe('estimateOrder', () => {
  test('perfect O(h) convergence gives p=1', () => {
    // errors halve when h halves: e = C*h
    const errors = [0.4, 0.2, 0.1, 0.05];
    const orders = estimateOrder(errors);
    for (const p of orders) {
      assert.ok(Math.abs(p - 1.0) < 1e-10, `expected p=1, got ${p}`);
    }
  });

  test('perfect O(h^2) convergence gives p=2', () => {
    const errors = [0.4, 0.1, 0.025, 0.00625];
    const orders = estimateOrder(errors);
    for (const p of orders) {
      assert.ok(Math.abs(p - 2.0) < 1e-10, `expected p=2, got ${p}`);
    }
  });

  test('perfect O(h^4) convergence gives p=4', () => {
    const errors = [0.16, 0.01, 0.000625, 0.0000390625];
    const orders = estimateOrder(errors);
    for (const p of orders) {
      assert.ok(Math.abs(p - 4.0) < 1e-10, `expected p=4, got ${p}`);
    }
  });

  test('returns n-1 orders for n errors', () => {
    const orders = estimateOrder([0.5, 0.25, 0.125]);
    assert.equal(orders.length, 2);
  });

  test('single error returns empty array', () => {
    const orders = estimateOrder([0.5]);
    assert.equal(orders.length, 0);
  });

  test('zero error handled gracefully', () => {
    const orders = estimateOrder([0.5, 0]);
    assert.ok(Number.isNaN(orders[0]));
  });

  test('negative error handled gracefully', () => {
    const orders = estimateOrder([0.5, -0.1]);
    assert.ok(Number.isNaN(orders[0]));
  });

  test('O(h^1.5) fractional order', () => {
    // e = C * h^1.5
    const errors = [1.0, Math.pow(0.5, 1.5), Math.pow(0.25, 1.5)];
    const orders = estimateOrder(errors);
    assert.ok(Math.abs(orders[0] - 1.5) < 1e-10);
  });

  test('uses actual h ratio when refinement factor is not 2', () => {
    // e = 2*h^2 sampled at h = 0.9, 0.3, 0.1 (refinement factor 3).
    // p = log(e0/e1)/log(h0/h1) = log(9)/log(3) = 2 exactly; a hardcoded
    // log(2) denominator would wrongly report ~3.17.
    const h = [0.9, 0.3, 0.1];
    const errors = h.map((hv) => 2.0 * hv * hv);
    const orders = estimateOrder(errors, h);
    for (const p of orders) {
      assert.ok(Math.abs(p - 2.0) < 1e-10, `expected p=2, got ${p}`);
    }
  });
});

// ---------------------------------------------------------------------------
// Convergence: runConvergenceStudy
// ---------------------------------------------------------------------------

describe('runConvergenceStudy', () => {
  test('runs correct number of levels', () => {
    const result = runConvergenceStudy({
      solveFn: (h) => h * h,
      h0: 0.5,
      levels: 4,
    });
    assert.equal(result.h.length, 4);
    assert.equal(result.errors.length, 4);
    assert.equal(result.orders.length, 3);
  });

  test('h values halve correctly', () => {
    const result = runConvergenceStudy({
      solveFn: (h) => h,
      h0: 0.5,
      levels: 3,
    });
    assert.ok(Math.abs(result.h[0] - 0.5) < 1e-15);
    assert.ok(Math.abs(result.h[1] - 0.25) < 1e-15);
    assert.ok(Math.abs(result.h[2] - 0.125) < 1e-15);
  });

  test('custom refinement factor', () => {
    const result = runConvergenceStudy({
      solveFn: (h) => h,
      h0: 0.9,
      levels: 3,
      refinementFactor: 3,
    });
    assert.ok(Math.abs(result.h[1] - 0.3) < 1e-15);
    assert.ok(Math.abs(result.h[2] - 0.1) < 1e-15);
  });

  test('custom refinement factor 3 reports correct order', () => {
    // e = 5*h^2 at h = 0.9, 0.3, 0.1: observed order must be 2, which
    // requires dividing by log(h_prev/h_curr) = log(3), not log(2).
    const result = runConvergenceStudy({
      solveFn: (h) => 5.0 * h * h,
      h0: 0.9,
      levels: 3,
      refinementFactor: 3,
    });
    for (const p of result.orders) {
      assert.ok(Math.abs(p - 2.0) < 1e-10, `expected p=2, got ${p}`);
    }
  });

  test('detects O(h^2) from quadratic error function', () => {
    const result = runConvergenceStudy({
      solveFn: (h) => 3.0 * h * h,
      h0: 0.5,
      levels: 4,
    });
    for (const p of result.orders) {
      assert.ok(Math.abs(p - 2.0) < 1e-10);
    }
  });
});

// ---------------------------------------------------------------------------
// Convergence: compareOrder
// ---------------------------------------------------------------------------

describe('compareOrder', () => {
  test('matching order passes', () => {
    const r = compareOrder(2.05, 2.0, 0.15);
    assert.ok(r.match);
    assert.ok(r.deviation < 0.15);
  });

  test('non-matching order fails', () => {
    const r = compareOrder(1.0, 2.0, 0.15);
    assert.ok(!r.match);
  });

  test('returns correct structure', () => {
    const r = compareOrder(2.0, 2.0);
    assert.ok('observed' in r);
    assert.ok('theoretical' in r);
    assert.ok('match' in r);
    assert.ok('deviation' in r);
  });

  test('exact match has zero deviation', () => {
    const r = compareOrder(3.0, 3.0);
    assert.equal(r.deviation, 0);
    assert.ok(r.match);
  });
});

// ---------------------------------------------------------------------------
// Convergence: richardsonExtrapolate
// ---------------------------------------------------------------------------

describe('richardsonExtrapolate', () => {
  test('exact for O(h^2) with known exact solution', () => {
    // f(h) = exact + C*h^2
    // f(0.1) = 1 + 0.01 = 1.01, f(0.05) = 1 + 0.0025 = 1.0025
    // Richardson: f_exact = f(h/2) + (f(h/2) - f(h))/(2^2 - 1)
    // = 1.0025 + (1.0025 - 1.01)/3 = 1.0025 - 0.0025 = 1.0
    const result = richardsonExtrapolate(1.01, 1.0025, 2);
    assert.ok(Math.abs(result - 1.0) < 1e-15);
  });

  test('exact for O(h) with known exact solution', () => {
    // f(h) = exact + C*h
    // f(0.1) = 1 + 0.1 = 1.1, f(0.05) = 1 + 0.05 = 1.05
    // Richardson: 1.05 + (1.05 - 1.1)/(2^1 - 1) = 1.05 - 0.05 = 1.0
    const result = richardsonExtrapolate(1.1, 1.05, 1);
    assert.ok(Math.abs(result - 1.0) < 1e-15);
  });

  test('improves estimate over fine grid value', () => {
    // f(h) = 1 + h^2
    const fh = 1 + 0.04; // h=0.2
    const fh2 = 1 + 0.01; // h=0.1
    const extrapolated = richardsonExtrapolate(fh, fh2, 2);
    // extrapolated should be closer to 1 than fh2
    assert.ok(Math.abs(extrapolated - 1.0) < Math.abs(fh2 - 1.0));
  });
});

// ---------------------------------------------------------------------------
// Convergence: formatConvergenceTable
// ---------------------------------------------------------------------------

describe('formatConvergenceTable', () => {
  test('produces non-empty string', () => {
    const result = runConvergenceStudy({
      solveFn: (h) => h * h,
      h0: 0.5,
      levels: 3,
    });
    const table = formatConvergenceTable(result, 'Test Study');
    assert.ok(table.length > 0);
    assert.ok(table.includes('Test Study'));
  });

  test('contains level rows', () => {
    const result = runConvergenceStudy({
      solveFn: (h) => h,
      h0: 0.5,
      levels: 3,
    });
    const table = formatConvergenceTable(result);
    assert.ok(table.includes('Level'));
    assert.ok(table.includes('Error'));
  });
});

// ---------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------

describe('presets', () => {
  test('four presets defined', () => {
    assert.equal(Object.keys(PRESETS).length, 4);
  });

  test('all presets have required fields', () => {
    for (const p of listPresets()) {
      assert.ok(p.id, 'preset needs id');
      assert.ok(p.name, 'preset needs name');
      assert.ok(p.description, 'preset needs description');
      assert.ok(p.engine, 'preset needs engine');
      assert.ok(p.config, 'preset needs config');
    }
  });

  test('getPreset returns correct preset', () => {
    const p = getPreset('cpu-die-hotspot');
    assert.ok(p);
    assert.equal(p.name, 'CPU Die Thermal Hotspot');
  });

  test('getPreset returns null for unknown id', () => {
    assert.equal(getPreset('nonexistent'), null);
  });

  test('listPresets returns array of 4', () => {
    const list = listPresets();
    assert.equal(list.length, 4);
  });

  test('getPresetsByEngine filters correctly', () => {
    const heatPresets = getPresetsByEngine('heat2d');
    assert.equal(heatPresets.length, 2);
    const wavePresets = getPresetsByEngine('wave2d');
    assert.equal(wavePresets.length, 1);
    const nbodyPresets = getPresetsByEngine('nbody');
    assert.equal(nbodyPresets.length, 1);
  });

  test('CPU_DIE_HOTSPOT has correct engine', () => {
    assert.equal(CPU_DIE_HOTSPOT.engine, 'heat2d');
  });

  test('FOURIER_EIGENMODE has correct engine', () => {
    assert.equal(FOURIER_EIGENMODE.engine, 'heat2d');
  });

  test('DOUBLE_SLIT has correct engine', () => {
    assert.equal(DOUBLE_SLIT.engine, 'wave2d');
  });

  test('SYMPLECTIC_DRIFT_AUDIT has correct engine', () => {
    assert.equal(SYMPLECTIC_DRIFT_AUDIT.engine, 'nbody');
  });

  test('preset ids are unique', () => {
    const ids = listPresets().map((p) => p.id);
    const unique = new Set(ids);
    assert.equal(ids.length, unique.size);
  });

  test('heat presets have valid config for Heat2D', () => {
    for (const p of getPresetsByEngine('heat2d')) {
      assert.ok(p.config.nx > 0);
      assert.ok(p.config.ny > 0);
      assert.ok(p.config.alpha > 0);
      assert.ok(p.config.dt > 0);
    }
  });

  test('wave presets have valid config for Wave2D', () => {
    for (const p of getPresetsByEngine('wave2d')) {
      assert.ok(p.config.nx > 0);
      assert.ok(p.config.ny > 0);
      assert.ok(p.config.c > 0);
      assert.ok(p.config.dt > 0);
    }
  });

  test('CPU die preset setup function runs', () => {
    const solver = new Heat2D(CPU_DIE_HOTSPOT.config);
    CPU_DIE_HOTSPOT.setup(solver);
    assert.ok(solver.maxValue() > 0);
  });

  test('CPU die preset is FTCS-stable with its own lx/ly (2x2 domain)', () => {
    // Regression test: the CPU die preset uses lx=2, ly=2. When lx/ly are
    // correctly passed to Heat2D, r = alpha*dt*(1/dx^2 + 1/dy^2) <= 0.5.
    // With hardcoded 1x1 domain, r > 0.5 and FTCS throws.
    const solver = new Heat2D(CPU_DIE_HOTSPOT.config);
    assert.ok(solver.stable, `CPU die preset should be stable, r=${solver.r}`);
    assert.ok(solver.r <= 0.5, `r=${solver.r} should be <= 0.5`);
    CPU_DIE_HOTSPOT.setup(solver);
    // Should not throw
    solver.stepFTCS();
    assert.equal(solver.stepCount, 1);
  });

  test('CPU die hotspot is centered in the 2x2 domain', () => {
    // The hotspot is at (1.0, 1.0), which is the center of a 2x2 domain.
    const solver = new Heat2D(CPU_DIE_HOTSPOT.config);
    CPU_DIE_HOTSPOT.setup(solver);
    const centerI = Math.round(1.0 / solver.dx);
    const centerJ = Math.round(1.0 / solver.dy);
    const centerVal = solver.grid.data[centerJ * solver.nx + centerI];
    assert.ok(centerVal > 50, `hotspot center value ${centerVal} should be large`);
  });

  test('symplectic drift audit preset uses eccentric orbit config', () => {
    assert.equal(SYMPLECTIC_DRIFT_AUDIT.config.systems[0], 'kepler-eccentric');
    assert.ok(SYMPLECTIC_DRIFT_AUDIT.config.dt >= 0.005, 'dt should be large enough to show drift');
    assert.ok(SYMPLECTIC_DRIFT_AUDIT.config.steps >= 5000, 'should run enough steps for visible drift');
  });

  test('Fourier preset setup function runs', () => {
    const solver = new Heat2D(FOURIER_EIGENMODE.config);
    FOURIER_EIGENMODE.setup(solver);
    const err = solver.fourierError(1.0);
    assert.ok(err.l2 < 0.01, 'Fourier initial condition should match analytical at t=0');
  });

  test('double-slit preset setup function runs', () => {
    const solver = new Wave2D(DOUBLE_SLIT.config);
    DOUBLE_SLIT.setup(solver);
    assert.ok(solver.maxAbsValue() > 0);
  });
});

// ---------------------------------------------------------------------------
// Export: CSV
// ---------------------------------------------------------------------------

describe('CSV export', () => {
  test('gridToCSV produces correct dimensions', () => {
    const g = createGrid(3, 2, 1.5);
    const csv = gridToCSV(g);
    const lines = csv.split('\n');
    assert.equal(lines.length, 2); // 2 rows
    assert.equal(lines[0].split(',').length, 3); // 3 cols
  });

  test('gridToCSV values are parseable', () => {
    const g = createGrid(2, 2);
    g.data[0] = 1.5;
    g.data[1] = 2.5;
    g.data[2] = 3.5;
    g.data[3] = 4.5;
    const csv = gridToCSV(g);
    const lines = csv.split('\n');
    assert.ok(Math.abs(parseFloat(lines[0].split(',')[0]) - 1.5) < 1e-10);
    assert.ok(Math.abs(parseFloat(lines[1].split(',')[1]) - 4.5) < 1e-10);
  });

  test('historyToCSV includes header', () => {
    const history = [
      { time: 0, energy: 1.0, drift: 0 },
      { time: 0.1, energy: 1.1, drift: 0.1 },
    ];
    const csv = historyToCSV(history, ['energy', 'drift']);
    const lines = csv.split('\n');
    assert.equal(lines[0], 'time,energy,drift');
    assert.equal(lines.length, 3);
  });

  test('nbodyHistoryToCSV format', () => {
    const history = [
      { time: 0, energy: -0.5, energyDrift: 0, angularMomentum: 1.0, angularMomentumDrift: 0 },
    ];
    const csv = nbodyHistoryToCSV(history);
    const lines = csv.split('\n');
    assert.ok(lines[0].includes('time'));
    assert.ok(lines[0].includes('energy'));
    assert.ok(lines[0].includes('angularMomentum'));
  });

  test('nbodyPositionsToCSV format', () => {
    const s = makeKeplerCircular();
    const csv = nbodyPositionsToCSV(s.bodies, 0);
    const lines = csv.split('\n');
    assert.ok(lines[0].includes('time,body,mass,x,y,vx,vy'));
    assert.equal(lines.length, 3); // header + 2 bodies
  });
});

// ---------------------------------------------------------------------------
// Export: JSON
// ---------------------------------------------------------------------------

describe('JSON export', () => {
  test('toJSON produces valid JSON', () => {
    const obj = { a: 1, b: [2, 3], c: { d: 4 } };
    const json = toJSON(obj);
    const parsed = JSON.parse(json);
    assert.deepEqual(parsed, obj);
  });

  test('gridToJSON includes metadata', () => {
    const g = createGrid(2, 2, 1.0);
    const json = gridToJSON(g, { solver: 'test', time: 0.5 });
    const parsed = JSON.parse(json);
    assert.equal(parsed.solver, 'test');
    assert.equal(parsed.time, 0.5);
    assert.equal(parsed.nx, 2);
    assert.equal(parsed.ny, 2);
    assert.equal(parsed.data.length, 4);
  });

  test('toJSON is deterministic', () => {
    const obj = { x: 1, y: 2, z: 3 };
    assert.equal(toJSON(obj), toJSON(obj));
  });
});

// ---------------------------------------------------------------------------
// Export: Verification report
// ---------------------------------------------------------------------------

describe('verification report', () => {
  test('generateReport produces structured output', () => {
    const report = generateReport({
      title: 'Test Report',
      timestamp: '2026-01-01T00:00:00Z',
      sections: [
        { heading: 'Section 1', lines: ['line1', 'line2'] },
        { heading: 'Section 2', lines: ['line3'] },
      ],
    });
    assert.ok(report.includes('Test Report'));
    assert.ok(report.includes('Section 1'));
    assert.ok(report.includes('Section 2'));
    assert.ok(report.includes('line1'));
    assert.ok(report.includes('2026-01-01'));
  });

  test('heatVerificationSection returns correct structure', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    const section = heatVerificationSection(h, 'Test Heat');
    assert.equal(section.heading, 'Test Heat');
    assert.ok(Array.isArray(section.lines));
    assert.ok(section.lines.length > 5);
  });

  test('heatVerificationSection contains stability info', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001 });
    const section = heatVerificationSection(h);
    const text = section.lines.join('\n');
    assert.ok(text.includes('Stability'));
    assert.ok(text.includes('Stable'));
  });

  test('waveVerificationSection returns correct structure', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    const section = waveVerificationSection(w, 'Test Wave');
    assert.equal(section.heading, 'Test Wave');
    assert.ok(section.lines.length > 5);
  });

  test('waveVerificationSection contains CFL info', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    const section = waveVerificationSection(w);
    const text = section.lines.join('\n');
    assert.ok(text.includes('CFL'));
  });

  test('nbodyVerificationSection returns correct structure', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    sim.run(0.001, 10, 1);
    const section = nbodyVerificationSection(sim, 'Test NBody');
    assert.equal(section.heading, 'Test NBody');
    assert.ok(section.lines.length > 5);
  });

  test('nbodyVerificationSection contains energy drift', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    const section = nbodyVerificationSection(sim);
    const text = section.lines.join('\n');
    assert.ok(text.includes('Energy drift'));
    assert.ok(text.includes('Method'));
  });

  test('full report generation with all sections', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h.runFTCS(10);

    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    w.run(10);

    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    sim.run(0.001, 10, 1);

    const report = generateReport({
      title: 'Full Verification',
      timestamp: '2026-01-01T00:00:00Z',
      sections: [
        heatVerificationSection(h, 'Heat'),
        waveVerificationSection(w, 'Wave'),
        nbodyVerificationSection(sim, 'NBody'),
      ],
    });

    assert.ok(report.includes('Heat'));
    assert.ok(report.includes('Wave'));
    assert.ok(report.includes('NBody'));
  });
});

// ---------------------------------------------------------------------------
// No Math.random anywhere in engine
// ---------------------------------------------------------------------------

describe('determinism guarantees', () => {
  test('engine source files contain no Math.random calls', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const engineDir = path.resolve(__dirname, '../src/engine');
    const files = fs.readdirSync(engineDir).filter((f) => f.endsWith('.js'));
    for (const f of files) {
      const content = fs.readFileSync(path.join(engineDir, f), 'utf-8');
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Skip comments that mention "zero Math.random" as a guarantee
        if (line.includes('Math.random')) {
          const lower = line.toLowerCase();
          const isComment = lower.trim().startsWith('//') || lower.trim().startsWith('*');
          const isGuarantee = lower.includes('zero math.random') || lower.includes('no math.random');
          if (isComment && isGuarantee) continue;
          assert.fail(`${f}:${i + 1} contains Math.random(): ${line.trim()}`);
        }
      }
    }
  });

  test('same seed produces identical heat simulation', () => {
    const h1 = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt: 0.0001 });
    h1.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h1.runFTCS(50);

    const h2 = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt: 0.0001 });
    h2.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h2.runFTCS(50);

    for (let k = 0; k < h1.grid.data.length; k++) {
      assert.equal(h1.grid.data[k], h2.grid.data[k]);
    }
  });

  test('same inputs produce identical nbody simulation', () => {
    const s1 = makeKeplerCircular();
    const sim1 = new NBodySimulation(s1, 'verlet');
    sim1.run(0.001, 100, 10);

    const s2 = makeKeplerCircular();
    const sim2 = new NBodySimulation(s2, 'verlet');
    sim2.run(0.001, 100, 10);

    assert.equal(sim1.getFinalEnergyDrift(), sim2.getFinalEnergyDrift());
  });
});

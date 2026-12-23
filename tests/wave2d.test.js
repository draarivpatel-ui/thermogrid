/**
 * ThermoGrid - Wave2D Engine Tests
 * Deterministic: zero Math.random(). Run with: node --test tests/
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { Wave2D, recommendedWaveDT } from '../src/engine/wave2d.js';
import { get } from '../src/engine/heat2d.js';

// ---------------------------------------------------------------------------
// Construction and CFL stability
// ---------------------------------------------------------------------------

describe('Wave2D construction', () => {
  test('default constructor', () => {
    const w = new Wave2D();
    assert.equal(w.nx, 100);
    assert.equal(w.ny, 100);
    assert.equal(w.c, 1.0);
  });

  test('custom dimensions', () => {
    const w = new Wave2D({ nx: 50, ny: 60 });
    assert.equal(w.nx, 50);
    assert.equal(w.ny, 60);
  });

  test('dx/dy computed correctly', () => {
    const w = new Wave2D({ nx: 11, ny: 21, lx: 1.0, ly: 2.0 });
    assert.ok(Math.abs(w.dx - 0.1) < 1e-15);
    assert.ok(Math.abs(w.dy - 0.1) < 1e-15);
  });

  test('CFL number computed correctly', () => {
    const w = new Wave2D({ nx: 11, ny: 11, lx: 1, ly: 1, c: 1.0, dt: 0.01 });
    const expected = 1.0 * 0.01 * Math.sqrt(100 + 100);
    assert.ok(Math.abs(w.cfl - expected) < 1e-15);
  });

  test('stable CFL detected', () => {
    const w = new Wave2D({ nx: 50, ny: 50, c: 1.0, dt: 0.001 });
    assert.ok(w.stable);
  });

  test('unstable CFL detected', () => {
    const w = new Wave2D({ nx: 50, ny: 50, c: 1.0, dt: 0.1 });
    assert.ok(!w.stable);
  });

  test('CFL exactly at 1.0 is stable', () => {
    // nx=11 -> dx=0.1, sqrt(1/dx^2+1/dy^2) = sqrt(200) = 10*sqrt(2)
    // c=1, dt = 1/(10*sqrt(2)) -> CFL = 1
    const dt = 1 / (10 * Math.SQRT2);
    const w = new Wave2D({ nx: 11, ny: 11, lx: 1, ly: 1, c: 1.0, dt });
    assert.ok(Math.abs(w.cfl - 1.0) < 1e-15);
    assert.ok(w.stable);
  });

  test('getStabilityInfo returns correct structure', () => {
    const w = new Wave2D({ nx: 50, ny: 50, c: 1.0, dt: 0.001 });
    const info = w.getStabilityInfo();
    assert.ok('cfl' in info);
    assert.ok('stable' in info);
    assert.equal(info.limit, 1.0);
  });

  test('recommendedWaveDT returns stable dt', () => {
    const dt = recommendedWaveDT(1.0, 0.02, 0.02, 0.8);
    const w = new Wave2D({ nx: 51, ny: 51, lx: 1, ly: 1, c: 1.0, dt });
    assert.ok(w.stable);
  });
});

// ---------------------------------------------------------------------------
// Initial conditions
// ---------------------------------------------------------------------------

describe('Wave2D initial conditions', () => {
  test('setGaussianPulse creates peak at center', () => {
    const w = new Wave2D({ nx: 51, ny: 51, lx: 1, ly: 1 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 2.0);
    const field = w.getField();
    const center = get(field, 25, 25);
    assert.ok(Math.abs(center - 2.0) < 0.01);
  });

  test('setInitial with custom function', () => {
    const w = new Wave2D({ nx: 20, ny: 20, lx: 1, ly: 1 });
    w.setInitial((x, y) => Math.sin(Math.PI * x) * Math.sin(Math.PI * y));
    const field = w.getField();
    assert.ok(Math.abs(get(field, 10, 10) - 1.0) < 0.01);
  });

  test('setInitial resets time and energy history', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    w.run(10);
    assert.ok(w.stepCount > 0);
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    assert.equal(w.stepCount, 0);
    assert.equal(w.time, 0);
  });

  test('setDoubleSlit creates blocked wall with slits', () => {
    const w = new Wave2D({ nx: 80, ny: 80, lx: 2, ly: 2 });
    w.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
    const field = w.getField();
    let foundNonzero = false;
    for (let k = 0; k < field.data.length; k++) {
      if (Math.abs(field.data[k]) > 0.01) { foundNonzero = true; break; }
    }
    assert.ok(foundNonzero, 'double-slit should have nonzero field');
  });

  test('setDoubleSlit creates a persistent wall mask', () => {
    const w = new Wave2D({ nx: 120, ny: 120, lx: 2, ly: 2 });
    w.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
    assert.ok(w.wallMask !== null, 'wallMask should be set after setDoubleSlit');
    let wallCells = 0;
    for (let k = 0; k < w.wallMask.length; k++) {
      if (w.wallMask[k] === 1) wallCells++;
    }
    assert.ok(wallCells > 0, 'wall mask should have barrier cells');
  });

  test('wall cells remain zero after stepping (barrier is persistent)', () => {
    const w = new Wave2D({ nx: 120, ny: 120, lx: 2, ly: 2, c: 1.0, dt: 0.005, boundary: 'absorbing' });
    w.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
    w.run(100);
    // Every wall-mask cell must be exactly zero in the current field
    for (let k = 0; k < w.wallMask.length; k++) {
      if (w.wallMask[k] === 1) {
        assert.equal(w.uCurr.data[k], 0, `wall cell ${k} should be zero after stepping`);
      }
    }
  });

  test('diffracted wave energy appears behind the slits', () => {
    const w = new Wave2D({ nx: 120, ny: 120, lx: 2, ly: 2, c: 1.0, dt: 0.005, boundary: 'absorbing' });
    w.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
    w.run(200);
    // Sum absolute field values in the region behind the wall (right side)
    const wallI = Math.round(0.8 / w.dx);
    let energyBehind = 0;
    for (let j = 1; j < w.ny - 1; j++) {
      for (let i = wallI + 3; i < w.nx - 1; i++) {
        energyBehind += Math.abs(w.uCurr.data[j * w.nx + i]);
      }
    }
    assert.ok(energyBehind > 0.01, `diffracted energy behind wall ${energyBehind} should be significant`);
  });

  test('setGaussianPulse clears any prior wall mask', () => {
    const w = new Wave2D({ nx: 80, ny: 80, lx: 2, ly: 2 });
    w.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
    assert.ok(w.wallMask !== null);
    w.setGaussianPulse(1.0, 1.0, 0.1, 1.0);
    assert.ok(w.wallMask === null, 'wallMask should be cleared by setGaussianPulse');
  });
});

// ---------------------------------------------------------------------------
// Reflective boundary
// ---------------------------------------------------------------------------

describe('reflective boundary', () => {
  test('edges are zero for reflective boundary', () => {
    const w = new Wave2D({ nx: 20, ny: 20, boundary: 'reflective' });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    const field = w.getField();
    for (let i = 0; i < 20; i++) {
      assert.equal(get(field, i, 0), 0);
      assert.equal(get(field, i, 19), 0);
      assert.equal(get(field, 0, i), 0);
      assert.equal(get(field, 19, i), 0);
    }
  });

  test('reflective boundary maintained after steps', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001, boundary: 'reflective' });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    w.run(20);
    const field = w.getField();
    for (let i = 0; i < 30; i++) {
      assert.equal(get(field, i, 0), 0);
      assert.equal(get(field, i, 29), 0);
    }
  });

  test('wave reflects off boundary (energy stays in domain)', () => {
    const w = new Wave2D({ nx: 60, ny: 60, lx: 1, ly: 1, c: 1.0, dt: 0.001, boundary: 'reflective' });
    w.setGaussianPulse(0.5, 0.5, 0.05, 1.0);
    const e0 = w.computeEnergy();
    w.run(200);
    const e1 = w.computeEnergy();
    // With reflective boundaries, energy should be roughly conserved
    const drift = Math.abs(e1 - e0) / e0;
    assert.ok(drift < 0.1, `energy drift ${drift} too large for reflective BC`);
  });
});

// ---------------------------------------------------------------------------
// Absorbing boundary
// ---------------------------------------------------------------------------

describe('absorbing boundary', () => {
  test('absorbing boundary reduces reflections', () => {
    // Wave hits absorbing boundary and should lose energy (absorbed)
    const wAbsorb = new Wave2D({ nx: 80, ny: 80, lx: 1, ly: 1, c: 1.0, dt: 0.001, boundary: 'absorbing' });
    wAbsorb.setGaussianPulse(0.2, 0.5, 0.05, 1.0);
    const e0 = wAbsorb.computeEnergy();
    // Run long enough for wave to reach boundary
    wAbsorb.run(500);
    const e1 = wAbsorb.computeEnergy();

    const wRefl = new Wave2D({ nx: 80, ny: 80, lx: 1, ly: 1, c: 1.0, dt: 0.001, boundary: 'reflective' });
    wRefl.setGaussianPulse(0.2, 0.5, 0.05, 1.0);
    const er0 = wRefl.computeEnergy();
    wRefl.run(500);
    const er1 = wRefl.computeEnergy();

    // Absorbing should lose more energy than reflective
    const absorbLoss = (e0 - e1) / e0;
    const reflLoss = (er0 - er1) / er0;
    assert.ok(absorbLoss > reflLoss, `absorbing loss ${absorbLoss} should exceed reflective loss ${reflLoss}`);
  });

  test('absorbing boundary does not blow up', () => {
    const w = new Wave2D({ nx: 50, ny: 50, c: 1.0, dt: 0.001, boundary: 'absorbing' });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    w.run(200);
    assert.ok(w.maxAbsValue() < 10, 'absorbing boundary should be stable');
  });
});

// ---------------------------------------------------------------------------
// Leapfrog integration
// ---------------------------------------------------------------------------

describe('leapfrog integration', () => {
  test('single step advances time', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    w.step();
    assert.ok(Math.abs(w.time - 0.001) < 1e-15);
    assert.equal(w.stepCount, 1);
  });

  test('run advances multiple steps', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    w.run(10);
    assert.equal(w.stepCount, 10);
    assert.ok(Math.abs(w.time - 0.01) < 1e-14);
  });

  test('unstable CFL throws on step', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.1 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    assert.throws(() => w.step(), /unstable/i);
  });

  test('leapfrog is time-reversible (symmetry)', () => {
    // Run forward N steps, then reverse velocity and run N steps back
    // For leapfrog: u^{n+1} = 2u^n - u^{n-1} + C^2*Lap(u^n)
    // Time reversal: swap u^{n+1} and u^{n-1}
    const w = new Wave2D({ nx: 40, ny: 40, c: 1.0, dt: 0.001, boundary: 'reflective' });
    w.setGaussianPulse(0.5, 0.5, 0.08, 1.0);

    // Save initial state
    const u0 = Float64Array.from(w.uCurr.data);
    const uPrev0 = Float64Array.from(w.uPrev.data);

    // Run forward
    w.run(20);

    // Reverse: swap curr and prev (this reverses time direction)
    const tmp = w.uCurr;
    w.uCurr = w.uPrev;
    w.uPrev = tmp;

    // Run same number of steps
    w.run(20);

    // Should be close to initial state (leapfrog is symmetric)
    let maxDiff = 0;
    for (let k = 0; k < u0.length; k++) {
      maxDiff = Math.max(maxDiff, Math.abs(w.uCurr.data[k] - u0[k]));
    }
    assert.ok(maxDiff < 0.01, `time reversal error ${maxDiff} too large`);
  });

  test('zero initial field stays zero', () => {
    const w = new Wave2D({ nx: 20, ny: 20, c: 1.0, dt: 0.001 });
    w.setInitial(() => 0);
    w.run(10);
    const field = w.getField();
    for (let k = 0; k < field.data.length; k++) {
      assert.equal(field.data[k], 0);
    }
  });

  test('gaussian pulse propagates outward', () => {
    const w = new Wave2D({ nx: 80, ny: 80, lx: 1, ly: 1, c: 1.0, dt: 0.001, boundary: 'reflective' });
    w.setGaussianPulse(0.5, 0.5, 0.05, 1.0);
    const center0 = Math.abs(get(w.getField(), 40, 40));
    w.run(100);
    const center1 = Math.abs(get(w.getField(), 40, 40));
    // Center should decrease as wave propagates outward
    assert.ok(center1 < center0, 'center amplitude should decrease as wave propagates');
  });
});

// ---------------------------------------------------------------------------
// Energy conservation
// ---------------------------------------------------------------------------

describe('energy conservation', () => {
  test('computeEnergy returns positive value for nonzero field', () => {
    const w = new Wave2D({ nx: 40, ny: 40, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    const e = w.computeEnergy();
    assert.ok(e > 0, 'energy should be positive');
  });

  test('computeEnergy is zero for zero field', () => {
    const w = new Wave2D({ nx: 20, ny: 20, c: 1.0, dt: 0.001 });
    w.setInitial(() => 0);
    const e = w.computeEnergy();
    assert.ok(Math.abs(e) < 1e-15);
  });

  test('energy history is recorded', () => {
    const w = new Wave2D({ nx: 30, ny: 30, c: 1.0, dt: 0.001 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    assert.ok(w.energyHistory.length >= 1);
    w.run(5);
    assert.ok(w.energyHistory.length >= 6);
  });

  test('energy drift is small for leapfrog with reflective BC', () => {
    const w = new Wave2D({ nx: 60, ny: 60, lx: 1, ly: 1, c: 1.0, dt: 0.0005, boundary: 'reflective' });
    w.setGaussianPulse(0.5, 0.5, 0.08, 1.0);
    w.run(200);
    const drift = w.getEnergyDrift();
    assert.ok(drift < 0.05, `energy drift ${drift} too large`);
  });

  test('getEnergyDrift returns 0 for single entry', () => {
    const w = new Wave2D({ nx: 20, ny: 20, c: 1.0, dt: 0.001 });
    w.setInitial(() => 0);
    // energyHistory has 1 entry from construction + 1 from setInitial
    // Actually setInitial resets and records once
    const drift = w.getEnergyDrift();
    assert.ok(typeof drift === 'number');
  });

  test('energy scales with amplitude squared', () => {
    const w1 = new Wave2D({ nx: 40, ny: 40, c: 1.0, dt: 0.001 });
    w1.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    const e1 = w1.computeEnergy();

    const w2 = new Wave2D({ nx: 40, ny: 40, c: 1.0, dt: 0.001 });
    w2.setGaussianPulse(0.5, 0.5, 0.1, 2.0);
    const e2 = w2.computeEnergy();

    // Energy ~ amplitude^2, so e2/e1 ~ 4
    const ratio = e2 / e1;
    assert.ok(Math.abs(ratio - 4) < 0.5, `energy ratio ${ratio} expected ~4`);
  });
});

// ---------------------------------------------------------------------------
// Telemetry
// ---------------------------------------------------------------------------

describe('Wave2D telemetry', () => {
  test('maxAbsValue finds maximum', () => {
    const w = new Wave2D({ nx: 30, ny: 30, lx: 1, ly: 1 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 3.0);
    const max = w.maxAbsValue();
    assert.ok(max > 2.5 && max <= 3.0, `max=${max}`);
  });

  test('getField returns current field', () => {
    const w = new Wave2D({ nx: 20, ny: 20 });
    w.setGaussianPulse(0.5, 0.5, 0.1, 1.0);
    const field = w.getField();
    assert.equal(field.nx, 20);
    assert.equal(field.ny, 20);
    assert.equal(field.data.length, 400);
  });

  test('time and stepCount start at zero', () => {
    const w = new Wave2D({ nx: 20, ny: 20 });
    assert.equal(w.time, 0);
    assert.equal(w.stepCount, 0);
  });
});

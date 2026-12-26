/**
 * ThermoGrid - Takeaway Verdict Helper Tests
 * Deterministic: zero Math.random(). Run with: node --test tests/
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  heatVerdict,
  waveVerdict,
  nbodyVerdict,
  convergenceVerdict,
} from '../src/takeaway.js';

// ---------------------------------------------------------------------------
// Heat PDE verdicts
// ---------------------------------------------------------------------------

describe('heatVerdict', () => {
  test('stable FTCS with Neumann zero drift reports conservation', () => {
    const v = heatVerdict({
      method: 'ftcs',
      r: 0.42,
      stable: true,
      boundary: 'neumann',
      peakTemp: 1.0,
      totalHeat: 0.5,
      initialHeat: 0.5,
      steadyResidual: null,
      steps: 100,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('FTCS explicit'));
    assert.ok(v.headline.includes('CFL r = 0.4200'));
    assert.ok(v.headline.includes('stable'));
    assert.ok(v.headline.includes('peak 1.00'));
    assert.ok(v.headline.includes('conserved') || v.headline.includes('machine precision'));
  });

  test('unstable FTCS CFL reports bad tone with limit', () => {
    const v = heatVerdict({
      method: 'ftcs',
      r: 0.83,
      stable: false,
      boundary: 'dirichlet',
      peakTemp: 1.0,
      totalHeat: 0.5,
      initialHeat: 0.5,
      steadyResidual: null,
      steps: 0,
    });
    assert.equal(v.tone, 'bad');
    assert.ok(v.headline.includes('UNSTABLE'));
    assert.ok(v.headline.includes('0.83'));
    assert.ok(v.headline.includes('0.5'));
  });

  test('ADI stable with Dirichlet boundary', () => {
    const v = heatVerdict({
      method: 'adi',
      r: 2.5,
      stable: true,
      boundary: 'dirichlet',
      peakTemp: 0.75,
      totalHeat: 0.3,
      initialHeat: 0.5,
      steadyResidual: null,
      steps: 50,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('ADI implicit'));
    assert.ok(v.headline.includes('Dirichlet'));
  });

  test('Neumann with significant drift reports bad tone', () => {
    const v = heatVerdict({
      method: 'ftcs',
      r: 0.3,
      stable: true,
      boundary: 'neumann',
      peakTemp: 1.0,
      totalHeat: 0.4,
      initialHeat: 0.5,
      steadyResidual: null,
      steps: 200,
    });
    // drift = |0.4 - 0.5| / 0.5 = 0.2, well above 1e-6
    assert.equal(v.tone, 'bad');
    assert.ok(v.headline.includes('leak') || v.headline.includes('drift'));
  });

  test('Neumann with minor drift reports warn tone', () => {
    const v = heatVerdict({
      method: 'ftcs',
      r: 0.3,
      stable: true,
      boundary: 'neumann',
      peakTemp: 1.0,
      totalHeat: 0.5000001,
      initialHeat: 0.5,
      steadyResidual: null,
      steps: 200,
    });
    // drift = 2e-7, between 1e-10 and 1e-6
    assert.equal(v.tone, 'warn');
  });

  test('steady-state converged reports good tone', () => {
    const v = heatVerdict({
      method: 'steady',
      r: 0.1,
      stable: true,
      boundary: 'dirichlet',
      peakTemp: 0.5,
      totalHeat: 0.25,
      initialHeat: 0.25,
      steadyResidual: 1e-12,
      steps: 0,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('Steady-state solved'));
    assert.ok(v.headline.includes('residual'));
    assert.ok(v.detail.includes('converged') || v.detail.includes('Converged'));
  });

  test('steady-state not converged reports warn tone', () => {
    const v = heatVerdict({
      method: 'steady',
      r: 0.1,
      stable: true,
      boundary: 'dirichlet',
      peakTemp: 0.5,
      totalHeat: 0.25,
      initialHeat: 0.25,
      steadyResidual: 1e-3,
      steps: 0,
    });
    assert.equal(v.tone, 'warn');
    assert.ok(v.detail.includes('increase iterations') || v.detail.includes('above'));
  });

  test('zero initialHeat with Neumann skips drift calc', () => {
    const v = heatVerdict({
      method: 'ftcs',
      r: 0.3,
      stable: true,
      boundary: 'neumann',
      peakTemp: 0,
      totalHeat: 0,
      initialHeat: 0,
      steadyResidual: null,
      steps: 0,
    });
    assert.equal(v.tone, 'good');
    assert.ok(!v.headline.includes('drift'));
  });
});

// ---------------------------------------------------------------------------
// Wave PDE verdicts
// ---------------------------------------------------------------------------

describe('waveVerdict', () => {
  test('stable double-slit with absorbing boundary reports info tone', () => {
    const v = waveVerdict({
      preset: 'double-slit',
      c: 1.0,
      cfl: 0.71,
      stable: true,
      boundary: 'absorbing',
      energy: 0.042,
      energyDrift: 0.5,
      steps: 300,
    });
    assert.equal(v.tone, 'info');
    assert.ok(v.headline.includes('Double-slit'));
    assert.ok(v.headline.includes('c = 1'));
    assert.ok(v.headline.includes('Courant C = 0.7100'));
    assert.ok(v.headline.includes('absorbing'));
  });

  test('stable reflective with low energy drift reports good tone', () => {
    const v = waveVerdict({
      preset: 'gaussian',
      c: 1.0,
      cfl: 0.5,
      stable: true,
      boundary: 'reflective',
      energy: 0.1,
      energyDrift: 1e-8,
      steps: 100,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('Gaussian pulse'));
    assert.ok(v.headline.includes('conserved'));
  });

  test('unstable wave CFL reports bad tone', () => {
    const v = waveVerdict({
      preset: 'gaussian',
      c: 1.0,
      cfl: 1.5,
      stable: false,
      boundary: 'reflective',
      energy: 0.1,
      energyDrift: 0,
      steps: 0,
    });
    assert.equal(v.tone, 'bad');
    assert.ok(v.headline.includes('UNSTABLE'));
    assert.ok(v.headline.includes('1.5'));
    assert.ok(v.headline.includes('1.0'));
  });

  test('reflective with significant energy drift reports bad tone', () => {
    const v = waveVerdict({
      preset: 'gaussian',
      c: 1.0,
      cfl: 0.5,
      stable: true,
      boundary: 'reflective',
      energy: 0.05,
      energyDrift: 0.5,
      steps: 500,
    });
    assert.equal(v.tone, 'bad');
    assert.ok(v.headline.includes('significant'));
  });

  test('reflective with minor energy drift reports warn tone', () => {
    const v = waveVerdict({
      preset: 'gaussian',
      c: 1.0,
      cfl: 0.5,
      stable: true,
      boundary: 'reflective',
      energy: 0.1,
      energyDrift: 1e-4,
      steps: 200,
    });
    assert.equal(v.tone, 'warn');
    assert.ok(v.headline.includes('minor'));
  });

  test('custom preset label', () => {
    const v = waveVerdict({
      preset: 'custom',
      c: 2.0,
      cfl: 0.3,
      stable: true,
      boundary: 'reflective',
      energy: 0.01,
      energyDrift: 1e-10,
      steps: 10,
    });
    assert.ok(v.headline.includes('Custom'));
    assert.ok(v.headline.includes('c = 2'));
  });
});

// ---------------------------------------------------------------------------
// N-Body verdicts
// ---------------------------------------------------------------------------

describe('nbodyVerdict', () => {
  test('no methods returns info tone with prompt', () => {
    const v = nbodyVerdict({
      system: 'Kepler Circular',
      orbits: null,
      methods: [],
    });
    assert.equal(v.tone, 'info');
    assert.ok(v.headline.includes('ready') || v.headline.includes('Run Comparison'));
  });

  test('verlet low drift reports good tone with symplectic note', () => {
    const v = nbodyVerdict({
      system: 'Kepler Eccentric (e=0.6)',
      orbits: 4.83,
      methods: [
        { name: 'euler', finalDrift: 0.03, maxDrift: 0.05 },
        { name: 'rk4', finalDrift: 1e-5, maxDrift: 1e-4 },
        { name: 'verlet', finalDrift: 1e-8, maxDrift: 1e-7 },
      ],
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('4.83 orbits'));
    assert.ok(v.headline.includes('Velocity Verlet'));
    assert.ok(v.headline.includes('Forward Euler'));
    assert.ok(v.detail.includes('symplectic'));
    assert.ok(v.detail.includes('Best: Velocity Verlet'));
  });

  test('all methods high drift reports bad tone', () => {
    const v = nbodyVerdict({
      system: 'Figure-8 Three-Body',
      orbits: 1.5,
      methods: [
        { name: 'euler', finalDrift: 0.5, maxDrift: 0.8 },
        { name: 'verlet', finalDrift: 0.3, maxDrift: 0.4 },
      ],
    });
    assert.equal(v.tone, 'bad');
  });

  test('moderate drift reports warn tone', () => {
    const v = nbodyVerdict({
      system: 'Sun-Earth-Jupiter',
      orbits: 2.0,
      methods: [
        { name: 'verlet', finalDrift: 1e-4, maxDrift: 1e-3 },
      ],
    });
    assert.equal(v.tone, 'warn');
  });

  test('null orbits handled gracefully', () => {
    const v = nbodyVerdict({
      system: 'Kepler Circular',
      orbits: null,
      methods: [
        { name: 'verlet', finalDrift: 1e-10, maxDrift: 1e-9 },
      ],
    });
    assert.ok(v.headline.includes('partial orbit'));
  });

  test('single method without verlet has no symplectic note', () => {
    const v = nbodyVerdict({
      system: 'Kepler Circular',
      orbits: 1.0,
      methods: [
        { name: 'rk4', finalDrift: 1e-8, maxDrift: 1e-7 },
      ],
    });
    assert.ok(!v.detail.includes('symplectic'));
  });
});

// ---------------------------------------------------------------------------
// Convergence Lab verdicts
// ---------------------------------------------------------------------------

describe('convergenceVerdict', () => {
  test('no orders returns info tone with prompt', () => {
    const v = convergenceVerdict({
      study: 'Heat FTCS',
      orders: [],
      expectedOrder: 2,
    });
    assert.equal(v.tone, 'info');
    assert.ok(v.headline.includes('ready') || v.headline.includes('Run a study'));
  });

  test('matching order reports good tone', () => {
    const v = convergenceVerdict({
      study: 'Heat FTCS Convergence',
      orders: [1.95, 1.98, 1.99],
      expectedOrder: 2,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('p = 1.990'));
    assert.ok(v.headline.includes('matches'));
    assert.ok(v.headline.includes('O(h^2)'));
  });

  test('order below expected reports warn tone', () => {
    const v = convergenceVerdict({
      study: 'N-Body Euler',
      orders: [0.5, 0.7],
      expectedOrder: 1,
    });
    assert.equal(v.tone, 'warn');
    assert.ok(v.headline.includes('below'));
    assert.ok(v.headline.includes('O(h^1)'));
  });

  test('order above expected reports warn tone', () => {
    const v = convergenceVerdict({
      study: 'N-Body Verlet',
      orders: [2.5, 2.8],
      expectedOrder: 2,
    });
    assert.equal(v.tone, 'warn');
    assert.ok(v.headline.includes('above'));
  });

  test('all NaN orders reports bad tone', () => {
    const v = convergenceVerdict({
      study: 'Broken Study',
      orders: [NaN, NaN],
      expectedOrder: 2,
    });
    assert.equal(v.tone, 'bad');
    assert.ok(v.headline.includes('unable') || v.headline.includes('invalid'));
  });

  test('custom tolerance respected', () => {
    const v = convergenceVerdict({
      study: 'Test',
      orders: [1.8],
      expectedOrder: 2,
      tolerance: 0.5,
    });
    // |1.8 - 2| = 0.2 <= 0.5, so match
    assert.equal(v.tone, 'good');
  });

  test('RK4 fourth order match', () => {
    const v = convergenceVerdict({
      study: 'N-Body RK4',
      orders: [3.95, 3.98, 4.01],
      expectedOrder: 4,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('O(h^4)'));
  });

  test('mixed valid and NaN orders uses valid ones', () => {
    const v = convergenceVerdict({
      study: 'Mixed',
      orders: [NaN, 1.98, 2.01],
      expectedOrder: 2,
    });
    assert.equal(v.tone, 'good');
    assert.ok(v.headline.includes('p = 2.010'));
  });

  test('coarser level outside tolerance does not claim all levels match', () => {
    const v = convergenceVerdict({
      study: 'Asymptotic Study',
      orders: [0.5, 1.99],
      expectedOrder: 2,
      tolerance: 0.3,
    });
    assert.equal(v.tone, 'good');
    assert.ok(!v.detail.includes('All 2 refinement levels'));
    assert.ok(v.detail.includes('Finest refinement level'));
  });
});

describe('heatVerdict physics regression guards', () => {
  test('ADI implicit is unconditionally stable even when r > 0.5 and stable flag is false', () => {
    const v = heatVerdict({
      method: 'adi',
      r: 0.6962,
      stable: false,
      boundary: 'dirichlet',
      peakTemp: 0.087,
      totalHeat: 1.0,
      initialHeat: 1.0,
      steadyResidual: null,
      steps: 500,
    });
    assert.equal(v.tone, 'good');
    assert.ok(!v.headline.includes('UNSTABLE'));
    assert.ok(v.headline.includes('unconditionally stable'));
  });

  test('Gauss-Seidel steady with null residual reports info not yet run instead of converged', () => {
    const v = heatVerdict({
      method: 'steady',
      r: 0.25,
      stable: true,
      boundary: 'dirichlet',
      peakTemp: 1.0,
      totalHeat: 1.0,
      initialHeat: 1.0,
      steadyResidual: null,
      steps: 0,
    });
    assert.equal(v.tone, 'info');
    assert.ok(!v.headline.toLowerCase().includes('solved'));
    assert.ok(!v.detail.toLowerCase().includes('converged'));
  });
});

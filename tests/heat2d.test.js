/**
 * ThermoGrid - Heat2D Engine Tests
 * Deterministic: zero Math.random(). Run with: node --test tests/
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  Heat2D,
  createGrid,
  cloneGrid,
  get,
  set,
  makePRNG,
  recommendedDT,
} from '../src/engine/heat2d.js';

// ---------------------------------------------------------------------------
// Grid helpers
// ---------------------------------------------------------------------------

describe('grid helpers', () => {
  test('createGrid makes correct dimensions', () => {
    const g = createGrid(10, 20);
    assert.equal(g.nx, 10);
    assert.equal(g.ny, 20);
    assert.equal(g.data.length, 200);
  });

  test('createGrid fills with default 0', () => {
    const g = createGrid(5, 5);
    for (let k = 0; k < g.data.length; k++) assert.equal(g.data[k], 0);
  });

  test('createGrid fills with custom value', () => {
    const g = createGrid(5, 5, 3.14);
    for (let k = 0; k < g.data.length; k++) assert.equal(g.data[k], 3.14);
  });

  test('cloneGrid creates independent copy', () => {
    const g = createGrid(5, 5, 1.0);
    const c = cloneGrid(g);
    c.data[0] = 99;
    assert.equal(g.data[0], 1.0);
    assert.equal(c.data[0], 99);
  });

  test('get and set work correctly', () => {
    const g = createGrid(5, 5);
    set(g, 2, 3, 42);
    assert.equal(get(g, 2, 3), 42);
  });

  test('get/set roundtrip on corner', () => {
    const g = createGrid(5, 5);
    set(g, 0, 0, 1);
    set(g, 4, 4, 2);
    assert.equal(get(g, 0, 0), 1);
    assert.equal(get(g, 4, 4), 2);
  });
});

// ---------------------------------------------------------------------------
// PRNG determinism
// ---------------------------------------------------------------------------

describe('seeded PRNG', () => {
  test('same seed produces same sequence', () => {
    const a = makePRNG(12345);
    const b = makePRNG(12345);
    for (let i = 0; i < 100; i++) {
      assert.equal(a(), b());
    }
  });

  test('different seeds produce different sequences', () => {
    const a = makePRNG(1);
    const b = makePRNG(2);
    let same = 0;
    for (let i = 0; i < 100; i++) {
      if (a() === b()) same++;
    }
    assert.ok(same < 5, 'different seeds should rarely match');
  });

  test('PRNG output in [0, 1)', () => {
    const rng = makePRNG(999);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      assert.ok(v >= 0 && v < 1, `value ${v} out of range`);
    }
  });

  test('PRNG seed 0 works', () => {
    const rng = makePRNG(0);
    const v = rng();
    assert.ok(v >= 0 && v < 1);
  });
});

// ---------------------------------------------------------------------------
// Heat2D construction and stability
// ---------------------------------------------------------------------------

describe('Heat2D construction', () => {
  test('default constructor', () => {
    const h = new Heat2D();
    assert.equal(h.nx, 50);
    assert.equal(h.ny, 50);
    assert.equal(h.alpha, 0.1);
  });

  test('custom dimensions', () => {
    const h = new Heat2D({ nx: 30, ny: 40 });
    assert.equal(h.nx, 30);
    assert.equal(h.ny, 40);
    assert.equal(h.grid.data.length, 1200);
  });

  test('dx/dy computed correctly', () => {
    const h = new Heat2D({ nx: 11, ny: 21, lx: 1.0, ly: 2.0 });
    assert.ok(Math.abs(h.dx - 0.1) < 1e-15);
    assert.ok(Math.abs(h.dy - 0.1) < 1e-15);
  });

  test('stability number r computed correctly', () => {
    const h = new Heat2D({ nx: 11, ny: 11, lx: 1, ly: 1, alpha: 0.1, dt: 0.001 });
    const expectedR = 0.1 * 0.001 * (1 / 0.01 + 1 / 0.01);
    assert.ok(Math.abs(h.r - expectedR) < 1e-15);
  });

  test('stable configuration detected', () => {
    const h = new Heat2D({ nx: 50, ny: 50, alpha: 0.1, dt: 0.0001 });
    assert.ok(h.stable);
  });

  test('unstable configuration detected', () => {
    const h = new Heat2D({ nx: 50, ny: 50, alpha: 1.0, dt: 0.1 });
    assert.ok(!h.stable);
  });

  test('r exactly at 0.5 boundary is stable', () => {
    // r = alpha*dt*(1/dx^2 + 1/dy^2) = 0.5
    // nx=11 -> dx=0.1, 1/dx^2=100, so 1/dx^2+1/dy^2=200
    // alpha=0.1, dt=0.025 -> r = 0.1*0.025*200 = 0.5
    const h = new Heat2D({ nx: 11, ny: 11, lx: 1, ly: 1, alpha: 0.1, dt: 0.025 });
    assert.ok(Math.abs(h.r - 0.5) < 1e-15);
    assert.ok(h.stable);
  });

  test('r just above 0.5 is unstable', () => {
    const h = new Heat2D({ nx: 11, ny: 11, lx: 1, ly: 1, alpha: 0.1, dt: 0.026 });
    assert.ok(h.r > 0.5);
    assert.ok(!h.stable);
  });

  test('getStabilityInfo returns correct structure', () => {
    const h = new Heat2D({ nx: 50, ny: 50, alpha: 0.1, dt: 0.0001 });
    const info = h.getStabilityInfo();
    assert.ok('r' in info);
    assert.ok('stable' in info);
    assert.equal(info.limit, 0.5);
    assert.ok('recommendation' in info);
  });

  test('recommendedDT returns stable dt', () => {
    const dt = recommendedDT(0.1, 0.02, 0.02, 0.4);
    const h = new Heat2D({ nx: 51, ny: 51, lx: 1, ly: 1, alpha: 0.1, dt });
    assert.ok(h.stable);
  });
});

// ---------------------------------------------------------------------------
// Dirichlet boundary conditions
// ---------------------------------------------------------------------------

describe('Dirichlet boundary conditions', () => {
  test('boundary edges set to boundaryValue', () => {
    const h = new Heat2D({ nx: 10, ny: 10, boundary: 'dirichlet', boundaryValue: 5.0 });
    for (let i = 0; i < 10; i++) {
      assert.equal(get(h.grid, i, 0), 5.0);
      assert.equal(get(h.grid, i, 9), 5.0);
      assert.equal(get(h.grid, 0, i), 5.0);
      assert.equal(get(h.grid, 9, i), 5.0);
    }
  });

  test('boundary maintained after FTCS step', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001, boundary: 'dirichlet', boundaryValue: 2.0 });
    h.setInitial((x, y) => 10.0);
    h.stepFTCS();
    for (let i = 0; i < 20; i++) {
      assert.equal(get(h.grid, i, 0), 2.0);
      assert.equal(get(h.grid, i, 19), 2.0);
      assert.equal(get(h.grid, 0, i), 2.0);
      assert.equal(get(h.grid, 19, i), 2.0);
    }
  });

  test('interior evolves while boundary fixed', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001, boundary: 'dirichlet', boundaryValue: 0.0 });
    h.setInitial((x, y) => (x > 0.2 && x < 0.8 && y > 0.2 && y < 0.8 ? 1.0 : 0.0));
    const initialCenter = get(h.grid, 10, 10);
    h.runFTCS(10);
    const finalCenter = get(h.grid, 10, 10);
    assert.ok(finalCenter < initialCenter, 'center should cool down');
    assert.equal(get(h.grid, 0, 10), 0.0, 'boundary stays at 0');
  });
});

// ---------------------------------------------------------------------------
// Neumann boundary conditions
// ---------------------------------------------------------------------------

describe('Neumann boundary conditions', () => {
  test('neumann boundary copies adjacent interior', () => {
    const h = new Heat2D({ nx: 10, ny: 10, boundary: 'neumann' });
    h.setInitial((x, y) => x + y);
    // After _applyBoundary, edge should equal adjacent interior
    // Left edge (i=0) should equal col 1
    for (let j = 1; j < 9; j++) {
      assert.ok(Math.abs(get(h.grid, 0, j) - get(h.grid, 1, j)) < 1e-15);
    }
  });

  test('neumann conserves total heat (insulated)', () => {
    const h = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt: 0.0001, boundary: 'neumann' });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    const initialHeat = h.totalHeat();
    h.runFTCS(50);
    const finalHeat = h.totalHeat();
    // Neumann (zero-gradient) conserves the interior heat integral exactly:
    // the discrete Laplacian telescopes to zero net flux across the interior.
    const drift = Math.abs(finalHeat - initialHeat) / Math.abs(initialHeat);
    assert.ok(drift < 1e-10, `heat drift ${drift} should be < 1e-10 for insulated boundary`);
  });

  test('neumann hot spot diffuses without losing mass', () => {
    const h = new Heat2D({ nx: 40, ny: 40, alpha: 0.05, dt: 0.0002, boundary: 'neumann' });
    h.setGaussianHotspot(0.5, 0.5, 0.08, 1.0);
    const h0 = h.totalHeat();
    h.runFTCS(200);
    const h1 = h.totalHeat();
    assert.ok(Math.abs(h1 - h0) / h0 < 1e-10, `FTCS Neumann drift ${Math.abs(h1 - h0) / h0} should be < 1e-10`);
    // Max value should decrease (diffusion spreads heat)
    assert.ok(h.maxValue() < 1.0);
  });

  test('neumann conserves heat for near-wall hotspot (FTCS)', () => {
    // Hotspot adjacent to the insulated left wall: the mirror boundary
    // must still conserve the interior heat integral to machine precision.
    const h = new Heat2D({ nx: 40, ny: 40, lx: 1, ly: 1, alpha: 0.1, dt: 0.0002, boundary: 'neumann' });
    h.setGaussianHotspot(0.06, 0.5, 0.03, 1.0);
    const h0 = h.totalHeat();
    h.runFTCS(200);
    const h1 = h.totalHeat();
    const drift = Math.abs(h1 - h0) / h0;
    assert.ok(drift < 1e-10, `FTCS near-wall Neumann drift ${drift} should be < 1e-10`);
  });
});

// ---------------------------------------------------------------------------
// FTCS explicit solver
// ---------------------------------------------------------------------------

describe('FTCS explicit solver', () => {
  test('single step changes interior', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    const before = Float64Array.from(h.grid.data);
    h.stepFTCS();
    let changed = false;
    for (let k = 0; k < before.length; k++) {
      if (Math.abs(h.grid.data[k] - before[k]) > 1e-15) { changed = true; break; }
    }
    assert.ok(changed, 'FTCS step should change the field');
  });

  test('time advances correctly', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h.stepFTCS();
    assert.ok(Math.abs(h.time - 0.001) < 1e-15);
    h.stepFTCS();
    assert.ok(Math.abs(h.time - 0.002) < 1e-15);
    assert.equal(h.stepCount, 2);
  });

  test('runFTCS advances multiple steps', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h.runFTCS(10);
    assert.equal(h.stepCount, 10);
    assert.ok(Math.abs(h.time - 0.01) < 1e-14);
  });

  test('unstable FTCS throws', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 1.0, dt: 0.1 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    assert.throws(() => h.stepFTCS(), /unstable/i);
  });

  test('hot spot diffuses: max decreases, spread increases', () => {
    const h = new Heat2D({ nx: 40, ny: 40, alpha: 0.1, dt: 0.0002 });
    h.setGaussianHotspot(0.5, 0.5, 0.05, 1.0);
    const max0 = h.maxValue();
    h.runFTCS(100);
    const max1 = h.maxValue();
    assert.ok(max1 < max0, 'peak should decrease due to diffusion');
  });

  test('symmetry preserved for symmetric initial condition', () => {
    const h = new Heat2D({ nx: 41, ny: 41, alpha: 0.1, dt: 0.0001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h.runFTCS(20);
    // Check symmetry: u(i,j) == u(nx-1-i, j) and u(i,j) == u(i, ny-1-j)
    for (let j = 1; j < 40; j++) {
      for (let i = 1; i < 20; i++) {
        const a = get(h.grid, i, j);
        const b = get(h.grid, 40 - i, j);
        assert.ok(Math.abs(a - b) < 1e-12, `symmetry broken at (${i},${j}): ${a} vs ${b}`);
      }
    }
  });

  test('zero field stays zero', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001 });
    h.setInitial(() => 0);
    h.runFTCS(10);
    for (let k = 0; k < h.grid.data.length; k++) {
      assert.equal(h.grid.data[k], 0);
    }
  });

  test('constant interior with dirichlet boundary decays', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001, boundaryValue: 0 });
    h.setInitial((x, y) => {
      if (x > 0.01 && x < 0.99 && y > 0.01 && y < 0.99) return 1.0;
      return 0.0;
    });
    const total0 = h.totalHeat();
    h.runFTCS(200);
    const total1 = h.totalHeat();
    assert.ok(total1 < total0, 'heat should flow out through Dirichlet boundaries');
  });
});

// ---------------------------------------------------------------------------
// Fourier eigenmode analytical benchmark
// ---------------------------------------------------------------------------

describe('Fourier eigenmode benchmark', () => {
  test('setFourierMode creates correct initial condition', () => {
    const h = new Heat2D({ nx: 50, ny: 50, lx: 1, ly: 1 });
    h.setFourierMode(1.0);
    // At center (0.5, 0.5): sin(pi*0.5)*sin(pi*0.5) = 1
    const center = get(h.grid, 25, 25);
    assert.ok(Math.abs(center - 1.0) < 0.01, `center=${center}`);
    // At corner (0,0): sin(0)*sin(0) = 0
    assert.ok(Math.abs(get(h.grid, 0, 0)) < 1e-15);
  });

  test('analyticalFourier at t=0 matches initial condition', () => {
    const h = new Heat2D({ nx: 50, ny: 50, lx: 1, ly: 1 });
    h.setFourierMode(1.0);
    const analytical = h.analyticalFourier(0, 1.0);
    for (let k = 0; k < h.grid.data.length; k++) {
      assert.ok(Math.abs(h.grid.data[k] - analytical.data[k]) < 1e-15);
    }
  });

  test('analytical decay rate is correct', () => {
    // Use nx=51 so center (i=25) is at exactly x=0.5 where sin(pi*0.5)=1
    const h = new Heat2D({ nx: 51, ny: 51, lx: 1, ly: 1, alpha: 0.1 });
    const t = 0.5;
    const analytical = h.analyticalFourier(t, 1.0);
    const expectedLambda = 0.1 * (Math.PI * Math.PI + Math.PI * Math.PI);
    const expectedDecay = Math.exp(-expectedLambda * t);
    // Center value at (0.5, 0.5): sin(pi/2)*sin(pi/2)*exp(-lambda*t) = exp(-lambda*t)
    const center = analytical.data[25 * 51 + 25];
    assert.ok(Math.abs(center - expectedDecay) < 1e-10);
  });

  test('FTCS numerical solution converges to analytical', () => {
    const h = new Heat2D({ nx: 40, ny: 40, lx: 1, ly: 1, alpha: 0.1, dt: 0.0001 });
    h.setFourierMode(1.0);
    const finalTime = 0.05;
    const steps = Math.round(finalTime / h.dt);
    h.runFTCS(steps);
    const err = h.fourierError(1.0);
    // L2 error should be small for fine grid and small dt
    assert.ok(err.l2 < 0.01, `L2 error ${err.l2} too large`);
    assert.ok(err.linf < 0.02, `Linf error ${err.linf} too large`);
  });

  test('Fourier error increases with coarser grid', () => {
    const fine = new Heat2D({ nx: 80, ny: 80, lx: 1, ly: 1, alpha: 0.1, dt: 0.00005 });
    fine.setFourierMode(1.0);
    fine.runFTCS(Math.round(0.02 / fine.dt));
    const errFine = fine.fourierError(1.0);

    const coarse = new Heat2D({ nx: 20, ny: 20, lx: 1, ly: 1, alpha: 0.1, dt: 0.0008 });
    coarse.setFourierMode(1.0);
    coarse.runFTCS(Math.round(0.02 / coarse.dt));
    const errCoarse = coarse.fourierError(1.0);

    assert.ok(errCoarse.l2 > errFine.l2, 'coarser grid should have larger error');
  });

  test('fourierError returns correct structure', () => {
    const h = new Heat2D({ nx: 30, ny: 30, lx: 1, ly: 1, alpha: 0.1, dt: 0.0001 });
    h.setFourierMode(1.0);
    h.runFTCS(10);
    const err = h.fourierError(1.0);
    assert.ok('l2' in err);
    assert.ok('linf' in err);
    assert.ok('time' in err);
    assert.ok(err.l2 >= 0);
    assert.ok(err.linf >= 0);
    assert.ok(err.linf >= err.l2 || err.l2 < 1e-15); // linf >= l2 for normalized grids
  });

  test('amplitude scales analytical solution linearly', () => {
    const h = new Heat2D({ nx: 30, ny: 30, lx: 1, ly: 1 });
    const a1 = h.analyticalFourier(0.1, 1.0);
    const a2 = h.analyticalFourier(0.1, 2.0);
    for (let k = 0; k < a1.data.length; k++) {
      assert.ok(Math.abs(a2.data[k] - 2 * a1.data[k]) < 1e-15);
    }
  });

  test('long-time decay approaches zero', () => {
    const h = new Heat2D({ nx: 30, ny: 30, lx: 1, ly: 1, alpha: 0.1 });
    // lambda = 0.1 * 2 * pi^2 ≈ 1.97, exp(-1.97*20) ≈ 7e-18
    const analytical = h.analyticalFourier(20.0, 1.0);
    let maxVal = 0;
    for (let k = 0; k < analytical.data.length; k++) {
      maxVal = Math.max(maxVal, Math.abs(analytical.data[k]));
    }
    assert.ok(maxVal < 1e-10, `solution should decay to ~0 at large t, got ${maxVal}`);
  });
});

// ---------------------------------------------------------------------------
// ADI implicit solver
// ---------------------------------------------------------------------------

describe('ADI implicit solver', () => {
  test('ADI step advances time', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    h.stepADI();
    assert.ok(Math.abs(h.time - 0.001) < 1e-15);
    assert.equal(h.stepCount, 1);
  });

  test('ADI is stable even with large dt', () => {
    // ADI is unconditionally stable; use dt that would be unstable for FTCS
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.01 });
    assert.ok(!h.stable, 'FTCS would be unstable with this dt');
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    // ADI should not throw
    h.stepADI();
    h.stepADI();
    // Field should remain bounded
    assert.ok(h.maxValue() < 10, 'ADI should remain bounded');
    assert.ok(h.minValue() > -10, 'ADI should remain bounded');
  });

  test('ADI diffuses hot spot', () => {
    const h = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt: 0.001 });
    h.setGaussianHotspot(0.5, 0.5, 0.08, 1.0);
    const max0 = h.maxValue();
    for (let i = 0; i < 20; i++) h.stepADI();
    const max1 = h.maxValue();
    assert.ok(max1 < max0, 'ADI should diffuse the hot spot');
  });

  test('ADI preserves symmetry', () => {
    const h = new Heat2D({ nx: 31, ny: 31, alpha: 0.1, dt: 0.001 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    for (let i = 0; i < 5; i++) h.stepADI();
    for (let j = 1; j < 30; j++) {
      for (let i = 1; i < 15; i++) {
        const a = get(h.grid, i, j);
        const b = get(h.grid, 30 - i, j);
        assert.ok(Math.abs(a - b) < 1e-10, `ADI symmetry broken at (${i},${j})`);
      }
    }
  });

  test('ADI matches FTCS for small dt (both approximate same PDE)', () => {
    const dt = 0.00005;
    const ftcs = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt });
    ftcs.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    const adi = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt });
    adi.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);

    for (let i = 0; i < 10; i++) {
      ftcs.stepFTCS();
      adi.stepADI();
    }

    // Both should be close (same PDE, different discretization)
    let maxDiff = 0;
    for (let k = 0; k < ftcs.grid.data.length; k++) {
      maxDiff = Math.max(maxDiff, Math.abs(ftcs.grid.data[k] - adi.grid.data[k]));
    }
    assert.ok(maxDiff < 0.01, `FTCS and ADI diverged: maxDiff=${maxDiff}`);
  });

  test('ADI with Neumann BC conserves heat for uniform plate (insulated)', () => {
    // A uniform insulated plate must conserve 100% of its heat.
    // This is the critical regression test: the tridiagonal solves must
    // incorporate the zero-gradient Neumann condition in the first and
    // last rows, otherwise heat leaks through the boundary.
    const h = new Heat2D({ nx: 30, ny: 30, lx: 1, ly: 1, alpha: 0.1, dt: 0.01, boundary: 'neumann' });
    h.setInitial(() => 1.0);
    const heat0 = h.totalHeat();
    for (let i = 0; i < 50; i++) h.stepADI();
    const heat1 = h.totalHeat();
    const drift = Math.abs(heat1 - heat0) / heat0;
    assert.ok(drift < 1e-12, `ADI Neumann uniform plate drift ${drift} should be at machine precision`);
  });

  test('ADI with Neumann BC conserves heat for non-uniform field', () => {
    // A localized hotspot on an insulated plate conserves the interior heat
    // integral to machine precision: each half-step's tridiagonal solve
    // telescopes to zero net flux, and the post-sweep Neumann write-back
    // keeps the explicit operator reading current-time mirror boundaries.
    const h = new Heat2D({ nx: 40, ny: 40, lx: 1, ly: 1, alpha: 0.1, dt: 0.002, boundary: 'neumann' });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 1.0);
    const heat0 = h.totalHeat();
    for (let i = 0; i < 100; i++) h.stepADI();
    const heat1 = h.totalHeat();
    const drift = Math.abs(heat1 - heat0) / heat0;
    assert.ok(drift < 1e-10, `ADI Neumann Gaussian drift ${drift} should be < 1e-10`);
  });

  test('ADI with Neumann BC conserves heat for near-wall hotspot', () => {
    // Hotspot adjacent to the insulated left wall: the mirror boundary and
    // the post-sweep Neumann write-back must still conserve interior heat.
    const h = new Heat2D({ nx: 40, ny: 40, lx: 1, ly: 1, alpha: 0.1, dt: 0.002, boundary: 'neumann' });
    h.setGaussianHotspot(0.06, 0.5, 0.03, 1.0);
    const heat0 = h.totalHeat();
    for (let i = 0; i < 100; i++) h.stepADI();
    const heat1 = h.totalHeat();
    const drift = Math.abs(heat1 - heat0) / heat0;
    assert.ok(drift < 1e-10, `ADI near-wall Neumann drift ${drift} should be < 1e-10`);
  });

  test('ADI with Dirichlet BC handles nonzero boundary value correctly', () => {
    // With a nonzero Dirichlet boundary, the boundary contribution must
    // appear on the RHS of the tridiagonal system. Use a large dt (ADI is
    // unconditionally stable) and enough steps for heat to diffuse inward.
    const h = new Heat2D({ nx: 20, ny: 20, lx: 1, ly: 1, alpha: 0.1, dt: 0.1, boundary: 'dirichlet', boundaryValue: 5.0 });
    h.setInitial(() => 0.0);
    // After many ADI steps, interior should approach boundaryValue (5.0)
    for (let i = 0; i < 200; i++) h.stepADI();
    const center = get(h.grid, 10, 10);
    assert.ok(center > 4.0, `center ${center} should approach boundary value 5.0`);
    // Boundary cells must remain at boundaryValue
    assert.equal(get(h.grid, 0, 10), 5.0);
    assert.equal(get(h.grid, 19, 10), 5.0);
  });
});

// ---------------------------------------------------------------------------
// Gauss-Seidel steady-state solver
// ---------------------------------------------------------------------------

describe('Gauss-Seidel steady-state solver', () => {
  test('solves Laplace equation with Dirichlet BCs', () => {
    const h = new Heat2D({ nx: 30, ny: 30, boundary: 'dirichlet', boundaryValue: 0 });
    // Set top edge to 1, others to 0
    for (let i = 0; i < 30; i++) {
      set(h.grid, i, 29, 1.0);
    }
    const result = h.solveSteadyState(5000, 1e-8);
    assert.ok(result.iterations > 0);
    assert.ok(result.residual < 1e-6, `residual ${result.residual} too large`);
    // Center should be between 0 and 1
    const center = get(h.grid, 15, 15);
    assert.ok(center > 0 && center < 1, `center=${center} out of range`);
  });

  test('steady-state with hot top edge: center approaches 0.5 by symmetry', () => {
    const h = new Heat2D({ nx: 41, ny: 41, boundary: 'dirichlet', boundaryValue: 0 });
    // Top edge = 1, bottom edge = 0, left/right = linear interpolation
    for (let i = 0; i < 41; i++) {
      set(h.grid, i, 40, 1.0);
      set(h.grid, i, 0, 0.0);
    }
    for (let j = 0; j < 41; j++) {
      const v = j / 40;
      set(h.grid, 0, j, v);
      set(h.grid, 40, j, v);
    }
    h.solveSteadyState(10000, 1e-10);
    // At center, linear profile would give 0.5
    const center = get(h.grid, 20, 20);
    assert.ok(Math.abs(center - 0.5) < 0.05, `center=${center} expected ~0.5`);
  });

  test('steady-state residual decreases monotonically (eventually)', () => {
    const h = new Heat2D({ nx: 20, ny: 20, boundary: 'dirichlet', boundaryValue: 0 });
    for (let i = 0; i < 20; i++) set(h.grid, i, 19, 1.0);
    const r1 = h.solveSteadyState(100, 1e-15);
    const r2 = h.solveSteadyState(100, 1e-15);
    // Second call starts from already-solved state, should converge faster
    assert.ok(r2.iterations <= r1.iterations + 1);
  });

  test('steady-state with source term', () => {
    const h = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, boundary: 'dirichlet', boundaryValue: 0 });
    h.addSource(15, 15, 1.0);
    const result = h.solveSteadyState(5000, 1e-8);
    assert.ok(result.residual < 1e-6);
    // Center should be positive (heat source)
    assert.ok(get(h.grid, 15, 15) > 0);
  });

  test('solveSteadyState returns iterations and residual', () => {
    const h = new Heat2D({ nx: 15, ny: 15 });
    const result = h.solveSteadyState(100, 1e-10);
    assert.ok('iterations' in result);
    assert.ok('residual' in result);
    assert.ok(typeof result.iterations === 'number');
    assert.ok(typeof result.residual === 'number');
  });
});

// ---------------------------------------------------------------------------
// Source terms
// ---------------------------------------------------------------------------

describe('source terms', () => {
  test('addSource and clearSources', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001 });
    h.addSource(10, 10, 5.0);
    assert.equal(h.sources.length, 1);
    h.clearSources();
    assert.equal(h.sources.length, 0);
  });

  test('source increases temperature at source location', () => {
    const h = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt: 0.0001, boundary: 'neumann' });
    h.setInitial(() => 0);
    h.addSource(15, 15, 100.0);
    h.runFTCS(50);
    assert.ok(get(h.grid, 15, 15) > 0, 'source should heat up its cell');
  });

  test('multiple sources accumulate', () => {
    const h = new Heat2D({ nx: 30, ny: 30, alpha: 0.1, dt: 0.0001, boundary: 'neumann' });
    h.setInitial(() => 0);
    h.addSource(10, 10, 50.0);
    h.addSource(20, 20, 50.0);
    h.runFTCS(50);
    assert.ok(get(h.grid, 10, 10) > 0);
    assert.ok(get(h.grid, 20, 20) > 0);
  });

  test('source at same location stacks', () => {
    const h = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001, boundary: 'neumann' });
    h.setInitial(() => 0);
    h.addSource(10, 10, 30.0);
    h.addSource(10, 10, 70.0);
    h.runFTCS(30);
    const single = new Heat2D({ nx: 20, ny: 20, alpha: 0.1, dt: 0.0001, boundary: 'neumann' });
    single.setInitial(() => 0);
    single.addSource(10, 10, 100.0);
    single.runFTCS(30);
    assert.ok(Math.abs(get(h.grid, 10, 10) - get(single.grid, 10, 10)) < 1e-10);
  });
});

// ---------------------------------------------------------------------------
// Telemetry
// ---------------------------------------------------------------------------

describe('telemetry', () => {
  test('totalHeat sums interior cells (neumann ghost edges excluded)', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'neumann' });
    h.setInitial(() => 1.0);
    // Interior is (10-2)*(10-2) = 64 cells at 1.0; mirror ghost edges excluded
    const expected = 64 * h.dx * h.dy;
    assert.ok(Math.abs(h.totalHeat() - expected) < 1e-12);
  });

  test('totalHeat with dirichlet boundary excludes edges', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'dirichlet', boundaryValue: 0 });
    h.setInitial(() => 1.0);
    // Interior is (10-2)*(10-2) = 64 cells at 1.0, edges at 0
    const interiorCells = 64;
    const expected = interiorCells * h.dx * h.dy;
    assert.ok(Math.abs(h.totalHeat() - expected) < 1e-12);
  });

  test('l2Norm of unit field (neumann)', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'neumann' });
    h.setInitial(() => 1.0);
    const expected = Math.sqrt(100 * h.dx * h.dy);
    assert.ok(Math.abs(h.l2Norm() - expected) < 1e-12);
  });

  test('maxValue and minValue (neumann, no boundary override)', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'neumann' });
    h.setInitial((x, y) => x * 10 + y);
    // With neumann, edges copy adjacent interior.
    // Max of x*10+y in interior is at (8,8): x=8/9, y=8/9 -> 80/9+8/9 = 88/9 ≈ 9.78
    // Corner (9,9) copies from interior, so max ≈ 9.78
    assert.ok(h.maxValue() > 9 && h.maxValue() < 10, `max=${h.maxValue()}`);
    assert.ok(h.minValue() >= 0, `min=${h.minValue()}`);
  });

  test('maxValue and minValue with dirichlet zero boundary', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'dirichlet', boundaryValue: 0 });
    h.setInitial((x, y) => x * 10 + y);
    // Edges are forced to 0, so min=0
    assert.ok(Math.abs(h.minValue() - 0) < 1e-12);
    // Max is in the interior, at (8,8): x=8/9, y=8/9 -> 80/9+8/9 = 88/9 ≈ 9.78
    assert.ok(h.maxValue() > 9 && h.maxValue() < 11, `max=${h.maxValue()}`);
  });

  test('time and stepCount start at zero', () => {
    const h = new Heat2D({ nx: 10, ny: 10 });
    assert.equal(h.time, 0);
    assert.equal(h.stepCount, 0);
  });
});

// ---------------------------------------------------------------------------
// Initial condition helpers
// ---------------------------------------------------------------------------

describe('initial condition helpers', () => {
  test('setGaussianHotspot creates peak at center', () => {
    const h = new Heat2D({ nx: 51, ny: 51, lx: 1, ly: 1 });
    h.setGaussianHotspot(0.5, 0.5, 0.1, 2.0);
    const center = get(h.grid, 25, 25);
    assert.ok(Math.abs(center - 2.0) < 0.01);
    // Far corner should be near zero
    assert.ok(get(h.grid, 2, 2) < 0.01);
  });

  test('setInitial with custom function (interior point)', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'neumann' });
    h.setInitial((x, y) => x * x + y * y);
    // Check interior point (5,5): x=5/9, y=5/9
    const x = 5 / 9;
    const y = 5 / 9;
    assert.ok(Math.abs(get(h.grid, 5, 5) - (x * x + y * y)) < 1e-12);
  });

  test('setInitial with dirichlet boundary forces edges', () => {
    const h = new Heat2D({ nx: 10, ny: 10, lx: 1, ly: 1, boundary: 'dirichlet', boundaryValue: 0 });
    h.setInitial((x, y) => x * x + y * y);
    // Corner (9,9) is on boundary, forced to 0
    assert.equal(get(h.grid, 9, 9), 0);
    // Interior (5,5) keeps its value
    const x = 5 / 9;
    const y = 5 / 9;
    assert.ok(Math.abs(get(h.grid, 5, 5) - (x * x + y * y)) < 1e-12);
  });

  test('setInitial resets time and steps', () => {
    const h = new Heat2D({ nx: 10, ny: 10, alpha: 0.1, dt: 0.001 });
    h.setInitial(() => 1);
    h.runFTCS(5);
    assert.equal(h.stepCount, 5);
    h.setInitial(() => 2);
    assert.equal(h.stepCount, 0);
    assert.equal(h.time, 0);
  });
});

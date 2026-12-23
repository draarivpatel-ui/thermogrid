/**
 * ThermoGrid - NBody Engine Tests
 * Deterministic: zero Math.random(). Run with: node --test tests/
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  Body,
  NBodySystem,
  NBodySimulation,
  stepEuler,
  stepRK4,
  stepVerlet,
  makeKeplerCircular,
  makeKeplerEccentric,
  makeFigure8,
  makeSunEarthJupiter,
} from '../src/engine/nbody.js';
import { estimateOrder } from '../src/engine/convergence.js';

// ---------------------------------------------------------------------------
// Body and system basics
// ---------------------------------------------------------------------------

describe('Body and NBodySystem', () => {
  test('Body constructor', () => {
    const b = new Body(2.0, 1, 2, 3, 4, 'test');
    assert.equal(b.mass, 2.0);
    assert.equal(b.pos.x, 1);
    assert.equal(b.pos.y, 2);
    assert.equal(b.vel.x, 3);
    assert.equal(b.vel.y, 4);
    assert.equal(b.name, 'test');
  });

  test('Body clone creates independent copy', () => {
    const b = new Body(1.0, 1, 2, 3, 4);
    const c = b.clone();
    c.pos.x = 99;
    assert.equal(b.pos.x, 1);
    assert.equal(c.pos.x, 99);
  });

  test('NBodySystem clone', () => {
    const s = makeKeplerCircular();
    const c = s.clone();
    c.bodies[0].pos.x = 99;
    assert.notEqual(s.bodies[0].pos.x, 99);
  });

  test('computeForces: two bodies attract', () => {
    const b1 = new Body(1.0, 0, 0, 0, 0);
    const b2 = new Body(1.0, 1, 0, 0, 0);
    const s = new NBodySystem([b1, b2], 1.0);
    s.computeForces();
    // b1 should be pulled toward b2 (+x direction)
    assert.ok(b1.force.x > 0);
    assert.ok(b2.force.x < 0);
    // Newton's third law
    assert.ok(Math.abs(b1.force.x + b2.force.x) < 1e-15);
  });

  test('computeForces: force magnitude follows inverse square', () => {
    const b1 = new Body(1.0, 0, 0, 0, 0);
    const b2 = new Body(1.0, 1, 0, 0, 0);
    const s = new NBodySystem([b1, b2], 1.0);
    s.computeForces();
    const f1 = Math.abs(b1.force.x);

    const c1 = new Body(1.0, 0, 0, 0, 0);
    const c2 = new Body(1.0, 2, 0, 0, 0);
    const s2 = new NBodySystem([c1, c2], 1.0);
    s2.computeForces();
    const f2 = Math.abs(c1.force.x);

    // Double distance -> quarter force
    assert.ok(Math.abs(f1 / f2 - 4) < 1e-10);
  });

  test('softening prevents singularity', () => {
    const b1 = new Body(1.0, 0, 0, 0, 0);
    const b2 = new Body(1.0, 0, 0, 0, 0); // same position!
    const s = new NBodySystem([b1, b2], 1.0, 0.1);
    s.computeForces();
    // Force should be finite (not NaN/Infinity)
    assert.ok(Number.isFinite(b1.force.x));
    assert.ok(Number.isFinite(b1.force.y));
  });
});

// ---------------------------------------------------------------------------
// Conserved quantities
// ---------------------------------------------------------------------------

describe('conserved quantities', () => {
  test('kineticEnergy calculation', () => {
    const b = new Body(2.0, 0, 0, 3, 4);
    const s = new NBodySystem([b], 1.0);
    // KE = 0.5 * m * v^2 = 0.5 * 2 * 25 = 25
    assert.ok(Math.abs(s.kineticEnergy() - 25) < 1e-15);
  });

  test('potentialEnergy for two bodies', () => {
    const b1 = new Body(1.0, 0, 0, 0, 0);
    const b2 = new Body(1.0, 2, 0, 0, 0);
    const s = new NBodySystem([b1, b2], 1.0);
    // PE = -G*m1*m2/r = -1*1*1/2 = -0.5
    assert.ok(Math.abs(s.potentialEnergy() - (-0.5)) < 1e-15);
  });

  test('totalEnergy = KE + PE', () => {
    const s = makeKeplerCircular();
    const ke = s.kineticEnergy();
    const pe = s.potentialEnergy();
    assert.ok(Math.abs(s.totalEnergy() - (ke + pe)) < 1e-15);
  });

  test('angularMomentum for circular orbit', () => {
    // Single body in circular orbit: L = m * r * v
    const m = 2.0;
    const r = 3.0;
    const v = 4.0;
    const b = new Body(m, r, 0, 0, v);
    const s = new NBodySystem([b], 1.0);
    // Lz = m * (x*vy - y*vx) = m * r * v
    assert.ok(Math.abs(s.angularMomentum() - m * r * v) < 1e-15);
  });

  test('totalMomentum calculation', () => {
    const b1 = new Body(1.0, 0, 0, 1, 0);
    const b2 = new Body(2.0, 0, 0, 0, 3);
    const s = new NBodySystem([b1, b2], 1.0);
    const p = s.totalMomentum();
    assert.ok(Math.abs(p.x - 1.0) < 1e-15);
    assert.ok(Math.abs(p.y - 6.0) < 1e-15);
  });

  test('centerOfMass calculation', () => {
    const b1 = new Body(1.0, 0, 0, 0, 0);
    const b2 = new Body(3.0, 4, 0, 0, 0);
    const s = new NBodySystem([b1, b2], 1.0);
    const com = s.centerOfMass();
    assert.ok(Math.abs(com.x - 3.0) < 1e-15); // (1*0 + 3*4)/4 = 3
    assert.ok(Math.abs(com.mass - 4.0) < 1e-15);
  });
});

// ---------------------------------------------------------------------------
// Kepler presets
// ---------------------------------------------------------------------------

describe('Kepler presets', () => {
  test('makeKeplerCircular creates correct system', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    assert.equal(s.bodies.length, 2);
    assert.equal(s.bodies[0].mass, 1.0);
    assert.equal(s.bodies[1].mass, 0.001);
    // Orbiter at (1, 0) with velocity (0, sqrt(G*M/r)) = (0, 1)
    assert.ok(Math.abs(s.bodies[1].pos.x - 1.0) < 1e-15);
    assert.ok(Math.abs(s.bodies[1].vel.y - 1.0) < 1e-15);
  });

  test('makeKeplerEccentric creates correct system', () => {
    const s = makeKeplerEccentric(1.0, 1.0, 0.001, 1.0, 0.5);
    assert.equal(s.bodies.length, 2);
    // At periapsis r=1, e=0.5: a = r/(1-e) = 2
    // v_peri = sqrt(G*M*(1+e)/(a*(1-e))) = sqrt(1*1.5/(2*0.5)) = sqrt(1.5)
    const expectedV = Math.sqrt(1.5);
    assert.ok(Math.abs(s.bodies[1].vel.y - expectedV) < 1e-10);
  });

  test('Kepler circular orbit: total energy is negative (bound)', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    assert.ok(s.totalEnergy() < 0, 'bound orbit should have negative total energy');
  });

  test('Kepler circular orbit: angular momentum is nonzero', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    assert.ok(Math.abs(s.angularMomentum()) > 0);
  });
});

// ---------------------------------------------------------------------------
// Figure-8 preset
// ---------------------------------------------------------------------------

describe('Figure-8 preset', () => {
  test('makeFigure8 creates three equal masses', () => {
    const s = makeFigure8(1.0);
    assert.equal(s.bodies.length, 3);
    for (const b of s.bodies) assert.equal(b.mass, 1.0);
  });

  test('Figure-8 total momentum is zero', () => {
    const s = makeFigure8(1.0);
    const p = s.totalMomentum();
    assert.ok(Math.abs(p.x) < 1e-10, `px=${p.x}`);
    assert.ok(Math.abs(p.y) < 1e-10, `py=${p.y}`);
  });

  test('Figure-8 center of mass at origin', () => {
    const s = makeFigure8(1.0);
    const com = s.centerOfMass();
    assert.ok(Math.abs(com.x) < 1e-10);
    assert.ok(Math.abs(com.y) < 1e-10);
  });

  test('Figure-8 angular momentum is zero', () => {
    const s = makeFigure8(1.0);
    assert.ok(Math.abs(s.angularMomentum()) < 1e-10);
  });
});

// ---------------------------------------------------------------------------
// Sun-Earth-Jupiter preset
// ---------------------------------------------------------------------------

describe('Sun-Earth-Jupiter preset', () => {
  test('creates three bodies', () => {
    const s = makeSunEarthJupiter(1.0);
    assert.equal(s.bodies.length, 3);
    assert.equal(s.bodies[0].name, 'sun');
    assert.equal(s.bodies[1].name, 'earth');
    assert.equal(s.bodies[2].name, 'jupiter');
  });

  test('sun is most massive', () => {
    const s = makeSunEarthJupiter(1.0);
    assert.ok(s.bodies[0].mass > s.bodies[1].mass);
    assert.ok(s.bodies[0].mass > s.bodies[2].mass);
  });
});

// ---------------------------------------------------------------------------
// Forward Euler integrator
// ---------------------------------------------------------------------------

describe('Forward Euler integrator', () => {
  test('advances time', () => {
    const s = makeKeplerCircular();
    stepEuler(s, 0.001);
    assert.ok(Math.abs(s.time - 0.001) < 1e-15);
  });

  test('energy drift is positive (systematic gain/loss)', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim = new NBodySimulation(s, 'euler');
    sim.run(0.001, 2000, 100);
    const drift = sim.getFinalEnergyDrift();
    // Euler is not symplectic; energy drifts systematically
    assert.ok(drift > 1e-6, `Euler should drift, got ${drift}`);
  });

  test('euler energy drift grows with time', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim = new NBodySimulation(s, 'euler');
    sim.run(0.001, 500, 100);
    const drift1 = sim.getFinalEnergyDrift();
    sim.run(0.001, 1500, 100);
    const drift2 = sim.getFinalEnergyDrift();
    assert.ok(drift2 > drift1, 'Euler drift should grow over time');
  });
});

// ---------------------------------------------------------------------------
// RK4 integrator
// ---------------------------------------------------------------------------

describe('RK4 integrator', () => {
  test('advances time', () => {
    const s = makeKeplerCircular();
    stepRK4(s, 0.001);
    assert.ok(Math.abs(s.time - 0.001) < 1e-15);
  });

  test('RK4 more accurate than Euler for same dt (short time)', () => {
    const sEuler = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sRK4 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const simEuler = new NBodySimulation(sEuler, 'euler');
    const simRK4 = new NBodySimulation(sRK4, 'rk4');
    simEuler.run(0.001, 500, 100);
    simRK4.run(0.001, 500, 100);
    assert.ok(
      simRK4.getFinalEnergyDrift() < simEuler.getFinalEnergyDrift(),
      'RK4 should have smaller energy drift than Euler for same dt'
    );
  });

  test('RK4 energy drift is small for moderate dt', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim = new NBodySimulation(s, 'rk4');
    sim.run(0.001, 2000, 100);
    const drift = sim.getFinalEnergyDrift();
    assert.ok(drift < 0.01, `RK4 drift ${drift} should be small`);
  });
});

// ---------------------------------------------------------------------------
// Velocity Verlet integrator
// ---------------------------------------------------------------------------

describe('Velocity Verlet integrator', () => {
  test('advances time', () => {
    const s = makeKeplerCircular();
    stepVerlet(s, 0.001);
    assert.ok(Math.abs(s.time - 0.001) < 1e-15);
  });

  test('Verlet energy drift is bounded (symplectic property)', () => {
    const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim = new NBodySimulation(s, 'verlet');
    sim.run(0.001, 5000, 100);
    const drift = sim.getFinalEnergyDrift();
    // Symplectic: energy error remains bounded over long time
    assert.ok(drift < 0.001, `Verlet drift ${drift} should be very small`);
  });

  test('Verlet outperforms Euler over long horizon', () => {
    const sEuler = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sVerlet = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const simEuler = new NBodySimulation(sEuler, 'euler');
    const simVerlet = new NBodySimulation(sVerlet, 'verlet');
    simEuler.run(0.001, 5000, 200);
    simVerlet.run(0.001, 5000, 200);
    assert.ok(
      simVerlet.getMaxEnergyDrift() < simEuler.getMaxEnergyDrift(),
      'Verlet max drift should be less than Euler max drift'
    );
  });

  test('Verlet angular momentum conserved better than Euler', () => {
    const sEuler = makeKeplerEccentric(1.0, 1.0, 0.001, 1.0, 0.5);
    const sVerlet = makeKeplerEccentric(1.0, 1.0, 0.001, 1.0, 0.5);
    const simEuler = new NBodySimulation(sEuler, 'euler');
    const simVerlet = new NBodySimulation(sVerlet, 'verlet');
    simEuler.run(0.001, 3000, 100);
    simVerlet.run(0.001, 3000, 100);
    assert.ok(
      simVerlet.getFinalAngularMomentumDrift() <= simEuler.getFinalAngularMomentumDrift() + 1e-10,
      'Verlet should conserve Lz at least as well as Euler'
    );
  });

  test('Verlet on Figure-8: energy bounded', () => {
    const s = makeFigure8(1.0);
    const sim = new NBodySimulation(s, 'verlet');
    sim.run(0.001, 3000, 100);
    const drift = sim.getMaxEnergyDrift();
    assert.ok(drift < 0.01, `Figure-8 Verlet drift ${drift} should be bounded`);
  });

  test('Verlet on Figure-8: trajectory stays bounded', () => {
    const s = makeFigure8(1.0);
    const sim = new NBodySimulation(s, 'verlet');
    sim.run(0.001, 2000, 100);
    // All positions should remain within reasonable bounds
    for (const h of sim.history) {
      for (const p of h.positions) {
        assert.ok(Math.abs(p.x) < 5, `x=${p.x} out of bounds`);
        assert.ok(Math.abs(p.y) < 5, `y=${p.y} out of bounds`);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Side-by-side comparison
// ---------------------------------------------------------------------------

describe('integrator comparison', () => {
  test('all three methods conserve angular momentum for central forces', () => {
    // For Kepler (central force), Lz should be exactly conserved by all methods
    // in the continuous limit. Check that drift is small for all.
    const methods = ['euler', 'rk4', 'verlet'];
    for (const method of methods) {
      const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      const sim = new NBodySimulation(s, method);
      sim.run(0.0005, 2000, 100);
      const lzDrift = sim.getFinalAngularMomentumDrift();
      assert.ok(lzDrift < 0.01, `${method} Lz drift ${lzDrift} too large`);
    }
  });

  test('energy drift ordering: Verlet and RK4 both beat Euler (long horizon)', () => {
    // Over long horizons with moderate dt, symplectic Verlet and high-order RK4
    // both dramatically outperform first-order Euler.
    const dt = 0.005;
    const steps = 5000;
    const results = {};
    for (const method of ['euler', 'rk4', 'verlet']) {
      const s = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      const sim = new NBodySimulation(s, method);
      sim.run(dt, steps, 100);
      results[method] = sim.getMaxEnergyDrift();
    }
    // Euler (first-order, non-symplectic) drifts systematically
    assert.ok(results.euler > 1e-4, `Euler drift ${results.euler} should be significant`);
    // Verlet (symplectic) bounds energy error
    assert.ok(results.verlet < results.euler, `Verlet ${results.verlet} < Euler ${results.euler}`);
    // RK4 (fourth-order) also beats Euler for moderate dt
    assert.ok(results.rk4 < results.euler, `RK4 ${results.rk4} < Euler ${results.euler}`);
  });

  test('Verlet energy drift is bounded over very long horizon (symplectic property)', () => {
    // The defining property of symplectic integrators: energy error remains
    // bounded over exponentially long timescales, unlike non-symplectic methods.
    const dt = 0.01;
    const s1 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim1 = new NBodySimulation(s1, 'verlet');
    sim1.run(dt, 2000, 100);
    const drift1 = sim1.getMaxEnergyDrift();

    // Run 5x longer
    const s2 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim2 = new NBodySimulation(s2, 'verlet');
    sim2.run(dt, 10000, 200);
    const drift2 = sim2.getMaxEnergyDrift();

    // Verlet: bounded error means drift2 should not be dramatically larger than drift1
    // (unlike Euler where error grows linearly with time)
    assert.ok(drift2 < drift1 * 10, `Verlet drift grew from ${drift1} to ${drift2} (should be bounded)`);

    // Contrast with Euler: error grows linearly
    const s3 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim3 = new NBodySimulation(s3, 'euler');
    sim3.run(dt, 2000, 100);
    const eDrift1 = sim3.getMaxEnergyDrift();

    const s4 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
    const sim4 = new NBodySimulation(s4, 'euler');
    sim4.run(dt, 10000, 200);
    const eDrift2 = sim4.getMaxEnergyDrift();

    // Euler error grows substantially over 5x time
    assert.ok(eDrift2 > eDrift1 * 2, `Euler drift grew from ${eDrift1} to ${eDrift2} (expected linear growth)`);
  });

  test('smaller dt reduces energy drift for all methods', () => {
    // Use larger dt values so truncation error dominates roundoff error.
    // For RK4 at very small dt, error is at machine precision floor (~1e-15).
    for (const method of ['euler', 'rk4', 'verlet']) {
      const s1 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      const sim1 = new NBodySimulation(s1, method);
      sim1.run(0.02, 500, 50);
      const drift1 = sim1.getFinalEnergyDrift();

      const s2 = makeKeplerCircular(1.0, 1.0, 0.001, 1.0);
      const sim2 = new NBodySimulation(s2, method);
      sim2.run(0.01, 1000, 100);
      const drift2 = sim2.getFinalEnergyDrift();

      assert.ok(drift2 < drift1, `${method}: smaller dt should reduce drift (${drift2} vs ${drift1})`);
    }
  });
});

// ---------------------------------------------------------------------------
// NBodySimulation class
// ---------------------------------------------------------------------------

describe('NBodySimulation', () => {
  test('records initial state', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    assert.equal(sim.history.length, 1);
    assert.equal(sim.history[0].time, 0);
  });

  test('initialEnergy captured correctly', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    assert.ok(Math.abs(sim.initialEnergy - s.totalEnergy()) < 1e-15);
  });

  test('history records positions', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    sim.run(0.001, 10, 1);
    for (const h of sim.history) {
      assert.ok(Array.isArray(h.positions));
      assert.equal(h.positions.length, 2);
    }
  });

  test('getMaxEnergyDrift tracks maximum', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'euler');
    sim.run(0.001, 500, 10);
    const maxDrift = sim.getMaxEnergyDrift();
    const finalDrift = sim.getFinalEnergyDrift();
    assert.ok(maxDrift >= finalDrift);
  });

  test('unknown method throws', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    sim.method = 'unknown';
    assert.throws(() => sim.step(0.001), /unknown/i);
  });

  test('energyDrift is zero at t=0', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    assert.equal(sim.history[0].energyDrift, 0);
  });

  test('angularMomentumDrift is zero at t=0', () => {
    const s = makeKeplerCircular();
    const sim = new NBodySimulation(s, 'verlet');
    assert.equal(sim.history[0].angularMomentumDrift, 0);
  });
});

// ---------------------------------------------------------------------------
// Position L2 convergence against exact analytical circular orbit
// ---------------------------------------------------------------------------

describe('position L2 convergence vs exact circular orbit', () => {
  // For a circular Kepler orbit with G=M=1, r=1 and a negligible orbiter
  // mass (so the central body stays fixed at the origin), the exact
  // solution is (cos(t), sin(t)). We integrate to T=1.0 and measure the
  // position L2 error at successively halved timesteps.
  // Timesteps dt = 0.2, 0.1, 0.05, 0.025 are large enough to stay well
  // above the float64 rounding error floor.

  const T_FINAL = 1.0;

  function positionL2Error(method, dt) {
    const system = makeKeplerCircular(1.0, 1.0, 1e-12, 1.0);
    const sim = new NBodySimulation(system, method);
    const steps = Math.round(T_FINAL / dt);
    for (let s = 0; s < steps; s++) sim.step(dt);
    const orbiter = system.bodies[1];
    const dxErr = orbiter.pos.x - Math.cos(T_FINAL);
    const dyErr = orbiter.pos.y - Math.sin(T_FINAL);
    return Math.sqrt(dxErr * dxErr + dyErr * dyErr);
  }

  test('Euler shows ~order 1 position convergence', () => {
    const dts = [0.2, 0.1, 0.05, 0.025];
    const errors = dts.map((dt) => positionL2Error('euler', dt));
    const orders = estimateOrder(errors);
    for (const p of orders) {
      assert.ok(p > 0.7 && p < 1.3, `Euler order ${p} should be ~1`);
    }
  });

  test('Verlet shows ~order 2 position convergence', () => {
    const dts = [0.2, 0.1, 0.05, 0.025];
    const errors = dts.map((dt) => positionL2Error('verlet', dt));
    const orders = estimateOrder(errors);
    for (const p of orders) {
      assert.ok(p > 1.7 && p < 2.3, `Verlet order ${p} should be ~2`);
    }
  });

  test('RK4 shows ~order 4 position convergence', () => {
    const dts = [0.2, 0.1, 0.05, 0.025];
    const errors = dts.map((dt) => positionL2Error('rk4', dt));
    const orders = estimateOrder(errors);
    for (const p of orders) {
      assert.ok(p > 3.5 && p < 4.5, `RK4 order ${p} should be ~4`);
    }
  });

  test('all methods converge (error decreases with smaller dt)', () => {
    for (const method of ['euler', 'rk4', 'verlet']) {
      const e1 = positionL2Error(method, 0.2);
      const e2 = positionL2Error(method, 0.025);
      assert.ok(e2 < e1, `${method}: error at dt=0.025 (${e2}) should be less than at dt=0.2 (${e1})`);
    }
  });
});

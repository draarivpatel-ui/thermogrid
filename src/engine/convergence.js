/**
 * ThermoGrid - Convergence & Error Order Analyzer
 *
 * Empirical order-of-accuracy estimator:
 *   p = log(e_prev / e_curr) / log(h_prev / h_curr)
 *
 * Runs a solver at successively refined mesh/timestep levels and
 * estimates the observed order of accuracy. Compares against
 * theoretical orders: O(h), O(h^2), O(h^4).
 *
 * Zero Math.random(). Fully deterministic.
 */

/**
 * Estimate empirical order of accuracy from a sequence of errors
 * at successively refined grid spacings.
 *
 *   p = log(e_prev / e_curr) / log(h_prev / h_curr)
 *
 * @param {number[]} errors - errors at h_0, h_1, h_2, ...
 * @param {number[]|null} hValues - grid spacings matching errors; when
 *   omitted, consecutive levels are assumed to halve (ratio 2).
 * @returns {number[]} - order estimates between consecutive levels
 */
export function estimateOrder(errors, hValues = null) {
  const orders = [];
  for (let i = 0; i < errors.length - 1; i++) {
    if (errors[i + 1] <= 0 || errors[i] <= 0) {
      orders.push(NaN);
      continue;
    }
    const hPrev = hValues ? hValues[i] : 1.0;
    const hCurr = hValues ? hValues[i + 1] : 0.5;
    const p = Math.log(errors[i] / errors[i + 1]) / Math.log(hPrev / hCurr);
    orders.push(p);
  }
  return orders;
}

/**
 * Full convergence study runner.
 *
 * @param {object} opts
 *   solveFn(h) => error  - function that solves at grid spacing h and returns error
 *   h0                  - coarsest grid spacing
 *   levels              - number of refinement levels
 *   refinementFactor    - default 2 (halving)
 * @returns {{h: number[], errors: number[], orders: number[]}}
 */
export function runConvergenceStudy(opts) {
  const { solveFn, h0, levels = 4, refinementFactor = 2 } = opts;
  const h = [];
  const errors = [];

  let currentH = h0;
  for (let i = 0; i < levels; i++) {
    h.push(currentH);
    const err = solveFn(currentH);
    errors.push(err);
    currentH /= refinementFactor;
  }

  const orders = estimateOrder(errors, h);
  return { h, errors, orders };
}

/**
 * Compare observed order against theoretical order.
 *
 * @param {number} observed
 * @param {number} theoretical
 * @param {number} tolerance
 * @returns {{observed: number, theoretical: number, match: boolean, deviation: number}}
 */
export function compareOrder(observed, theoretical, tolerance = 0.15) {
  const deviation = Math.abs(observed - theoretical);
  return {
    observed,
    theoretical,
    match: deviation <= tolerance,
    deviation,
  };
}

/**
 * Richardon extrapolation: given two solutions at h and h/2 with
 * known order p, estimate the exact solution and the error.
 *
 * exact ≈ f_{h/2} + (f_{h/2} - f_h) / (2^p - 1)
 */
export function richardsonExtrapolate(fh, fh2, p) {
  const factor = Math.pow(2, p) - 1;
  return fh2 + (fh2 - fh) / factor;
}

/**
 * Convergence study for the 2D heat equation FTCS solver.
 * Solves the Fourier eigenmode problem at successive refinements
 * and measures L2 error against the analytical solution.
 *
 * @param {object} baseOpts - base options for Heat2D
 * @param {number} finalTime - time at which to compare
 * @param {number} levels - refinement levels
 */
export async function heatConvergenceStudy(baseOpts, finalTime, levels = 4) {
  // Dynamic import to avoid circular deps in browser
  const { Heat2D } = await import('./heat2d.js');

  const results = [];
  let nx = baseOpts.nx ?? 20;

  for (let level = 0; level < levels; level++) {
    const n = nx * Math.pow(2, level);
    const dx = baseOpts.lx / (n - 1);
    const dy = baseOpts.ly / (n - 1);
    // Scale dt with dx^2 for FTCS stability and consistency
    const dt = 0.4 * dx * dx / (2 * baseOpts.alpha);
    const steps = Math.ceil(finalTime / dt);

    const solver = new Heat2D({
      ...baseOpts,
      nx: n,
      ny: n,
      dt,
    });
    solver.setFourierMode(1.0);
    solver.runFTCS(steps);

    const err = solver.fourierError(1.0);
    results.push({
      n,
      h: dx,
      dt,
      l2Error: err.l2,
      linfError: err.linf,
    });
  }

  const errors = results.map((r) => r.l2Error);
  const orders = estimateOrder(errors, results.map((r) => r.h));

  return { results, orders };
}

/**
 * Convergence study for the wave equation leapfrog solver.
 */
export async function waveConvergenceStudy(baseOpts, finalTime, levels = 4) {
  const { Wave2D } = await import('./wave2d.js');

  const results = [];
  let nx = baseOpts.nx ?? 40;

  for (let level = 0; level < levels; level++) {
    const n = nx * Math.pow(2, level);
    const dx = baseOpts.lx / (n - 1);
    const dy = baseOpts.ly / (n - 1);
    const dt = 0.8 * dx / (baseOpts.c * Math.SQRT2);
    const steps = Math.ceil(finalTime / dt);

    const solver = new Wave2D({
      ...baseOpts,
      nx: n,
      ny: n,
      dt,
    });
    solver.setGaussianPulse(baseOpts.lx / 2, baseOpts.ly / 2, 0.1, 1.0);
    solver.run(steps);

    // For wave equation, we compare against a reference fine-grid solution
    // or track energy drift as the error metric
    results.push({
      n,
      h: dx,
      dt,
      energyDrift: solver.getEnergyDrift(),
      maxAbs: solver.maxAbsValue(),
    });
  }

  return { results };
}

/**
 * Convergence study for N-body integrators.
 * Measures energy drift vs timestep size.
 */
export async function nbodyConvergenceStudy(systemFactory, method, dtList, stepsPerOrbit) {
  const { NBodySimulation } = await import('./nbody.js');

  const results = [];

  for (const dt of dtList) {
    const system = systemFactory();
    const sim = new NBodySimulation(system, method);
    const steps = Math.ceil(stepsPerOrbit / dt);
    sim.run(dt, steps, Math.max(1, Math.floor(steps / 100)));

    results.push({
      dt,
      steps,
      energyDrift: sim.getFinalEnergyDrift(),
      maxEnergyDrift: sim.getMaxEnergyDrift(),
      angularMomentumDrift: sim.getFinalAngularMomentumDrift(),
    });
  }

  // Estimate order from energy drift vs dt
  const errors = results.map((r) => r.energyDrift);
  const orders = estimateOrder(errors, results.map((r) => r.dt));

  return { results, orders };
}

/**
 * Format convergence results as a printable table string.
 */
export function formatConvergenceTable(studyResult, title = 'Convergence Study') {
  const lines = [];
  lines.push(`=== ${title} ===`);
  lines.push('');
  lines.push('Level | h (grid)      | Error (L2)     | Observed Order');
  lines.push('------|---------------|----------------|---------------');

  const { h, errors, orders } = studyResult;
  for (let i = 0; i < h.length; i++) {
    const orderStr = i < orders.length ? orders[i].toFixed(4) : '---';
    lines.push(
      ` ${i}    | ${h[i].toExponential(6)} | ${errors[i].toExponential(6)} | ${orderStr}`
    );
  }
  lines.push('');

  return lines.join('\n');
}

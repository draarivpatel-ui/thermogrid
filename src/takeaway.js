/**
 * ThermoGrid - Live Physics Verdict Helper
 *
 * Pure functions that compute a concise, plain-English, data-backed
 * physics verdict for the active tab from live simulation state.
 * No DOM access, no Math.random(). Fully deterministic and unit-testable.
 *
 * Each function returns { headline, detail, tone } where tone is one of:
 *   'good' | 'warn' | 'bad' | 'info'
 */

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

function fmtSci(v, digits = 2) {
  if (v === 0) return '0';
  if (!isFinite(v)) return String(v);
  const abs = Math.abs(v);
  if (abs >= 0.01 && abs < 10000) {
    return v.toFixed(abs >= 100 ? 1 : digits + 2);
  }
  return v.toExponential(digits);
}

// ---------------------------------------------------------------------------
// Heat PDE verdict
// ---------------------------------------------------------------------------

/**
 * @param {object} s
 *   method        'ftcs' | 'adi' | 'steady'
 *   r             CFL stability number (alpha*dt*(1/dx^2 + 1/dy^2))
 *   stable        boolean
 *   boundary      'dirichlet' | 'neumann'
 *   peakTemp      current maximum grid value
 *   totalHeat     current interior heat integral
 *   initialHeat   interior heat integral at step 0 (for drift)
 *   steadyResidual  final Gauss-Seidel residual (steady method only)
 *   steps         step count
 */
export function heatVerdict(s) {
  const methodLabel = { ftcs: 'FTCS explicit', adi: 'ADI implicit', steady: 'Gauss-Seidel steady' }[s.method] || s.method;

  if (s.method === 'steady') {
    if (s.steadyResidual == null || !isFinite(s.steadyResidual)) {
      return {
        headline: 'Gauss-Seidel steady selected: run a solve to compute residual',
        detail: 'No steady-state iteration has been run yet for the current grid. Convergence target: residual < 1e-6.',
        tone: 'info',
      };
    }
    const residual = s.steadyResidual;
    const converged = residual < 1e-6;
    return {
      headline: `Steady-state solved: residual ${fmtSci(residual)} after Gauss-Seidel iteration`,
      detail: `Peak temperature ${fmtSci(s.peakTemp)}. ${converged ? 'Residual below 1e-6 tolerance: converged.' : 'Residual above 1e-6: increase iterations.'}`,
      tone: converged ? 'good' : 'warn',
    };
  }

  const isADI = s.method === 'adi';
  if (!isADI && !s.stable) {
    return {
      headline: `${methodLabel} UNSTABLE: CFL r = ${s.r.toFixed(4)} exceeds the 0.5 limit`,
      detail: 'Reduce dt or alpha, or increase grid spacing dx/dy. The solution will blow up.',
      tone: 'bad',
    };
  }

  const stabilityText = isADI
    ? `CFL r = ${s.r.toFixed(4)} (unconditionally stable)`
    : `CFL r = ${s.r.toFixed(4)} (stable, limit 0.5)`;
  const parts = [
    `${methodLabel}`,
    stabilityText,
    `peak ${fmtSci(s.peakTemp)}`,
  ];

  let tone = 'good';
  if (s.boundary === 'neumann' && s.initialHeat > 0) {
    const drift = Math.abs(s.totalHeat - s.initialHeat) / Math.abs(s.initialHeat);
    if (drift < 1e-10) {
      parts.push(`Neumann drift ${fmtSci(drift)} (heat conserved to machine precision)`);
    } else if (drift < 1e-6) {
      parts.push(`Neumann drift ${fmtSci(drift)} (small but above machine precision)`);
      tone = 'warn';
    } else {
      parts.push(`Neumann drift ${fmtSci(drift)} (heat leak detected)`);
      tone = 'bad';
    }
  } else if (s.boundary === 'dirichlet') {
    parts.push('Dirichlet edges (heat sink)');
  }

  return {
    headline: parts.join(' | '),
    detail: `${s.steps} steps elapsed. Governing equation: u_t = alpha * (u_xx + u_yy).`,
    tone,
  };
}

// ---------------------------------------------------------------------------
// Wave PDE verdict
// ---------------------------------------------------------------------------

/**
 * @param {object} s
 *   preset        'double-slit' | 'gaussian' | 'custom'
 *   c             wave speed
 *   cfl           Courant number (c*dt*sqrt(1/dx^2 + 1/dy^2))
 *   stable        boolean
 *   boundary      'absorbing' | 'reflective'
 *   energy        current total wave energy
 *   energyDrift   relative energy drift |E-E0|/|E0|
 *   steps         step count
 */
export function waveVerdict(s) {
  const presetLabel = { 'double-slit': 'Double-slit interference', gaussian: 'Gaussian pulse', custom: 'Custom initial condition' }[s.preset] || s.preset;

  if (!s.stable) {
    return {
      headline: `Wave solver UNSTABLE: Courant C = ${s.cfl.toFixed(4)} exceeds the 1.0 limit`,
      detail: 'Reduce dt or wave speed c. The leapfrog scheme will diverge.',
      tone: 'bad',
    };
  }

  const parts = [
    presetLabel,
    `c = ${s.c}`,
    `Courant C = ${s.cfl.toFixed(4)} (stable, limit 1.0)`,
    `energy ${fmtSci(s.energy)}`,
  ];

  let tone = 'good';
  if (s.boundary === 'reflective') {
    if (s.energyDrift < 1e-6) {
      parts.push(`energy drift ${fmtSci(s.energyDrift)} (conserved)`);
    } else if (s.energyDrift < 1e-2) {
      parts.push(`energy drift ${fmtSci(s.energyDrift)} (minor)`);
      tone = 'warn';
    } else {
      parts.push(`energy drift ${fmtSci(s.energyDrift)} (significant)`);
      tone = 'bad';
    }
  } else {
    parts.push('Mur absorbing boundaries (energy exits domain by design)');
    tone = 'info';
  }

  return {
    headline: parts.join(' | '),
    detail: `${s.steps} steps elapsed. Governing equation: u_tt = c^2 * (u_xx + u_yy).`,
    tone,
  };
}

// ---------------------------------------------------------------------------
// N-Body verdict
// ---------------------------------------------------------------------------

/**
 * @param {object} s
 *   system        human-readable system name
 *   orbits        elapsed orbital count (float)
 *   methods       array of { name, finalDrift, maxDrift }
 */
export function nbodyVerdict(s) {
  if (!s.methods || s.methods.length === 0) {
    return {
      headline: 'N-Body integrator comparison ready',
      detail: 'Select methods and click Run Comparison to measure energy drift across integrators.',
      tone: 'info',
    };
  }

  const orbitStr = s.orbits != null ? `${s.orbits.toFixed(2)} orbits` : 'partial orbit';
  const methodSummaries = s.methods.map((m) => {
    const label = { euler: 'Forward Euler', rk4: 'Classic RK4', verlet: 'Velocity Verlet' }[m.name] || m.name;
    return `${label} drift ${fmtSci(m.finalDrift)}`;
  });

  // Find the best (lowest drift) method
  let best = s.methods[0];
  for (const m of s.methods) {
    if (m.finalDrift < best.finalDrift) best = m;
  }
  const bestLabel = { euler: 'Forward Euler', rk4: 'Classic RK4', verlet: 'Velocity Verlet' }[best.name] || best.name;

  let tone = 'good';
  if (best.finalDrift > 1e-2) tone = 'bad';
  else if (best.finalDrift > 1e-6) tone = 'warn';

  const symplecticNote = s.methods.some((m) => m.name === 'verlet')
    ? ' Velocity Verlet is symplectic: energy error stays bounded over long times.'
    : '';

  return {
    headline: `${s.system} over ${orbitStr}: ${methodSummaries.join(' | ')}`,
    detail: `Best: ${bestLabel} (lowest drift).${symplecticNote} Governing invariant: E(t) = K + U.`,
    tone,
  };
}

// ---------------------------------------------------------------------------
// Convergence Lab verdict
// ---------------------------------------------------------------------------

/**
 * @param {object} s
 *   study          human-readable study name
 *   orders         array of observed order estimates (numbers)
 *   expectedOrder  theoretical order (e.g. 2 for O(h^2))
 *   tolerance      match tolerance (default 0.3)
 */
export function convergenceVerdict(s) {
  if (!s.orders || s.orders.length === 0) {
    return {
      headline: 'Convergence Lab ready',
      detail: 'Run a study to measure the observed order of accuracy against theory.',
      tone: 'info',
    };
  }

  const tol = s.tolerance ?? 0.3;
  const validOrders = s.orders.filter((p) => isFinite(p));
  if (validOrders.length === 0) {
    return {
      headline: `${s.study}: unable to estimate order (zero or invalid errors)`,
      detail: 'Check that the solver produces nonzero, decreasing errors across refinement levels.',
      tone: 'bad',
    };
  }

  // Use the last (finest) order estimate as the headline number
  const observed = validOrders[validOrders.length - 1];
  const expected = s.expectedOrder;
  const match = Math.abs(observed - expected) <= tol;

  const orderStr = observed.toFixed(3);
  const expectedStr = `O(h^${expected})`;

  if (match) {
    const allMatch = validOrders.every((p) => Math.abs(p - expected) <= tol);
    const detail = allMatch
      ? `All ${validOrders.length} refinement levels within ${tol} of theory. The discretization is converging at the expected rate.`
      : `Finest refinement level is within ${tol} of theory (${validOrders.length} levels measured; coarser grids still entering asymptotic range).`;
    return {
      headline: `${s.study}: measured order p = ${orderStr} matches theoretical ${expectedStr}`,
      detail,
      tone: 'good',
    };
  }

  const direction = observed < expected ? 'below' : 'above';
  return {
    headline: `${s.study}: measured order p = ${orderStr} is ${direction} theoretical ${expectedStr}`,
    detail: `Deviation ${Math.abs(observed - expected).toFixed(3)} exceeds tolerance ${tol}. Check grid resolution, timestep scaling, or float64 rounding floor.`,
    tone: 'warn',
  };
}

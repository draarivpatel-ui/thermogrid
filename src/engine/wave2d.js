/**
 * ThermoGrid - 2D Acoustic/Elastic Wave PDE Solver
 *
 * Solves u_tt = c^2 * (u_xx + u_yy) using second-order central-difference
 * leapfrog (Verlet) time integration.
 *
 * CFL condition: C = c*dt*sqrt(1/dx^2 + 1/dy^2) <= 1
 *
 * Boundary conditions: reflective (Dirichlet u=0) and absorbing (Mur 1st order).
 * Presets: Gaussian pulse, double-slit diffraction.
 * Tracks discrete wave energy: E = sum( 0.5*(u_t)^2 + 0.5*c^2*|grad u|^2 ) * dA
 *
 * Zero Math.random(). Fully deterministic.
 */

import { createGrid } from './heat2d.js';

export class Wave2D {
  /**
   * @param {object} opts
   *   nx, ny          grid dimensions
   *   lx, ly          physical domain sizes
   *   c               wave speed
   *   dt              timestep
   *   boundary        'reflective' | 'absorbing'
   */
  constructor(opts = {}) {
    this.nx = opts.nx ?? 100;
    this.ny = opts.ny ?? 100;
    this.lx = opts.lx ?? 1.0;
    this.ly = opts.ly ?? 1.0;
    this.c = opts.c ?? 1.0;
    this.dt = opts.dt ?? 0.001;
    this.boundary = opts.boundary ?? 'reflective';

    this.dx = this.lx / (this.nx - 1);
    this.dy = this.ly / (this.ny - 1);

    // CFL number for 2D wave equation
    this.cfl = this.c * this.dt * Math.sqrt(1 / (this.dx * this.dx) + 1 / (this.dy * this.dy));
    this.stable = this.cfl <= 1.0;

    // Three time levels for leapfrog: u^{n-1}, u^n, u^{n+1}
    this.uPrev = createGrid(this.nx, this.ny);
    this.uCurr = createGrid(this.nx, this.ny);
    this.uNext = createGrid(this.nx, this.ny);

    // Wall mask for barrier boundaries (e.g. double-slit). 1 = wall cell
    // (field forced to 0 every step), 0 = open cell. Null when unused.
    this.wallMask = null;

    this.time = 0;
    this.stepCount = 0;

    // Energy history for conservation tracking
    this.energyHistory = [];
    this._recordEnergy();

    this._applyBoundary();
  }

  // -- boundary handling ----------------------------------------------------

  /**
   * Apply boundary conditions to all three time-level buffers.
   * Used at initialization. For reflective: Dirichlet u=0.
   * For absorbing: copy adjacent interior (Mur is applied per-step in step()).
   */
  _applyBoundary() {
    const { nx, ny } = this;
    if (this.boundary === 'reflective') {
      for (const g of [this.uPrev, this.uCurr, this.uNext]) {
        for (let i = 0; i < nx; i++) {
          g.data[i] = 0;
          g.data[(ny - 1) * nx + i] = 0;
        }
        for (let j = 0; j < ny; j++) {
          g.data[j * nx] = 0;
          g.data[j * nx + (nx - 1)] = 0;
        }
      }
    } else if (this.boundary === 'absorbing') {
      // At initialization, just copy adjacent interior to boundary.
      // The Mur ABC is applied per-step inside step().
      for (const g of [this.uPrev, this.uCurr, this.uNext]) {
        for (let i = 0; i < nx; i++) {
          g.data[i] = g.data[nx + i];
          g.data[(ny - 1) * nx + i] = g.data[(ny - 2) * nx + i];
        }
        for (let j = 0; j < ny; j++) {
          g.data[j * nx] = g.data[j * nx + 1];
          g.data[j * nx + (nx - 1)] = g.data[j * nx + (nx - 2)];
        }
      }
    }
  }

  /**
   * Mur first-order absorbing boundary condition.
   * Applied to uNext (time n+1) using uCurr (time n) BEFORE buffer rotation.
   *
   * u^{n+1}_{0,j} = u^n_{1,j} + ((c*dt - dx)/(c*dt + dx)) * (u^{n+1}_{1,j} - u^n_{0,j})
   */
  _applyMurBoundary() {
    const { nx, ny } = this;
    const uOld = this.uCurr.data;  // time level n
    const uNew = this.uNext.data;  // time level n+1 (interior already computed)

    const cx = (this.c * this.dt - this.dx) / (this.c * this.dt + this.dx);
    const cy = (this.c * this.dt - this.dy) / (this.c * this.dt + this.dy);

    // Left and right edges (i=0 and i=nx-1), interior j
    for (let j = 1; j < ny - 1; j++) {
      // Left edge
      uNew[j * nx] =
        uOld[j * nx + 1] + cx * (uNew[j * nx + 1] - uOld[j * nx]);
      // Right edge
      uNew[j * nx + (nx - 1)] =
        uOld[j * nx + (nx - 2)] + cx * (uNew[j * nx + (nx - 2)] - uOld[j * nx + (nx - 1)]);
    }

    // Bottom and top edges (j=0 and j=ny-1), interior i
    for (let i = 1; i < nx - 1; i++) {
      // Bottom
      uNew[i] = uOld[nx + i] + cy * (uNew[nx + i] - uOld[i]);
      // Top
      uNew[(ny - 1) * nx + i] =
        uOld[(ny - 2) * nx + i] + cy * (uNew[(ny - 2) * nx + i] - uOld[(ny - 1) * nx + i]);
    }

    // Corners: average of adjacent edge values
    uNew[0] = 0.5 * (uNew[1] + uNew[nx]);
    uNew[nx - 1] = 0.5 * (uNew[nx - 2] + uNew[2 * nx - 1]);
    uNew[(ny - 1) * nx] = 0.5 * (uNew[(ny - 1) * nx + 1] + uNew[(ny - 2) * nx]);
    uNew[ny * nx - 1] = 0.5 * (uNew[ny * nx - 2] + uNew[(ny - 1) * nx - 1]);
  }

  // -- initial conditions ---------------------------------------------------

  setInitial(displacementFn, velocityFn = null) {
    this.wallMask = null;
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = i * this.dx;
        const y = j * this.dy;
        const k = j * this.nx + i;
        this.uCurr.data[k] = displacementFn(x, y, i, j);
        if (velocityFn) {
          // u^{-1} = u^0 - dt * v^0 + 0.5*dt^2 * c^2 * Laplacian(u^0)
          this.uPrev.data[k] = this.uCurr.data[k] - this.dt * velocityFn(x, y, i, j);
        } else {
          this.uPrev.data[k] = this.uCurr.data[k];
        }
      }
    }
    this._applyBoundary();
    // Compute u^{-1} properly with leapfrog startup if velocity given
    if (velocityFn) {
      this._leapfrogStartup(velocityFn);
    }
    this.time = 0;
    this.stepCount = 0;
    this.energyHistory = [];
    this._recordEnergy();
  }

  _leapfrogStartup(velocityFn) {
    // Use Taylor expansion: u^{-1} = u^0 - dt*v^0 + 0.5*dt^2*c^2*Lap(u^0)
    const { nx, ny } = this;
    const c2 = this.c * this.c;
    const rx = c2 * this.dt * this.dt / (this.dx * this.dx);
    const ry = c2 * this.dt * this.dt / (this.dy * this.dy);
    const u0 = Float64Array.from(this.uCurr.data);

    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        const x = i * this.dx;
        const y = j * this.dy;
        const lap =
          rx * (u0[k + 1] - 2 * u0[k] + u0[k - 1]) +
          ry * (u0[k + nx] - 2 * u0[k] + u0[k - nx]);
        this.uPrev.data[k] = u0[k] - this.dt * velocityFn(x, y, i, j) + 0.5 * lap;
      }
    }
    this._applyBoundary();
  }

  setGaussianPulse(cx, cy, sigma, amplitude) {
    this.setInitial((x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      return amplitude * Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
    });
  }

  /**
   * Set up a double-slit diffraction scenario:
   * - A vertical barrier wall at x = wallX spanning the full domain height,
   *   with two slits centered at y = ly/2 +/- slitSeparation/2, each of
   *   width slitWidth.
   * - Wall cells are stored in this.wallMask and forced to u=0 on EVERY
   *   step() so the barrier is a genuine physical obstacle, not just an
   *   initial condition.
   * - Initial field is a plane-wave-like Gaussian pulse traveling toward
   *   the wall from the left.
   */
  setDoubleSlit(slitSeparation, slitWidth, amplitude, wallX) {
    const { nx, ny } = this;

    // Initial condition: Gaussian pulse in x (uniform in y) centered left
    // of the wall, given an initial velocity u_t = -c * du/dx so it travels
    // cleanly toward the barrier (+x) as a right-moving wave u(x,t) =
    // f(x - c*t). Without this velocity the static pulse would split into
    // left- and right-going halves and only half the energy would reach
    // the slits. After passing through the slits, cylindrical wavefronts
    // emerge and interfere behind the barrier.
    const pulseX = wallX * 0.35;
    const pulseSigma = wallX * 0.12;
    const sigma2 = pulseSigma * pulseSigma;
    const pulse = (x) => {
      const dxp = x - pulseX;
      return amplitude * Math.exp(-(dxp * dxp) / (2 * sigma2));
    };
    this.setInitial(
      (x, y) => pulse(x),
      (x, y) => (this.c * pulse(x) * (x - pulseX)) / sigma2
    );

    // Build the wall mask AFTER setInitial (which clears any prior mask).
    // 1 = barrier cell, 0 = open
    this.wallMask = new Uint8Array(nx * ny);
    const wallI = Math.round(wallX / this.dx);
    const slitCenter1 = this.ly / 2 - slitSeparation / 2;
    const slitCenter2 = this.ly / 2 + slitSeparation / 2;

    for (let j = 0; j < ny; j++) {
      const y = j * this.dy;
      const inSlit1 = Math.abs(y - slitCenter1) <= slitWidth / 2;
      const inSlit2 = Math.abs(y - slitCenter2) <= slitWidth / 2;
      if (inSlit1 || inSlit2) continue; // slit: leave open
      // Wall occupies a thin vertical strip around wallX
      for (let di = -1; di <= 1; di++) {
        const i = wallI + di;
        if (i >= 0 && i < nx) {
          this.wallMask[j * nx + i] = 1;
        }
      }
    }

    // Zero the wall cells in all time levels
    this._applyWallMask();
  }

  /**
   * Force all wall-mask cells to zero across all three time-level buffers.
   * Called after setDoubleSlit and at the end of every step().
   */
  _applyWallMask() {
    if (!this.wallMask) return;
    const mask = this.wallMask;
    for (const g of [this.uPrev, this.uCurr, this.uNext]) {
      const d = g.data;
      for (let k = 0; k < mask.length; k++) {
        if (mask[k] === 1) d[k] = 0;
      }
    }
  }

  // -- leapfrog step --------------------------------------------------------

  /**
   * One leapfrog step:
   * u^{n+1} = 2*u^n - u^{n-1} + c^2*dt^2 * Laplacian(u^n)
   */
  step() {
    if (!this.stable) {
      throw new Error(
        `Wave CFL unstable: C=${this.cfl.toFixed(6)} > 1. Reduce dt or c.`
      );
    }
    const { nx, ny } = this;
    const curr = this.uCurr.data;
    const prev = this.uPrev.data;
    const next = this.uNext.data;

    const c2dt2 = this.c * this.c * this.dt * this.dt;
    const rx = c2dt2 / (this.dx * this.dx);
    const ry = c2dt2 / (this.dy * this.dy);

    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        const lap =
          rx * (curr[k + 1] - 2 * curr[k] + curr[k - 1]) +
          ry * (curr[k + nx] - 2 * curr[k] + curr[k - nx]);
        next[k] = 2 * curr[k] - prev[k] + lap;
      }
    }

    // Apply absorbing boundary to uNext before rotation (Mur needs uCurr and uNext)
    if (this.boundary === 'absorbing') {
      this._applyMurBoundary();
    }

    // Rotate: prev <- curr, curr <- next, next <- prev (old prev buffer reused)
    const tmp = this.uPrev;
    this.uPrev = this.uCurr;
    this.uCurr = this.uNext;
    this.uNext = tmp;

    // For reflective, zero out edges on all buffers
    if (this.boundary === 'reflective') {
      this._applyBoundary();
    }

    // Enforce wall mask (barrier cells stay at zero forever)
    this._applyWallMask();

    this.time += this.dt;
    this.stepCount++;
    this._recordEnergy();
  }

  run(steps) {
    for (let s = 0; s < steps; s++) this.step();
  }

  // -- energy tracking ------------------------------------------------------

  /**
   * Discrete wave energy summed over interior cells:
   * E = sum( 0.5 * ((u^n - u^{n-1})/dt)^2 + 0.5 * c^2 * |grad u^n|^2 ) * dA
   * The kinetic term uses the backward time difference (u^n - u^{n-1})/dt;
   * the gradient uses central spatial differences.
   */
  computeEnergy() {
    const { nx, ny } = this;
    const curr = this.uCurr.data;
    const prev = this.uPrev.data;
    const c2 = this.c * this.c;
    const dA = this.dx * this.dy;

    let kinetic = 0;
    let potential = 0;

    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        // Kinetic: 0.5 * (du/dt)^2 using backward time difference
        const dudt = (curr[k] - prev[k]) / this.dt;
        kinetic += 0.5 * dudt * dudt;

        // Potential: 0.5 * c^2 * |grad u|^2
        const dudx = (curr[k + 1] - curr[k - 1]) / (2 * this.dx);
        const dudy = (curr[k + nx] - curr[k - nx]) / (2 * this.dy);
        potential += 0.5 * c2 * (dudx * dudx + dudy * dudy);
      }
    }

    return (kinetic + potential) * dA;
  }

  _recordEnergy() {
    this.energyHistory.push({
      time: this.time,
      energy: this.computeEnergy(),
    });
  }

  getEnergyDrift() {
    if (this.energyHistory.length < 2) return 0;
    const e0 = this.energyHistory[0].energy;
    if (e0 === 0) return 0;
    const eNow = this.energyHistory[this.energyHistory.length - 1].energy;
    return Math.abs(eNow - e0) / Math.abs(e0);
  }

  // -- telemetry ------------------------------------------------------------

  maxAbsValue() {
    let m = 0;
    for (let k = 0; k < this.uCurr.data.length; k++) {
      const v = Math.abs(this.uCurr.data[k]);
      if (v > m) m = v;
    }
    return m;
  }

  getStabilityInfo() {
    return {
      cfl: this.cfl,
      stable: this.stable,
      limit: 1.0,
      dx: this.dx,
      dy: this.dy,
      dt: this.dt,
      c: this.c,
      recommendation: this.stable
        ? 'Stable'
        : `Unstable: reduce dt to <= ${(1.0 / this.c / Math.sqrt(1 / (this.dx * this.dx) + 1 / (this.dy * this.dy))).toExponential(3)}`,
    };
  }

  getField() {
    return this.uCurr;
  }
}

// ---------------------------------------------------------------------------
// Utility: recommended dt for wave CFL stability
// ---------------------------------------------------------------------------
export function recommendedWaveDT(c, dx, dy, safetyFactor = 0.8) {
  return (safetyFactor / c) / Math.sqrt(1 / (dx * dx) + 1 / (dy * dy));
}

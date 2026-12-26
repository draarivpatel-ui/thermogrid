/**
 * ThermoGrid - 2D Heat Equation PDE Solver
 *
 * Solves u_t = alpha * (u_xx + u_yy) on an Nx x Ny grid.
 *
 * Methods:
 *   - FTCS explicit (5-point stencil), stability r = alpha*dt*(1/dx^2 + 1/dy^2) <= 0.5
 *   - Gauss-Seidel implicit steady-state solver
 *   - ADI (Alternating Direction Implicit) via tridiagonal solves
 *
 * Boundary conditions: Dirichlet (fixed value) and Neumann (insulated, zero-gradient).
 * Analytical benchmark: Fourier eigenmode
 *   T(x,y,t) = sin(pi*x/Lx)*sin(pi*y/Ly)*exp(-alpha*((pi/Lx)^2 + (pi/Ly)^2)*t)
 *
 * Zero Math.random(). Fully deterministic.
 */

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) for any stochastic needs. Deterministic.
// ---------------------------------------------------------------------------
export function makePRNG(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Grid helpers
// ---------------------------------------------------------------------------

export function createGrid(nx, ny, fill = 0) {
  const data = new Float64Array(nx * ny);
  if (fill !== 0) data.fill(fill);
  return { nx, ny, data };
}

export function cloneGrid(g) {
  return { nx: g.nx, ny: g.ny, data: Float64Array.from(g.data) };
}

export function idx(g, i, j) {
  return j * g.nx + i;
}

export function get(g, i, j) {
  return g.data[j * g.nx + i];
}

export function set(g, i, j, v) {
  g.data[j * g.nx + i] = v;
}

// ---------------------------------------------------------------------------
// Heat2D Solver Class
// ---------------------------------------------------------------------------

export class Heat2D {
  /**
   * @param {object} opts
   *   nx, ny          grid dimensions (interior + boundary)
   *   lx, ly          physical domain sizes
   *   alpha           thermal diffusivity
   *   dt              timestep
   *   boundary        'dirichlet' | 'neumann'
   *   boundaryValue   fixed value for Dirichlet edges (default 0)
   */
  constructor(opts = {}) {
    this.nx = opts.nx ?? 50;
    this.ny = opts.ny ?? 50;
    this.lx = opts.lx ?? 1.0;
    this.ly = opts.ly ?? 1.0;
    this.alpha = opts.alpha ?? 0.1;
    this.dt = opts.dt ?? 0.001;
    this.boundary = opts.boundary ?? 'dirichlet';
    this.boundaryValue = opts.boundaryValue ?? 0.0;

    this.dx = this.lx / (this.nx - 1);
    this.dy = this.ly / (this.ny - 1);

    // Stability number for 2D FTCS: r = alpha*dt*(1/dx^2 + 1/dy^2) <= 0.5
    this.r = this.alpha * this.dt * (1 / (this.dx * this.dx) + 1 / (this.dy * this.dy));
    this.stable = this.r <= 0.5;

    this.grid = createGrid(this.nx, this.ny, this.boundaryValue);
    this.time = 0;
    this.stepCount = 0;

    // Source/sink terms: array of {i, j, value} or a function (i,j) => value
    this.sources = [];

    this._applyBoundary();
  }

  // -- boundary handling ----------------------------------------------------

  _applyBoundary() {
    const { nx, ny, data } = this.grid;
    if (this.boundary === 'dirichlet') {
      for (let i = 0; i < nx; i++) {
        data[i] = this.boundaryValue; // bottom row j=0
        data[(ny - 1) * nx + i] = this.boundaryValue; // top row
      }
      for (let j = 0; j < ny; j++) {
        data[j * nx] = this.boundaryValue; // left col
        data[j * nx + (nx - 1)] = this.boundaryValue; // right col
      }
    } else if (this.boundary === 'neumann') {
      // Zero-gradient: copy adjacent interior value to boundary
      for (let i = 0; i < nx; i++) {
        data[i] = data[nx + i]; // bottom = row 1
        data[(ny - 1) * nx + i] = data[(ny - 2) * nx + i]; // top = row ny-2
      }
      for (let j = 0; j < ny; j++) {
        data[j * nx] = data[j * nx + 1]; // left = col 1
        data[j * nx + (nx - 1)] = data[j * nx + (nx - 2)]; // right = col nx-2
      }
    }
  }

  // -- initial conditions ---------------------------------------------------

  setInitial(fn) {
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = i * this.dx;
        const y = j * this.dy;
        this.grid.data[j * this.nx + i] = fn(x, y, i, j);
      }
    }
    this._applyBoundary();
    this.time = 0;
    this.stepCount = 0;
  }

  setFourierMode(amplitude = 1.0) {
    const kx = Math.PI / this.lx;
    const ky = Math.PI / this.ly;
    this.setInitial((x, y) => amplitude * Math.sin(kx * x) * Math.sin(ky * y));
  }

  setGaussianHotspot(cx, cy, sigma, amplitude) {
    this.setInitial((x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      return amplitude * Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
    });
  }

  // -- source terms ---------------------------------------------------------

  addSource(i, j, value) {
    this.sources.push({ i, j, value });
  }

  clearSources() {
    this.sources = [];
  }

  _sourceAt(i, j) {
    let s = 0;
    for (const src of this.sources) {
      if (src.i === i && src.j === j) s += src.value;
    }
    return s;
  }

  // -- FTCS explicit step ---------------------------------------------------

  /**
   * Advance one explicit FTCS step.
   * u^{n+1} = u^n + r_x*(u_{i+1,j} - 2u_{i,j} + u_{i-1,j})
   *               + r_y*(u_{i,j+1} - 2u_{i,j} + u_{i,j-1}) + dt*S
   * where r_x = alpha*dt/dx^2, r_y = alpha*dt/dy^2
   */
  stepFTCS() {
    if (!this.stable) {
      throw new Error(
        `FTCS unstable: r=${this.r.toFixed(6)} > 0.5. Reduce dt or alpha, or increase dx/dy.`
      );
    }
    const { nx, ny } = this;
    const old = this.grid.data;
    const next = new Float64Array(old.length);
    const rx = this.alpha * this.dt / (this.dx * this.dx);
    const ry = this.alpha * this.dt / (this.dy * this.dy);

    // Copy boundary from old (will re-apply after)
    next.set(old);

    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const c = j * nx + i;
        const lap =
          rx * (old[c + 1] - 2 * old[c] + old[c - 1]) +
          ry * (old[c + nx] - 2 * old[c] + old[c - nx]);
        next[c] = old[c] + lap + this.dt * this._sourceAt(i, j);
      }
    }

    this.grid.data = next;
    this._applyBoundary();
    this.time += this.dt;
    this.stepCount++;
  }

  /**
   * Advance N steps with FTCS.
   */
  runFTCS(steps) {
    for (let s = 0; s < steps; s++) this.stepFTCS();
  }

  // -- Gauss-Seidel steady-state solver ------------------------------------

  /**
   * Solve steady-state Laplacian: alpha*(u_xx + u_yy) + S = 0
   * via Gauss-Seidel iteration: u_{i,j} = (rx*u_{i+1,j} + rx*u_{i-1,j}
   *   + ry*u_{i,j+1} + ry*u_{i,j-1} + S*dx^2*dy^2/(dx^2+dy^2)) / (2*rx + 2*ry)
   * Simplified for uniform weighting.
   *
   * @returns {{iterations: number, residual: number}}
   */
  solveSteadyState(maxIter = 10000, tol = 1e-10) {
    const { nx, ny } = this;
    const data = this.grid.data;
    const dx2 = this.dx * this.dx;
    const dy2 = this.dy * this.dy;
    const denom = 2 * (1 / dx2 + 1 / dy2);

    let iter = 0;
    let residual = Infinity;

    for (iter = 0; iter < maxIter; iter++) {
      residual = 0;
      for (let j = 1; j < ny - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const c = j * nx + i;
          const old = data[c];
          const src = this._sourceAt(i, j);
          const updated =
            ( (data[c + 1] + data[c - 1]) / dx2 +
              (data[c + nx] + data[c - nx]) / dy2 +
              src / this.alpha
            ) / denom;
          data[c] = updated;
          residual = Math.max(residual, Math.abs(updated - old));
        }
      }
      // Only apply boundary for Neumann (zero-gradient needs updating).
      // For Dirichlet, boundary values are fixed by the user and should NOT
      // be overwritten during iteration.
      if (this.boundary === 'neumann') {
        this._applyBoundary();
      }
      if (residual < tol) {
        iter++;
        break;
      }
    }

    return { iterations: iter, residual };
  }

  // -- ADI (Alternating Direction Implicit) ---------------------------------

  /**
   * One ADI step (Peaceman-Rachford). Each half-step is tridiagonal.
   * Unconditionally stable for linear heat equation.
   *
   * Boundary conditions are incorporated directly into the tridiagonal
   * systems so that Neumann (insulated) walls conserve heat exactly:
   *   - Dirichlet: known boundary value moved to the RHS
   *       d[0] += r * boundaryValue,  d[n-1] += r * boundaryValue
   *   - Neumann (zero-gradient): boundary cell equals adjacent interior
   *     cell (u_0 = u_1), which folds the -r*u_0 term into the diagonal:
   *       b[0] = 1 + r  (instead of 1 + 2r)
   *       b[n-1] = 1 + r
   *
   * After each sweep the Neumann-consistent boundary values are written
   * back into the working array (u[0] = u[1], u[n-1] = u[n-2]) so the next
   * half-step's explicit operator reads current-time mirror boundaries
   * instead of stale old-time values. With this, each half-step's
   * tridiagonal solve telescopes to zero net flux across the interior and
   * the interior heat integral is conserved to machine precision.
   */
  stepADI() {
    const { nx, ny } = this;
    const old = this.grid.data;
    const rx = this.alpha * this.dt / (2 * this.dx * this.dx);
    const ry = this.alpha * this.dt / (2 * this.dy * this.dy);
    const isNeumann = this.boundary === 'neumann';
    const bv = this.boundaryValue;

    // Half-step 1: implicit in x, explicit in y
    const intermediate = new Float64Array(old.length);
    intermediate.set(old);

    for (let j = 1; j < ny - 1; j++) {
      // Build tridiagonal system for row j
      const n = nx - 2; // interior points
      const a = new Float64Array(n).fill(-rx);
      const b = new Float64Array(n).fill(1 + 2 * rx);
      const c = new Float64Array(n).fill(-rx);
      const d = new Float64Array(n);

      for (let k = 0; k < n; k++) {
        const i = k + 1;
        const ci = j * nx + i;
        d[k] =
          old[ci] +
          ry * (old[ci + nx] - 2 * old[ci] + old[ci - nx]) +
          this.dt * 0.5 * this._sourceAt(i, j);
      }

      // Incorporate boundary conditions into the tridiagonal system
      if (isNeumann) {
        // Zero-gradient: u_0 = u_1 and u_{nx-1} = u_{nx-2}.
        // The -rx*u_0 term merges into the diagonal of the first row.
        b[0] = 1 + rx;
        b[n - 1] = 1 + rx;
      } else {
        // Dirichlet: known boundary values move to the RHS
        d[0] += rx * bv;
        d[n - 1] += rx * bv;
      }

      // Thomas algorithm
      const cp = new Float64Array(n);
      const dp = new Float64Array(n);
      cp[0] = c[0] / b[0];
      dp[0] = d[0] / b[0];
      for (let k = 1; k < n; k++) {
        const m = b[k] - a[k] * cp[k - 1];
        cp[k] = c[k] / m;
        dp[k] = (d[k] - a[k] * dp[k - 1]) / m;
      }
      const x = new Float64Array(n);
      x[n - 1] = dp[n - 1];
      for (let k = n - 2; k >= 0; k--) {
        x[k] = dp[k] - cp[k] * x[k + 1];
      }
      for (let k = 0; k < n; k++) {
        intermediate[j * nx + (k + 1)] = x[k];
      }
    }

    // Neumann write-back after the x-sweep: mirror the solved interior
    // values into the boundary columns of `intermediate` (u[0] = u[1],
    // u[n-1] = u[n-2]) so half-step 2's explicit x-operator reads
    // current-time Neumann boundaries instead of stale old-time values.
    if (isNeumann) {
      for (let j = 1; j < ny - 1; j++) {
        intermediate[j * nx] = intermediate[j * nx + 1];
        intermediate[j * nx + (nx - 1)] = intermediate[j * nx + (nx - 2)];
      }
    }

    // Half-step 2: implicit in y, explicit in x
    const next = new Float64Array(old.length);
    next.set(intermediate);

    for (let i = 1; i < nx - 1; i++) {
      const n = ny - 2;
      const a = new Float64Array(n).fill(-ry);
      const b = new Float64Array(n).fill(1 + 2 * ry);
      const c = new Float64Array(n).fill(-ry);
      const d = new Float64Array(n);

      for (let k = 0; k < n; k++) {
        const j = k + 1;
        const ci = j * nx + i;
        d[k] =
          intermediate[ci] +
          rx * (intermediate[ci + 1] - 2 * intermediate[ci] + intermediate[ci - 1]) +
          this.dt * 0.5 * this._sourceAt(i, j);
      }

      // Incorporate boundary conditions into the tridiagonal system
      if (isNeumann) {
        b[0] = 1 + ry;
        b[n - 1] = 1 + ry;
      } else {
        d[0] += ry * bv;
        d[n - 1] += ry * bv;
      }

      const cp = new Float64Array(n);
      const dp = new Float64Array(n);
      cp[0] = c[0] / b[0];
      dp[0] = d[0] / b[0];
      for (let k = 1; k < n; k++) {
        const m = b[k] - a[k] * cp[k - 1];
        cp[k] = c[k] / m;
        dp[k] = (d[k] - a[k] * dp[k - 1]) / m;
      }
      const y = new Float64Array(n);
      y[n - 1] = dp[n - 1];
      for (let k = n - 2; k >= 0; k--) {
        y[k] = dp[k] - cp[k] * y[k + 1];
      }
      for (let k = 0; k < n; k++) {
        next[(k + 1) * nx + i] = y[k];
      }
    }

    // Neumann write-back after the y-sweep: mirror the solved interior
    // values into the boundary rows of `next` (u[0] = u[1], u[n-1] = u[n-2]).
    if (isNeumann) {
      for (let i = 1; i < nx - 1; i++) {
        next[i] = next[nx + i];
        next[(ny - 1) * nx + i] = next[(ny - 2) * nx + i];
      }
    }

    this.grid.data = next;
    this._applyBoundary();
    this.time += this.dt;
    this.stepCount++;
  }

  // -- analytical benchmark -------------------------------------------------

  /**
   * Analytical Fourier eigenmode solution:
   * T(x,y,t) = A * sin(pi*x/Lx) * sin(pi*y/Ly) * exp(-alpha*((pi/Lx)^2 + (pi/Ly)^2)*t)
   */
  analyticalFourier(t, amplitude = 1.0) {
    const kx = Math.PI / this.lx;
    const ky = Math.PI / this.ly;
    const lambda = this.alpha * (kx * kx + ky * ky);
    const result = createGrid(this.nx, this.ny);
    for (let j = 0; j < this.ny; j++) {
      for (let i = 0; i < this.nx; i++) {
        const x = i * this.dx;
        const y = j * this.dy;
        result.data[j * this.nx + i] =
          amplitude * Math.sin(kx * x) * Math.sin(ky * y) * Math.exp(-lambda * t);
      }
    }
    return result;
  }

  /**
   * Compute L2 and L-inf errors against analytical Fourier solution.
   */
  fourierError(amplitude = 1.0) {
    const exact = this.analyticalFourier(this.time, amplitude);
    let l2 = 0;
    let linf = 0;
    const n = this.nx * this.ny;
    for (let k = 0; k < n; k++) {
      const diff = this.grid.data[k] - exact.data[k];
      l2 += diff * diff;
      linf = Math.max(linf, Math.abs(diff));
    }
    l2 = Math.sqrt(l2 / n);
    return { l2, linf, time: this.time };
  }

  // -- telemetry ------------------------------------------------------------

  /**
   * Total heat: interior cell sum * cell area.
   *
   * Boundary cells are excluded. Under Neumann (insulated) BCs they are
   * mirror ghost cells (u_0 = u_1), not physical volume; under Dirichlet
   * they are fixed-value edges. The interior sum is the exact conserved
   * quantity on an insulated plate: the discrete Laplacian telescopes to
   * zero net flux across the interior for both FTCS and ADI, so this
   * metric drifts by less than 1e-10 relative over long runs.
   */
  totalHeat() {
    const { nx, ny, data } = this.grid;
    let sum = 0;
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        sum += data[j * nx + i];
      }
    }
    return sum * this.dx * this.dy;
  }

  /**
   * Discrete L2 norm of the field.
   */
  l2Norm() {
    let sum = 0;
    for (let k = 0; k < this.grid.data.length; k++) {
      sum += this.grid.data[k] * this.grid.data[k];
    }
    return Math.sqrt(sum * this.dx * this.dy);
  }

  maxValue() {
    let m = -Infinity;
    for (let k = 0; k < this.grid.data.length; k++) {
      if (this.grid.data[k] > m) m = this.grid.data[k];
    }
    return m;
  }

  minValue() {
    let m = Infinity;
    for (let k = 0; k < this.grid.data.length; k++) {
      if (this.grid.data[k] < m) m = this.grid.data[k];
    }
    return m;
  }

  getStabilityInfo() {
    return {
      r: this.r,
      stable: this.stable,
      limit: 0.5,
      dx: this.dx,
      dy: this.dy,
      dt: this.dt,
      alpha: this.alpha,
      recommendation: this.stable
        ? 'Stable'
        : `Unstable: reduce dt to <= ${((0.5 / this.alpha) / (1 / (this.dx * this.dx) + 1 / (this.dy * this.dy))).toExponential(3)}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Utility: recommended dt for FTCS stability
// ---------------------------------------------------------------------------
export function recommendedDT(alpha, dx, dy, safetyFactor = 0.4) {
  return (safetyFactor / alpha) / (1 / (dx * dx) + 1 / (dy * dy));
}

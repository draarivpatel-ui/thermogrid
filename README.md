# ThermoGrid

Offline-first 2D Heat/Diffusion PDE & Symplectic N-Body Physics Workbench.

Live at: https://aariv.xyz/thermogrid/

Repo: https://github.com/draarivpatel-ui/thermogrid

Built for the Computational Science Challenge hackathon (https://computational-science.devpost.com/).

## What It Is

ThermoGrid is a zero-dependency computational physics workbench that runs entirely in the browser. No CDNs, no external fonts, no network requests. Pure HTML/CSS/ES modules with SVG and Canvas rendering. Serve the folder over any static HTTP server (ES modules require an HTTP origin).

Four coupled simulation engines:

| Engine | PDE / System | Methods |
|--------|-------------|---------|
| `heat2d.js` | `u_t = alpha*(u_xx + u_yy)` | FTCS explicit, ADI implicit, Gauss-Seidel steady-state |
| `wave2d.js` | `u_tt = c^2*(u_xx + u_yy)` | Leapfrog (2nd-order central difference) |
| `nbody.js` | Gravitational N-body | Forward Euler, Classic RK4, Velocity Verlet (symplectic) |
| `convergence.js` | Empirical order of accuracy | `p = log(e_h / e_{h/2}) / log(2)` |

## Quick Start

```bash
# Run the deterministic test suite
npm test

# Run pre-commit verification checks
npm run check

# Serve the workbench locally (ES modules require http://)
python3 -m http.server 8000
# Then visit http://localhost:8000
```

No `npm install` needed. Zero dependencies. Live version: https://aariv.xyz/thermogrid/

## Scientific Core

### 1. 2D Heat Equation (`src/engine/heat2d.js`)

Solves `u_t = alpha * (u_xx + u_yy)` on an `Nx x Ny` grid.

**FTCS Explicit (5-point stencil):**
```
u^{n+1}_{i,j} = u^n_{i,j} + r_x*(u_{i+1,j} - 2u_{i,j} + u_{i-1,j})
                           + r_y*(u_{i,j+1} - 2u_{i,j} + u_{i,j-1})
```
where `r_x = alpha*dt/dx^2`, `r_y = alpha*dt/dy^2`.

**Stability (von Neumann):** `r = alpha*dt*(1/dx^2 + 1/dy^2) <= 0.5` for 2D FTCS. Automatic guard raises an error if violated.

**ADI Implicit (Peaceman-Rachford):** Unconditionally stable. Each half-step solves a tridiagonal system via the Thomas algorithm.

**Gauss-Seidel Steady-State:** Iterative solver for `Laplacian(u) + S/alpha = 0`.

**Boundary Conditions:** Dirichlet (fixed value) and Neumann (insulated, zero-gradient).

**Analytical Benchmark:** Fourier eigenmode `T(x,y,t) = sin(pi*x/Lx)*sin(pi*y/Ly)*exp(-alpha*((pi/Lx)^2 + (pi/Ly)^2)*t)` with L2 and L-inf error telemetry.

### 2. 2D Wave Equation (`src/engine/wave2d.js`)

Solves `u_tt = c^2 * (u_xx + u_yy)` using second-order leapfrog:
```
u^{n+1} = 2*u^n - u^{n-1} + c^2*dt^2 * Laplacian(u^n)
```

**CFL Condition:** `C = c*dt*sqrt(1/dx^2 + 1/dy^2) <= 1`.

**Boundary Conditions:** Reflective (Dirichlet `u=0`) and Absorbing (Mur first-order).

**Energy Tracking:** Discrete wave energy `E = sum(0.5*(du/dt)^2 + 0.5*c^2*|grad u|^2) * dA` with drift telemetry.

**Presets:** Gaussian pulse, double-slit diffraction.

### 3. Symplectic N-Body (`src/engine/nbody.js`)

Side-by-side comparison of three integrators:

| Method | Order | Symplectic | Energy Behavior |
|--------|-------|-----------|-----------------|
| Forward Euler | O(dt) | No | Systematic drift |
| Classic RK4 | O(dt^4) | No | Slow accumulation |
| Velocity Verlet | O(dt^2) | Yes | Bounded oscillation |

**Velocity Verlet:**
```
x^{n+1} = x^n + v^n*dt + 0.5*a^n*dt^2
a^{n+1} = F(x^{n+1})/m
v^{n+1} = v^n + 0.5*(a^n + a^{n+1})*dt
```

**Tracked Quantities:**
- Total mechanical energy `E(t) = K + U`
- Relative energy drift `|E(t) - E(0)| / |E(0)|`
- Angular momentum `L_z(t)` conservation

**Test Systems:** Kepler circular, Kepler eccentric (e=0.6), Figure-8 three-body choreography, Sun-Earth-Jupiter.

### 4. Convergence Analyzer (`src/engine/convergence.js`)

Empirical order-of-accuracy estimator:
```
p = log(e_h / e_{h/2}) / log(2)
```

Runs solvers at successively refined mesh/timestep levels and estimates observed order. Includes Richardson extrapolation.

## Presets

Four realistic scientific presets (`src/engine/presets.js`):

1. **CPU Die Thermal Hotspot** : Gaussian heat source on a CPU die with Dirichlet cooling edges
2. **2D Fourier Eigenmode Benchmark** : Validates solver against analytical decay solution
3. **Double-Slit Wave Interference** : Huygens-Fresnel diffraction with absorbing boundaries
4. **Kepler Eccentric e=0.6 Symplectic Audit** : Long-horizon energy drift comparison over 4.83 orbits (e=0.6, rPeri=1, a=2.5, T=24.84, t=120)

## UI Features

- Light + Dark theme toggle (persisted to localStorage)
- Four interactive tabs: Heat PDE, Wave PDE, N-Body, Convergence Lab
- Live Canvas colormaps: Viridis, Inferno, Cool-Warm, Grayscale (procedural LUTs)
- SVG energy/error plots with log-scale support
- CFL stability badge with real-time updates
- 1-click Guided Demo
- CSV/JSON export and printable verification reports

## Testing

**Deterministic unit tests** via `node --test` (Node built-in test runner). Verified result: **249 tests, 249 passed, 0 failed** (100% pass rate) from `npm test`.

```bash
npm test
```

Test coverage:
- Heat Fourier eigenmode decay accuracy vs analytical solution
- Neumann boundary heat conservation (FTCS and ADI)
- ADI tridiagonal solves with Dirichlet and Neumann boundary conditions
- CFL/stability enforcement (FTCS `r <= 0.5`, wave `C <= 1`)
- Wave leapfrog time-reversal symmetry and energy boundedness
- Double-slit wall mask integrity (barrier cells stay zero, diffraction occurs)
- Velocity Verlet vs Euler vs RK4 energy conservation on Kepler orbits
- Angular momentum conservation across integrators
- Empirical convergence order `p` estimation
- N-body position L2 error convergence vs exact circular orbit
- Figure-8 three-body boundedness
- CSV/JSON export format validation
- Zero `Math.random()` verification across all engine files
- Simulation determinism (same inputs produce identical outputs)

## Verification Script

```bash
npm run check
```

Verified result: **7 checks passed, 0 failed** from `npm run check`.

`scripts/check.js` verifies:
1. `node --check` passes on all JS files
2. Zero external runtime URLs in source files
3. `.nojekyll` exists and is 0 bytes
4. Zero absolute user home directory paths in tracked files
5. Zero em dashes or en dashes in `README.md` and `DEVPOST_SUBMISSION_PACK.md`
6. Zero `Math.random()` calls in engine and app code
7. Git commit message has no AI trailers

## Project Structure

```
thermogrid-compsci/
  index.html              Main UI
  styles.css              Light/dark theme styling
  js/
    app.js                UI controller and rendering
  src/
    engine/
      heat2d.js           2D Heat Equation solver
      wave2d.js           2D Wave Equation solver
      nbody.js            Symplectic N-Body integrators
      convergence.js      Order-of-accuracy analyzer
      presets.js          Scientific presets
      export.js           CSV/JSON export and reports
  tests/
    heat2d.test.js        Heat solver tests
    wave2d.test.js        Wave solver tests
    nbody.test.js         N-Body integrator tests
    convergence-presets-export.test.js  Convergence, presets, export tests
  scripts/
    check.js              Pre-commit verification
  package.json
  .nojekyll               (0 bytes, for GitHub Pages)
  README.md
  DEVPOST_SUBMISSION_PACK.md
```

## Design Principles

1. **Zero external runtime URLs** : No CDNs, no Google Fonts, no external fetch. Everything is local.
2. **Offline-first and deterministic** : Zero `Math.random()` anywhere. Seeded PRNG (mulberry32) available if needed.
3. **CPU-light** : No Chrome/Playwright/Puppeteer. Tests run on Node built-in `node --test`.
4. **Educational** : Every algorithm includes equation references and stability analysis.

## References

1. Peaceman, D. W. and Rachford, H. H. (1955). "The numerical solution of parabolic and elliptic differential equations." *Journal of the Society for Industrial and Applied Mathematics*, 3(1), 28-41. (ADI method)
2. Verlet, L. (1967). "Computer 'Experiments' on Classical Fluids. I. Thermodynamical Properties of Lennard-Jones Molecules." *Physical Review*, 159(1), 98-103. (Velocity Verlet integrator)
3. Hairer, E., Lubich, C., and Wanner, G. (2006). *Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations*. Springer. (Symplectic integrators)
4. Mur, G. (1981). "Absorbing boundary conditions for the finite-difference approximation of the time-domain electromagnetic-field equations." *IEEE Transactions on Electromagnetic Compatibility*, EMC-23(4), 377-382. (Mur absorbing boundary conditions)
5. Chenciner, A. and Montgomery, R. (2000). "A remarkable periodic solution of the three-body problem in the case of equal masses." *Annals of Mathematics*, 152(3), 881-901. (Figure-8 choreography)

## AI-Assisted Development Disclosure

This project was developed by a solo developer with AI assistance. The AI was used for implementing numerical solvers, writing tests, building the UI, and drafting documentation. All code was reviewed by the developer and verified by the automated test suite (`npm test`) and pre-commit checks (`npm run check`), which must pass before any commit is made. Test counts and verification results in this document are from actual execution in the development environment.

## License

MIT. See the `LICENSE` file for the full text.

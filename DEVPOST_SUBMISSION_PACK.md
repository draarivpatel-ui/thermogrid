# ThermoGrid: Devpost Submission Pack

**Hackathon:** Computational Science Challenge
**Link:** https://computational-science.devpost.com/
**Deadline:** December 26, 2026
**Project:** ThermoGrid : Offline-First 2D Heat/Diffusion PDE & Symplectic N-Body Physics Workbench
**Live Demo:** https://aariv.xyz/thermogrid/
**Repo:** https://github.com/draarivpatel-ui/thermogrid

---

## Elevator Pitch

ThermoGrid is a zero-dependency, offline-first computational physics workbench that runs entirely in the browser. It solves the 2D heat equation, 2D wave equation, and gravitational N-body problem using industry-standard numerical methods (FTCS, ADI, leapfrog, Velocity Verlet, RK4), with real-time stability analysis, energy conservation tracking, and empirical convergence order estimation. No CDNs. No external APIs. No install step. Just open and learn.

---

## The Problem

Computational physics education suffers from three gaps:

1. **Tooling gap:** Professional PDE/N-body solvers (MATLAB, COMSOL, LAMMPS) have steep learning curves. Browser-based tools often rely on CDNs and external services, breaking offline access.
2. **Verification gap:** Students run simulations without understanding stability criteria (CFL condition, von Neumann analysis) or how to verify correctness against analytical solutions.
3. **Intuition gap:** The difference between symplectic and non-symplectic integrators is taught as abstract math, not experienced as visible energy drift over simulation time.

---

## Our Solution

ThermoGrid addresses all three gaps in a single offline-first web application:

### Four Coupled Simulation Engines

| Engine | Equation | Methods | Key Feature |
|--------|---------|---------|-------------|
| Heat PDE | `u_t = alpha*(u_xx + u_yy)` | FTCS, ADI, Gauss-Seidel | Fourier eigenmode benchmark with L2/L-inf error |
| Wave PDE | `u_tt = c^2*(u_xx + u_yy)` | Leapfrog | Mur absorbing boundaries, energy conservation |
| N-Body | `F = G*m1*m2/r^2` | Euler, RK4, Velocity Verlet | Symplectic vs non-symplectic energy drift |
| Convergence | `p = log(e_h/e_{h/2})/log(2)` | Mesh refinement | Empirical order-of-accuracy estimation |

### Stability First

Every solver displays its stability criterion in real time:

- **Heat FTCS:** `r = alpha*dt*(1/dx^2 + 1/dy^2) <= 0.5` (von Neumann)
- **Wave leapfrog:** `C = c*dt*sqrt(1/dx^2 + 1/dy^2) <= 1` (CFL)

Violations trigger immediate visual badges and prevent execution, teaching students why stability constraints exist.

### Verification Against Analytical Solutions

The heat solver includes a built-in Fourier eigenmode benchmark:
```
T(x,y,t) = sin(pi*x/Lx) * sin(pi*y/Ly) * exp(-alpha*((pi/Lx)^2 + (pi/Ly)^2)*t)
```
Real-time L2 and L-inf error telemetry shows numerical convergence to the exact solution.

### Symplectic Integrator Demonstration

The N-body tab runs Forward Euler, Classic RK4, and Velocity Verlet side-by-side on the same initial conditions (default: eccentric Kepler orbit, e=0.6). Over long time horizons:

- **Euler** (first-order, non-symplectic): energy drifts systematically and grows without bound; angular momentum also drifts on eccentric orbits
- **RK4** (fourth-order, non-symplectic): energy error accumulates slowly (secular drift)
- **Verlet** (second-order, symplectic): energy error remains bounded forever; angular momentum conserved to machine precision

This is the defining property of symplectic integrators, made visible.

---

## Technical Highlights

### Zero Dependency, Zero CDN

- No React, no Vue, no jQuery
- No Chart.js, no D3, no Tailwind CDN
- No Google Fonts
- Pure HTML/CSS/ES modules with Canvas and SVG
- Zero external runtime requests: serve the folder from any static HTTP server and it runs entirely locally

### Deterministic Simulation

- Zero `Math.random()` in any engine or test file
- Seeded PRNG (mulberry32) available for stochastic needs
- Same inputs always produce identical outputs
- Critical for reproducible scientific computing

### Numerical Methods Implemented

**Heat Equation:**
- FTCS explicit (5-point stencil, O(dt) + O(dx^2))
- ADI implicit / Peaceman-Rachford (unconditionally stable, tridiagonal solves)
- Gauss-Seidel steady-state iteration
- Dirichlet and Neumann boundary conditions
- Configurable heat sources/sinks

**Wave Equation:**
- Second-order central-difference leapfrog
- Mur first-order absorbing boundary conditions
- Reflective (Dirichlet) boundaries
- Discrete energy conservation tracking
- Gaussian pulse and double-slit diffraction presets

**N-Body:**
- Forward Euler (first-order)
- Classic RK4 (fourth-order)
- Velocity Verlet (second-order, symplectic)
- Kepler circular and eccentric orbits
- Figure-8 three-body choreography (Chenciner-Montgomery)
- Sun-Earth-Jupiter restricted three-body
- Softening parameter for singularity avoidance

**Convergence Analysis:**
- Empirical order estimator: `p = log(e_h / e_{h/2}) / log(2)`
- Richardson extrapolation
- Multi-level mesh refinement studies

### Testing and Verification

- **Deterministic unit tests** via Node built-in `node --test`: 249 tests, 249 passed, 0 failed (verified with `npm test`)
- **Zero external test dependencies**
- Tests cover: Fourier decay accuracy, Neumann conservation (FTCS and ADI), CFL enforcement, leapfrog symmetry, double-slit wall mask integrity, energy boundedness, angular momentum conservation, convergence order estimation, position L2 error vs exact orbit, export format validation
- `scripts/check.js` verifies: syntax, zero external URLs, zero absolute user home paths, zero em/en dashes in docs, zero `Math.random()` calls, `.nojekyll` compliance, clean git commit messages

---

## Verified Test Results

Run on Node.js (built-in test runner, zero dependencies). Execute `npm test` to reproduce; the suite must pass 100% before any commit.

- `npm test`: **249 tests, 249 passed, 0 failed** (100% pass rate)
- `npm run check`: **7 checks passed, 0 failed** (syntax, zero external URLs, .nojekyll, zero home paths, zero em/en dashes, zero Math.random(), clean commit message)
- Neumann (insulated) heat conservation verified to < 1e-10 relative drift for both FTCS and ADI, including near-wall hotspots (measured drift at machine precision, ~1e-14 or better)

---

## How to Run

```bash
# Clone the repository and navigate to the project directory

# Run tests (no install needed)
npm test

# Run verification checks
npm run check

# Launch the workbench locally
python3 -m http.server 8000
# Open http://localhost:8000 in any modern browser
```

No `npm install` required. Zero dependencies. Or visit the live demo: https://aariv.xyz/thermogrid/

---

## What Makes This Hackathon-Ready

1. **Educational impact:** Makes abstract numerical analysis concepts (stability, convergence, symplecticity) visually intuitive
2. **Technical rigor:** Automated test suite with 100% pass rate, analytical benchmarks, stability guards
3. **Zero external dependencies:** No CDNs, no external fonts, no network requests at runtime
4. **Open science:** Every equation documented, every algorithm cited
5. **Extensible:** Clean ES module architecture, easy to add new solvers or presets

---

## Future Work

- 3D heat/wave solvers
- Additional boundary conditions (Robin, periodic)
- More N-body presets (Lagrange points, ring systems)
- GPU acceleration via WebGPU compute shaders
- Automated convergence study scheduling
- Export to ParaView/VTK formats

---

## AI-Assisted Development Disclosure

This project was developed by a solo developer with AI assistance. The AI was used for:

- Implementing the numerical PDE solvers (FTCS, ADI, Gauss-Seidel, leapfrog, Mur boundaries)
- Implementing the N-body integrators (Euler, RK4, Velocity Verlet)
- Writing the automated test suite
- Building the browser UI (HTML/CSS/vanilla JS)
- Writing technical documentation

All code was reviewed by the developer and verified by the automated test suite and pre-commit checks, which must pass before any commit. Test counts and verification results in this document are from actual execution in the development environment, not estimates.

The numerical methods implemented are standard, well-documented algorithms from the computational physics literature (see the References section in README.md). The AI assistance was in code implementation and documentation, not in the underlying mathematics or physics.

---

## Team

Built by draarivpatel-ui for the Computational Science Challenge 2026.

---

## Links

- **Live Demo:** https://aariv.xyz/thermogrid/
- **Repo:** https://github.com/draarivpatel-ui/thermogrid
- **Devpost:** https://computational-science.devpost.com/
- **Run locally:** `python3 -m http.server 8000` then open http://localhost:8000

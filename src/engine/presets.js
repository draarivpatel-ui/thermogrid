/**
 * ThermoGrid - Scientific Presets
 *
 * Four realistic scientific presets for the workbench:
 *   1. CPU Die Thermal Hotspot (heat2d)
 *   2. 2D Fourier Eigenmode Benchmark (heat2d)
 *   3. Double-Slit Wave Interference (wave2d)
 *   4. Kepler Eccentric e=0.6 Symplectic Audit (nbody)
 *
 * Zero Math.random(). Fully deterministic.
 */

// ---------------------------------------------------------------------------
// Preset 1: CPU Die Thermal Hotspot
// ---------------------------------------------------------------------------

export const CPU_DIE_HOTSPOT = {
  id: 'cpu-die-hotspot',
  name: 'CPU Die Thermal Hotspot',
  description:
    'Simulates heat diffusion across a CPU die with a concentrated hotspot ' +
    'under the core and cooling at the edges. Demonstrates Dirichlet boundaries ' +
    '(heat sink at fixed temperature) and a Gaussian heat source.',
  engine: 'heat2d',
  config: {
    nx: 80,
    ny: 80,
    lx: 2.0,
    ly: 2.0,
    alpha: 0.05,
    dt: 0.002,
    boundary: 'dirichlet',
    boundaryValue: 0.0,
  },
  setup(solver) {
    // Ambient temperature 0 (normalized), hotspot at center
    solver.setGaussianHotspot(1.0, 1.0, 0.15, 100.0);
    // Add a secondary hotspot (cache region)
    solver.addSource(60, 60, 50.0);
    solver.addSource(20, 20, 30.0);
  },
  suggestedSteps: 500,
  notes:
    'FTCS explicit with r <= 0.5. Watch the hotspot diffuse outward while ' +
    'the Dirichlet boundaries hold the edges at zero (heat sink).',
};

// ---------------------------------------------------------------------------
// Preset 2: 2D Fourier Eigenmode Benchmark
// ---------------------------------------------------------------------------

export const FOURIER_EIGENMODE = {
  id: 'fourier-eigenmode',
  name: '2D Fourier Eigenmode Benchmark',
  description:
    'Validates the heat solver against the analytical Fourier eigenmode solution ' +
    'T(x,y,t) = sin(pi*x/L)*sin(pi*y/L)*exp(-2*alpha*(pi/L)^2*t). ' +
    'Reports L2 and L-inf error telemetry.',
  engine: 'heat2d',
  config: {
    nx: 60,
    ny: 60,
    lx: 1.0,
    ly: 1.0,
    alpha: 0.1,
    dt: 0.0005,
    boundary: 'dirichlet',
    boundaryValue: 0.0,
  },
  setup(solver) {
    solver.setFourierMode(1.0);
  },
  suggestedSteps: 200,
  notes:
    'The (1,1) Fourier mode is an eigenfunction of the Laplacian with eigenvalue ' +
    '-2*(pi/L)^2. The numerical solution should match the analytical decay ' +
    'exp(-2*alpha*(pi/L)^2*t) to within discretization error.',
};

// ---------------------------------------------------------------------------
// Preset 3: Double-Slit Wave Interference
// ---------------------------------------------------------------------------

export const DOUBLE_SLIT = {
  id: 'double-slit',
  name: 'Double-Slit Wave Interference',
  description:
    '2D acoustic wave propagating through a double-slit barrier. ' +
    'Demonstrates Huygens-Fresnel interference, diffraction, and ' +
    'leapfrog energy conservation with absorbing boundaries.',
  engine: 'wave2d',
  config: {
    nx: 120,
    ny: 120,
    lx: 2.0,
    ly: 2.0,
    c: 1.0,
    dt: 0.005,
    boundary: 'absorbing',
  },
  setup(solver) {
    solver.setDoubleSlit(0.4, 0.1, 1.0, 0.8);
  },
  suggestedSteps: 300,
  notes:
    'A plane wave hits a wall with two slits. Circular wavefronts emerge ' +
    'from each slit and interfere, creating the characteristic diffraction ' +
    'pattern. Absorbing (Mur) boundaries prevent spurious reflections.',
};

// ---------------------------------------------------------------------------
// Preset 4: Kepler Eccentric e=0.6 Symplectic Audit
// ---------------------------------------------------------------------------

export const SYMPLECTIC_DRIFT_AUDIT = {
  id: 'symplectic-drift-audit',
  name: 'Kepler Eccentric e=0.6 Symplectic Audit',
  description:
    'Side-by-side comparison of Forward Euler, RK4, and Velocity Verlet ' +
    'on an eccentric Kepler orbit (e=0.6, rPeri=1, so a=2.5 and period ' +
    'T=24.84). Tracks relative energy drift over 4.83 orbits (t=120 at ' +
    'dt=0.01, 12000 steps) to demonstrate why symplectic integrators ' +
    'excel: Verlet bounds energy error while Euler grows without bound ' +
    'and RK4 slowly dissipates.',
  engine: 'nbody',
  config: {
    dt: 0.01,
    steps: 12000,
    systems: ['kepler-eccentric'],
    methods: ['euler', 'rk4', 'verlet'],
  },
  notes:
    'Velocity Verlet (symplectic) bounds energy error over exponentially long ' +
    'timescales, while Forward Euler drifts systematically and RK4, despite ' +
    'higher order, slowly dissipates energy. For central forces, angular ' +
    'momentum L_z is best conserved by Verlet and RK4; Euler accumulates ' +
    'noticeable L_z drift on eccentric orbits.',
};

// ---------------------------------------------------------------------------
// Preset registry
// ---------------------------------------------------------------------------

export const PRESETS = {
  [CPU_DIE_HOTSPOT.id]: CPU_DIE_HOTSPOT,
  [FOURIER_EIGENMODE.id]: FOURIER_EIGENMODE,
  [DOUBLE_SLIT.id]: DOUBLE_SLIT,
  [SYMPLECTIC_DRIFT_AUDIT.id]: SYMPLECTIC_DRIFT_AUDIT,
};

export function getPreset(id) {
  return PRESETS[id] ?? null;
}

export function listPresets() {
  return Object.values(PRESETS);
}

export function getPresetsByEngine(engine) {
  return Object.values(PRESETS).filter((p) => p.engine === engine);
}

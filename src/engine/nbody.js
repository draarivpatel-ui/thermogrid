/**
 * ThermoGrid - Symplectic N-Body Integrator Comparison
 *
 * Compares three integrators side-by-side:
 *   - Forward Euler (first-order, non-symplectic)
 *   - Classic RK4 (fourth-order, non-symplectic)
 *   - Velocity Verlet (second-order, symplectic)
 *
 * Test systems:
 *   - Kepler two-body (circular & eccentric orbits)
 *   - Figure-8 three-body choreography (Chenciner-Montgomery)
 *
 * Tracks:
 *   - Total mechanical energy E(t) = K + U
 *   - Relative energy drift |E(t) - E(0)| / |E(0)|
 *   - Angular momentum L_z(t) conservation
 *
 * Zero Math.random(). Fully deterministic.
 */

// ---------------------------------------------------------------------------
// Vector helpers (2D)
// ---------------------------------------------------------------------------

function vAdd(a, b) {
  return { x: a.x + b.x, y: a.y + b.y };
}

function vSub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y };
}

function vScale(a, s) {
  return { x: a.x * s, y: a.y * s };
}

function vNorm(a) {
  return Math.sqrt(a.x * a.x + a.y * a.y);
}

// ---------------------------------------------------------------------------
// Body and System
// ---------------------------------------------------------------------------

export class Body {
  constructor(mass, x, y, vx, vy, name = '') {
    this.mass = mass;
    this.pos = { x, y };
    this.vel = { x: vx, y: vy };
    this.force = { x: 0, y: 0 };
    this.name = name;
  }

  clone() {
    const b = new Body(this.mass, this.pos.x, this.pos.y, this.vel.x, this.vel.y, this.name);
    b.force = { x: this.force.x, y: this.force.y };
    return b;
  }
}

export class NBodySystem {
  constructor(bodies, G = 1.0, softening = 0.0) {
    this.bodies = bodies;
    this.G = G;
    this.softening = softening;
    this.time = 0;
  }

  clone() {
    const s = new NBodySystem(this.bodies.map((b) => b.clone()), this.G, this.softening);
    s.time = this.time;
    return s;
  }

  /**
   * Compute gravitational forces on all bodies.
   * F_i = sum_{j!=i} G * m_i * m_j * (r_j - r_i) / (|r_j - r_i|^2 + eps^2)^(3/2)
   */
  computeForces() {
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      this.bodies[i].force.x = 0;
      this.bodies[i].force.y = 0;
    }

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const bi = this.bodies[i];
        const bj = this.bodies[j];
        const dx = bj.pos.x - bi.pos.x;
        const dy = bj.pos.y - bi.pos.y;
        const distSq = dx * dx + dy * dy + this.softening * this.softening;
        const dist = Math.sqrt(distSq);
        const f = (this.G * bi.mass * bj.mass) / (distSq * dist);
        const fx = f * dx;
        const fy = f * dy;
        bi.force.x += fx;
        bi.force.y += fy;
        bj.force.x -= fx;
        bj.force.y -= fy;
      }
    }
  }

  /**
   * Accelerations a_i = F_i / m_i
   */
  computeAccelerations() {
    this.computeForces();
    return this.bodies.map((b) => ({
      x: b.force.x / b.mass,
      y: b.force.y / b.mass,
    }));
  }

  // -- conserved quantities -------------------------------------------------

  kineticEnergy() {
    let k = 0;
    for (const b of this.bodies) {
      k += 0.5 * b.mass * (b.vel.x * b.vel.x + b.vel.y * b.vel.y);
    }
    return k;
  }

  potentialEnergy() {
    let u = 0;
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const bi = this.bodies[i];
        const bj = this.bodies[j];
        const dx = bj.pos.x - bi.pos.x;
        const dy = bj.pos.y - bi.pos.y;
        const dist = Math.sqrt(dx * dx + dy * dy + this.softening * this.softening);
        u -= (this.G * bi.mass * bj.mass) / dist;
      }
    }
    return u;
  }

  totalEnergy() {
    return this.kineticEnergy() + this.potentialEnergy();
  }

  angularMomentum() {
    let lz = 0;
    for (const b of this.bodies) {
      lz += b.mass * (b.pos.x * b.vel.y - b.pos.y * b.vel.x);
    }
    return lz;
  }

  totalMomentum() {
    let px = 0;
    let py = 0;
    for (const b of this.bodies) {
      px += b.mass * b.vel.x;
      py += b.mass * b.vel.y;
    }
    return { x: px, y: py };
  }

  centerOfMass() {
    let mx = 0;
    let my = 0;
    let m = 0;
    for (const b of this.bodies) {
      mx += b.mass * b.pos.x;
      my += b.mass * b.pos.y;
      m += b.mass;
    }
    return { x: mx / m, y: my / m, mass: m };
  }
}

// ---------------------------------------------------------------------------
// Integrators
// ---------------------------------------------------------------------------

/**
 * Forward Euler (first-order, non-symplectic).
 * v^{n+1} = v^n + a^n * dt
 * x^{n+1} = x^n + v^n * dt
 */
export function stepEuler(system, dt) {
  const accels = system.computeAccelerations();
  for (let i = 0; i < system.bodies.length; i++) {
    const b = system.bodies[i];
    b.pos.x += b.vel.x * dt;
    b.pos.y += b.vel.y * dt;
    b.vel.x += accels[i].x * dt;
    b.vel.y += accels[i].y * dt;
  }
  system.time += dt;
}

/**
 * Classic RK4 (fourth-order, non-symplectic).
 */
export function stepRK4(system, dt) {
  const n = system.bodies.length;

  // Save initial state
  const x0 = system.bodies.map((b) => ({ x: b.pos.x, y: b.pos.y }));
  const v0 = system.bodies.map((b) => ({ x: b.vel.x, y: b.vel.y }));

  // Helper to set state and get derivatives
  function derivatives(xs, vs) {
    for (let i = 0; i < n; i++) {
      system.bodies[i].pos.x = xs[i].x;
      system.bodies[i].pos.y = xs[i].y;
      system.bodies[i].vel.x = vs[i].x;
      system.bodies[i].vel.y = vs[i].y;
    }
    const accels = system.computeAccelerations();
    return {
      dx: vs.map((v) => ({ x: v.x, y: v.y })),
      dv: accels,
    };
  }

  // k1
  const k1 = derivatives(x0, v0);

  // k2
  const x2 = x0.map((x, i) => ({ x: x.x + 0.5 * dt * k1.dx[i].x, y: x.y + 0.5 * dt * k1.dx[i].y }));
  const v2 = v0.map((v, i) => ({ x: v.x + 0.5 * dt * k1.dv[i].x, y: v.y + 0.5 * dt * k1.dv[i].y }));
  const k2 = derivatives(x2, v2);

  // k3
  const x3 = x0.map((x, i) => ({ x: x.x + 0.5 * dt * k2.dx[i].x, y: x.y + 0.5 * dt * k2.dx[i].y }));
  const v3 = v0.map((v, i) => ({ x: v.x + 0.5 * dt * k2.dv[i].x, y: v.y + 0.5 * dt * k2.dv[i].y }));
  const k3 = derivatives(x3, v3);

  // k4
  const x4 = x0.map((x, i) => ({ x: x.x + dt * k3.dx[i].x, y: x.y + dt * k3.dx[i].y }));
  const v4 = v0.map((v, i) => ({ x: v.x + dt * k3.dv[i].x, y: v.y + dt * k3.dv[i].y }));
  const k4 = derivatives(x4, v4);

  // Combine
  for (let i = 0; i < n; i++) {
    const b = system.bodies[i];
    b.pos.x = x0[i].x + (dt / 6) * (k1.dx[i].x + 2 * k2.dx[i].x + 2 * k3.dx[i].x + k4.dx[i].x);
    b.pos.y = x0[i].y + (dt / 6) * (k1.dx[i].y + 2 * k2.dx[i].y + 2 * k3.dx[i].y + k4.dx[i].y);
    b.vel.x = v0[i].x + (dt / 6) * (k1.dv[i].x + 2 * k2.dv[i].x + 2 * k3.dv[i].x + k4.dv[i].x);
    b.vel.y = v0[i].y + (dt / 6) * (k1.dv[i].y + 2 * k2.dv[i].y + 2 * k3.dv[i].y + k4.dv[i].y);
  }
  system.time += dt;
}

/**
 * Velocity Verlet (second-order, symplectic).
 * x^{n+1} = x^n + v^n*dt + 0.5*a^n*dt^2
 * a^{n+1} = F(x^{n+1})/m
 * v^{n+1} = v^n + 0.5*(a^n + a^{n+1})*dt
 */
export function stepVerlet(system, dt) {
  const n = system.bodies.length;
  const accelsOld = system.computeAccelerations();

  // Update positions
  for (let i = 0; i < n; i++) {
    const b = system.bodies[i];
    b.pos.x += b.vel.x * dt + 0.5 * accelsOld[i].x * dt * dt;
    b.pos.y += b.vel.y * dt + 0.5 * accelsOld[i].y * dt * dt;
  }

  // Compute new accelerations
  const accelsNew = system.computeAccelerations();

  // Update velocities
  for (let i = 0; i < n; i++) {
    const b = system.bodies[i];
    b.vel.x += 0.5 * (accelsOld[i].x + accelsNew[i].x) * dt;
    b.vel.y += 0.5 * (accelsOld[i].y + accelsNew[i].y) * dt;
  }
  system.time += dt;
}

// ---------------------------------------------------------------------------
// Simulation runner with telemetry
// ---------------------------------------------------------------------------

export class NBodySimulation {
  /**
   * @param {NBodySystem} system
   * @param {'euler'|'rk4'|'verlet'} method
   */
  constructor(system, method = 'verlet') {
    this.system = system;
    this.method = method;
    this.initialEnergy = system.totalEnergy();
    this.initialAngularMomentum = system.angularMomentum();
    this.history = [];
    this._record();
  }

  _record() {
    const e = this.system.totalEnergy();
    const lz = this.system.angularMomentum();
    this.history.push({
      time: this.system.time,
      energy: e,
      energyDrift: this.initialEnergy !== 0 ? Math.abs(e - this.initialEnergy) / Math.abs(this.initialEnergy) : 0,
      angularMomentum: lz,
      angularMomentumDrift:
        this.initialAngularMomentum !== 0
          ? Math.abs(lz - this.initialAngularMomentum) / Math.abs(this.initialAngularMomentum)
          : 0,
      positions: this.system.bodies.map((b) => ({ x: b.pos.x, y: b.pos.y })),
    });
  }

  step(dt) {
    switch (this.method) {
      case 'euler':
        stepEuler(this.system, dt);
        break;
      case 'rk4':
        stepRK4(this.system, dt);
        break;
      case 'verlet':
        stepVerlet(this.system, dt);
        break;
      default:
        throw new Error(`Unknown method: ${this.method}`);
    }
    this._record();
  }

  run(dt, steps, recordEvery = 1) {
    for (let s = 0; s < steps; s++) {
      this.step(dt);
      if ((s + 1) % recordEvery !== 0 && s !== steps - 1) {
        // Remove the record we just added if not on a record step
        if (s !== steps - 1) this.history.pop();
      }
    }
    // Ensure final state is recorded
    if (this.history[this.history.length - 1].time !== this.system.time) {
      this._record();
    }
  }

  getFinalEnergyDrift() {
    return this.history[this.history.length - 1].energyDrift;
  }

  getFinalAngularMomentumDrift() {
    return this.history[this.history.length - 1].angularMomentumDrift;
  }

  getMaxEnergyDrift() {
    let m = 0;
    for (const h of this.history) {
      if (h.energyDrift > m) m = h.energyDrift;
    }
    return m;
  }
}

// ---------------------------------------------------------------------------
// Preset systems
// ---------------------------------------------------------------------------

/**
 * Kepler two-body problem: circular orbit.
 * Central mass M at origin, small mass m in circular orbit at radius r.
 * Orbital velocity: v = sqrt(G*M/r)
 */
export function makeKeplerCircular(G = 1.0, M = 1.0, m = 0.001, r = 1.0) {
  const v = Math.sqrt((G * M) / r);
  const central = new Body(M, 0, 0, 0, 0, 'central');
  const orbiter = new Body(m, r, 0, 0, v, 'orbiter');
  return new NBodySystem([central, orbiter], G);
}

/**
 * Kepler two-body problem: eccentric orbit (eccentricity e).
 * Started at periapsis.
 */
export function makeKeplerEccentric(G = 1.0, M = 1.0, m = 0.001, rPeri = 1.0, e = 0.5) {
  // At periapsis: r_p = a*(1-e), v_p = sqrt(G*M*(1+e)/(a*(1-e)))
  const a = rPeri / (1 - e);
  const vPeri = Math.sqrt((G * M * (1 + e)) / (a * (1 - e)));
  const central = new Body(M, 0, 0, 0, 0, 'central');
  const orbiter = new Body(m, rPeri, 0, 0, vPeri, 'orbiter');
  return new NBodySystem([central, orbiter], G);
}

/**
 * Figure-8 three-body choreography (Chenciner-Montgomery 2000).
 * Three equal masses follow the same figure-8 curve, chasing each other.
 * Initial conditions from the literature (G=1, m=1):
 *   x1 = (0.97000436, -0.24308753), v3 = (-0.93240737, -0.86473146)
 *   Body 1 at (x1, y1), Body 2 at (-x1, -y1), Body 3 at (0, 0)
 *   v1 = v2 = -v3/2 (equivalently v3 = -2*v1)
 */
export function makeFigure8(G = 1.0) {
  const x1 = 0.97000436;
  const y1 = -0.24308753;
  const vx3 = -0.93240737;
  const vy3 = -0.86473146;

  // v1 = v2 = -v3/2, v3 = v3
  const vx1 = -vx3 / 2;
  const vy1 = -vy3 / 2;

  const b1 = new Body(1.0, x1, y1, vx1, vy1, 'body1');
  const b2 = new Body(1.0, -x1, -y1, vx1, vy1, 'body2');
  const b3 = new Body(1.0, 0, 0, vx3, vy3, 'body3');

  return new NBodySystem([b1, b2, b3], G);
}

/**
 * Sun-Earth-Jupiter restricted three-body (simplified).
 */
export function makeSunEarthJupiter(G = 1.0) {
  const sun = new Body(1.0, 0, 0, 0, 0, 'sun');
  // Earth at 1 AU with circular velocity
  const earthR = 1.0;
  const earthV = Math.sqrt(G * 1.0 / earthR);
  const earth = new Body(0.000003, earthR, 0, 0, earthV, 'earth');
  // Jupiter at 5.2 AU
  const jupR = 5.2;
  const jupV = Math.sqrt(G * 1.0 / jupR);
  const jupiter = new Body(0.000954, 0, jupR, -jupV, 0, 'jupiter');
  return new NBodySystem([sun, earth, jupiter], G);
}

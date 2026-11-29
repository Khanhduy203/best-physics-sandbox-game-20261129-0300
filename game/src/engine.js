// engine.js — a small 2D rigid-body physics engine written from scratch.
// Bodies are circles or convex polygons. The world steps gravity, finds
// contacts (circle-circle, circle-polygon, polygon-polygon via SAT), and
// resolves them with sequential impulses plus distance joints (rods/ropes).
'use strict';

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function len2(x, y) { return Math.sqrt(x * x + y * y); }

// ---------------------------------------------------------------- bodies
let BODY_ID = 1;

function makeBody(opts) {
  const b = {
    id: BODY_ID++,
    shape: opts.shape,                 // 'circle' | 'poly'
    x: opts.x || 0, y: opts.y || 0,
    vx: 0, vy: 0,
    angle: opts.angle || 0, angVel: 0,
    isStatic: !!opts.isStatic,
    material: opts.material || 'wood',
    restitution: opts.restitution != null ? opts.restitution : 0.1,
    friction: opts.friction != null ? opts.friction : 0.6,
    radius: opts.radius || 0,          // circles
    verts: opts.verts || null,         // local-space polygon vertices [{x,y}]
    label: opts.label || '',
    thrust: opts.thrust || 0,          // thruster power (0 = none)
    thrustOn: false,
    broken: false,
    sleep: 0,
  };
  // Mass from area x density; circles and polys alike.
  let area = 0;
  if (b.shape === 'circle') area = Math.PI * b.radius * b.radius;
  else {
    for (let i = 0; i < b.verts.length; i++) {
      const a = b.verts[i], c = b.verts[(i + 1) % b.verts.length];
      area += a.x * c.y - c.x * a.y;
    }
    area = Math.abs(area) / 2;
  }
  const density = opts.density != null ? opts.density : 0.0012;
  b.mass = b.isStatic ? 0 : Math.max(area * density, 0.001);
  b.invMass = b.isStatic ? 0 : 1 / b.mass;
  let inertia = 0;
  if (b.shape === 'circle') inertia = 0.5 * b.mass * b.radius * b.radius;
  else {
    // Polygon inertia about centroid (approx: sum over fan triangles).
    let num = 0, den = 0;
    for (let i = 0; i < b.verts.length; i++) {
      const a = b.verts[i], c = b.verts[(i + 1) % b.verts.length];
      const cross = Math.abs(a.x * c.y - c.x * a.y);
      num += cross * (a.x * a.x + a.x * c.x + c.x * c.x + a.y * a.y + a.y * c.y + c.y * c.y);
      den += cross;
    }
    inertia = den > 0 ? (b.mass / 6) * (num / den) : b.mass * 100;
  }
  b.inertia = b.isStatic ? 0 : Math.max(inertia, 0.001);
  b.invInertia = b.isStatic ? 0 : 1 / b.inertia;
  return b;
}

function bodyWorldVerts(b) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  const out = [];
  for (const v of b.verts) out.push({ x: b.x + v.x * c - v.y * s, y: b.y + v.x * s + v.y * c });
  return out;
}

function bodyAABB(b) {
  if (b.shape === 'circle') {
    return { minX: b.x - b.radius, maxX: b.x + b.radius, minY: b.y - b.radius, maxY: b.y + b.radius };
  }
  const wv = bodyWorldVerts(b);
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of wv) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

function localPoint(b, wx, wy) {
  const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
  const dx = wx - b.x, dy = wy - b.y;
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}
function worldPoint(b, lx, ly) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle);
  return { x: b.x + lx * c - ly * s, y: b.y + lx * s + ly * c };
}
function pointVelocity(b, px, py) {
  const rx = px - b.x, ry = py - b.y;
  return { x: b.vx - b.angVel * ry, y: b.vy + b.angVel * rx };
}

// ------------------------------------------------------------------ world
function makeWorld() {
  return {
    bodies: [], joints: [],
    gravity: 1400,          // px / s^2
    iterations: 20,
    time: 0,
    impacts: [],            // {x, y, strength} filled each step for particles/sound
    stats: { contacts: 0, steps: 0 },
  };
}

function worldAddBody(w, b) { w.bodies.push(b); return b; }
function worldRemoveBody(w, b) {
  const i = w.bodies.indexOf(b);
  if (i >= 0) w.bodies.splice(i, 1);
  w.joints = w.joints.filter(j => j.a !== b && j.b !== b);
}

function makeJoint(a, b, ax, ay, bx, by, type) {
  const pa = worldPoint(a, ax, ay), pb = worldPoint(b, bx, by);
  return {
    a, b, ax, ay, bx, by,
    type: type || 'rod',    // 'rod' = fixed length, 'rope' = max length
    rest: len2(pb.x - pa.x, pb.y - pa.y),
    broken: false,
  };
}

// -------------------------------------------------------------- collisions
function pointInPoly(px, py, verts) {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const xi = verts[i].x, yi = verts[i].y, xj = verts[j].x, yj = verts[j].y;
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

function closestOnSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return { x: ax + dx * t, y: ay + dy * t, t };
}

// One contact: {px, py, nx, ny, pen} — normal points from A to B.
function collideCircleCircle(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = len2(dx, dy), r = a.radius + b.radius;
  if (d >= r || d === 0) return null;
  const nx = dx / d, ny = dy / d;
  return [{ px: a.x + nx * a.radius, py: a.y + ny * a.radius, nx, ny, pen: r - d }];
}

function collideCirclePoly(circle, poly) {
  const wv = bodyWorldVerts(poly);
  // Closest point on the polygon boundary to the circle centre.
  let best = null, bestD = 1e18;
  for (let i = 0; i < wv.length; i++) {
    const p = wv[i], q = wv[(i + 1) % wv.length];
    const c = closestOnSegment(circle.x, circle.y, p.x, p.y, q.x, q.y);
    const d = len2(circle.x - c.x, circle.y - c.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  const inside = pointInPoly(circle.x, circle.y, wv);
  if (!inside && bestD >= circle.radius) return null;
  let nx, ny, pen;
  if (inside) {
    // Push out along the shortest exit: reuse best point, normal reversed.
    const d = Math.max(bestD, 0.001);
    nx = (circle.x - best.x) / d; ny = (circle.y - best.y) / d;
    pen = circle.radius + bestD;
  } else {
    const d = Math.max(bestD, 0.001);
    nx = (circle.x - best.x) / d; ny = (circle.y - best.y) / d;
    pen = circle.radius - bestD;
  }
  return [{ px: best.x, py: best.y, nx, ny, pen }];
}

function polyAxes(wv) {
  const axes = [];
  for (let i = 0; i < wv.length; i++) {
    const p = wv[i], q = wv[(i + 1) % wv.length];
    const ex = q.x - p.x, ey = q.y - p.y;
    const l = len2(ex, ey) || 1;
    axes.push({ x: -ey / l, y: ex / l });
  }
  return axes;
}

function projectPoly(wv, ax, ay) {
  let min = 1e18, max = -1e18;
  for (const p of wv) {
    const d = p.x * ax + p.y * ay;
    if (d < min) min = d; if (d > max) max = d;
  }
  return { min, max };
}

function collidePolyPoly(a, b) {
  const va = bodyWorldVerts(a), vb = bodyWorldVerts(b);
  const axes = polyAxes(va).concat(polyAxes(vb));
  let minOverlap = 1e18, bestAxis = null;
  for (const ax of axes) {
    const pa = projectPoly(va, ax.x, ax.y), pb = projectPoly(vb, ax.x, ax.y);
    const overlap = Math.min(pa.max, pb.max) - Math.max(pa.min, pb.min);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) { minOverlap = overlap; bestAxis = ax; }
  }
  // Normal must point from A to B.
  const cx = b.x - a.x, cy = b.y - a.y;
  if (bestAxis.x * cx + bestAxis.y * cy < 0) { bestAxis = { x: -bestAxis.x, y: -bestAxis.y }; }
  // Contacts: vertices of each polygon inside the other.
  const contacts = [];
  for (const p of va) if (pointInPoly(p.x, p.y, vb)) contacts.push({ px: p.x, py: p.y, nx: bestAxis.x, ny: bestAxis.y, pen: minOverlap });
  for (const p of vb) if (pointInPoly(p.x, p.y, va)) contacts.push({ px: p.x, py: p.y, nx: bestAxis.x, ny: bestAxis.y, pen: minOverlap });
  if (contacts.length === 0) {
    // Edge-edge graze: fall back to the closest vertex pair.
    let best = null, bestD = 1e18;
    for (const p of va) for (const q of vb) {
      const d = len2(p.x - q.x, p.y - q.y);
      if (d < bestD) { bestD = d; best = { px: (p.x + q.x) / 2, py: (p.y + q.y) / 2 }; }
    }
    if (best) contacts.push({ px: best.px, py: best.py, nx: bestAxis.x, ny: bestAxis.y, pen: minOverlap });
  }
  return contacts.slice(0, 2);
}

function collide(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') return collideCircleCircle(a, b);
  if (a.shape === 'circle' && b.shape === 'poly') {
    const c = collideCirclePoly(a, b);
    if (!c) return null;
    // Normal from A(circle) to B(poly): collideCirclePoly returns poly->circle; flip.
    return c.map(p => ({ px: p.px, py: p.py, nx: -p.nx, ny: -p.ny, pen: p.pen }));
  }
  if (a.shape === 'poly' && b.shape === 'circle') return collideCirclePoly(b, a);
  return collidePolyPoly(a, b);
}

// ------------------------------------------------------------- resolution
function applyImpulse(a, b, c, restitution) {
  const rax = c.px - a.x, ray = c.py - a.y;
  const rbx = c.px - b.x, rby = c.py - b.y;
  const va = pointVelocity(a, c.px, c.py), vb = pointVelocity(b, c.px, c.py);
  const rvx = vb.x - va.x, rvy = vb.y - va.y;
  const vn = rvx * c.nx + rvy * c.ny;
  if (vn > 0) return 0;
  const raCn = rax * c.ny - ray * c.nx, rbCn = rbx * c.ny - rby * c.nx;
  const massSum = a.invMass + b.invMass + raCn * raCn * a.invInertia + rbCn * rbCn * b.invInertia;
  if (massSum === 0) return 0;
  const j = -(1 + restitution) * vn / massSum;
  const ix = j * c.nx, iy = j * c.ny;
  a.vx -= ix * a.invMass; a.vy -= iy * a.invMass;
  a.angVel -= a.invInertia * (rax * iy - ray * ix);
  b.vx += ix * b.invMass; b.vy += iy * b.invMass;
  b.angVel += b.invInertia * (rbx * iy - rby * ix);
  // Friction (Coulomb, capped by |j| * mu).
  const tx = -c.ny, ty = c.nx;
  const va2 = pointVelocity(a, c.px, c.py), vb2 = pointVelocity(b, c.px, c.py);
  const vt = (vb2.x - va2.x) * tx + (vb2.y - va2.y) * ty;
  const raCt = rax * ty - ray * tx, rbCt = rbx * ty - rby * tx;
  const massT = a.invMass + b.invMass + raCt * raCt * a.invInertia + rbCt * rbCt * b.invInertia;
  if (massT > 0) {
    const mu = Math.sqrt(a.friction * b.friction);
    let jt = -vt / massT;
    jt = clamp(jt, -Math.abs(j) * mu, Math.abs(j) * mu);
    a.vx -= jt * tx * a.invMass; a.vy -= jt * ty * a.invMass;
    a.angVel -= a.invInertia * (rax * jt * ty - ray * jt * tx);
    b.vx += jt * tx * b.invMass; b.vy += jt * ty * b.invMass;
    b.angVel += b.invInertia * (rbx * jt * ty - rby * jt * tx);
  }
  return Math.abs(j);
}

function solveJoint(j) {
  if (j.broken) return;
  const pa = worldPoint(j.a, j.ax, j.ay), pb = worldPoint(j.b, j.bx, j.by);
  if (j.type === 'pin') {
    // A pin holds two anchor points together in 2D: equalise their point
    // velocities along x and y, and pull their positions together. No
    // separation axis is involved, so the solve stays well-defined even
    // when the anchors already coincide (unlike the axis form below).
    const rax = pa.x - j.a.x, ray = pa.y - j.a.y;
    const rbx = pb.x - j.b.x, rby = pb.y - j.b.y;
    for (const [ex, ey] of [[1, 0], [0, 1]]) {
      const va = pointVelocity(j.a, pa.x, pa.y), vb = pointVelocity(j.b, pb.x, pb.y);
      const vn = (vb.x - va.x) * ex + (vb.y - va.y) * ey;
      const raC = rax * ey - ray * ex, rbC = rbx * ey - rby * ex;
      const eff = j.a.invMass + j.b.invMass + raC * raC * j.a.invInertia + rbC * rbC * j.b.invInertia;
      if (eff <= 0) continue;
      const imp = -vn / eff;
      const ix = imp * ex, iy = imp * ey;
      j.a.vx -= ix * j.a.invMass; j.a.vy -= iy * j.a.invMass;
      j.a.angVel -= j.a.invInertia * (rax * iy - ray * ix);
      j.b.vx += ix * j.b.invMass; j.b.vy += iy * j.b.invMass;
      j.b.angVel += j.b.invInertia * (rbx * iy - rby * ix);
    }
    const total = j.a.invMass + j.b.invMass;
    if (total > 0) {
      const k = 0.4 / total;
      const ex = pb.x - pa.x, ey = pb.y - pa.y;
      j.a.x += ex * k * j.a.invMass; j.a.y += ey * k * j.a.invMass;
      j.b.x -= ex * k * j.b.invMass; j.b.y -= ey * k * j.b.invMass;
    }
    return;
  }
  const dx = pb.x - pa.x, dy = pb.y - pa.y;
  const d = len2(dx, dy);
  if (d < 0.001) return; // no axis to solve along
  if (j.type === 'rope' && d <= j.rest) return;
  const nx = dx / d, ny = dy / d;
  // Velocity impulse at the anchors, with rotation in the effective mass:
  // the old version ignored the lever arm, so a heavy load on a long beam
  // pumped energy into the joint until it spun out of control.
  const rax = pa.x - j.a.x, ray = pa.y - j.a.y;
  const rbx = pb.x - j.b.x, rby = pb.y - j.b.y;
  const va = pointVelocity(j.a, pa.x, pa.y), vb = pointVelocity(j.b, pb.x, pb.y);
  const vn = (vb.x - va.x) * nx + (vb.y - va.y) * ny;
  const raCn = rax * ny - ray * nx, rbCn = rbx * ny - rby * nx;
  const eff = j.a.invMass + j.b.invMass + raCn * raCn * j.a.invInertia + rbCn * rbCn * j.b.invInertia;
  if (eff > 0 && (j.type !== 'rope' || vn > 0)) {
    const imp = -vn / eff;
    const ix = imp * nx, iy = imp * ny;
    j.a.vx -= ix * j.a.invMass; j.a.vy -= iy * j.a.invMass;
    j.a.angVel -= j.a.invInertia * (rax * iy - ray * ix);
    j.b.vx += ix * j.b.invMass; j.b.vy += iy * j.b.invMass;
    j.b.angVel += j.b.invInertia * (rbx * iy - rby * ix);
  }
  // Gentle positional correction (Baumgarte): a small slice of the error
  // per iteration, recomputed fresh each time, so the joint never yanks.
  const err = j.type === 'rope' ? Math.max(d - j.rest, 0) : d - j.rest;
  if (err !== 0) {
    const total = j.a.invMass + j.b.invMass;
    if (total > 0) {
      const corr = 0.2 * err / total;
      j.a.x += nx * corr * j.a.invMass; j.a.y += ny * corr * j.a.invMass;
      j.b.x -= nx * corr * j.b.invMass; j.b.y -= ny * corr * j.b.invMass;
    }
  }
}

// A pin joint: two anchor points held together (rest length 0) while the
// bodies still rotate freely around the pin — an axle. The anchors must
// already coincide when the pin is made.
function makePin(a, b, ax, ay, bx, by) {
  const j = makeJoint(a, b, ax, ay, bx, by, 'pin');
  j.rest = 0;
  return j;
}

// ------------------------------------------------------------------- step
function worldStep(w, dt) {
  w.impacts.length = 0;
  w.stats.contacts = 0;
  // Thrusters push along the body's local up (-Y in local space).
  for (const b of w.bodies) {
    if (b.isStatic || b.thrust <= 0 || !b.thrustOn) continue;
    const c = Math.cos(b.angle), s = Math.sin(b.angle);
    const fx = s * b.thrust, fy = -c * b.thrust; // local (0,-1) rotated
    b.vx += fx * b.invMass * dt; b.vy += fy * b.invMass * dt;
    b.angVel *= (1 - 0.5 * dt);
  }
  // Integrate.
  for (const b of w.bodies) {
    if (b.isStatic) continue;
    b.vy += w.gravity * dt;
    b.vx *= (1 - 0.01 * dt); b.vy *= (1 - 0.005 * dt);
    // Light angular damping only: wheels must keep spinning, or friction
    // turns their lost spin into a brake on the whole car.
    b.angVel *= (1 - 0.05 * dt);
    // Near-rest bodies in contact settle instead of jittering: stronger
    // damping below a crawl keeps stacks standing without freezing motion.
    if (b._inContact && Math.abs(b.vx) < 12 && Math.abs(b.vy) < 12 && Math.abs(b.angVel) < 0.15) {
      b.vx *= 0.75; b.vy *= 0.75; b.angVel *= 0.6;
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.angle += b.angVel * dt;
  }
  // Broad + narrow phase (n is small; plain O(n^2) with AABB reject).
  const contacts = [];
  const bs = w.bodies;
  for (let i = 0; i < bs.length; i++) {
    for (let k = i + 1; k < bs.length; k++) {
      const a = bs[i], b = bs[k];
      if (a.isStatic && b.isStatic) continue;
      const aa = bodyAABB(a), bb = bodyAABB(b);
      if (aa.maxX < bb.minX || bb.maxX < aa.minX || aa.maxY < bb.minY || bb.maxY < aa.minY) continue;
      const cs = collide(a, b);
      if (cs) for (const c of cs) contacts.push({ a, b, c });
    }
  }
  w.stats.contacts = contacts.length;
  // Remember which bodies touched something, for the rest-damping above.
  for (const b of w.bodies) b._inContact = false;
  for (const { a, b } of contacts) { a._inContact = true; b._inContact = true; }
  // Positional correction, ONCE per step (not per iteration): the penetration
  // was measured once, so re-applying it every iteration with the stale value
  // launches bodies apart. A face usually reports two contacts, so each one
  // corrects only its share of the pair's overlap.
  const pairCounts = new Map();
  for (const { a, b } of contacts) {
    const key = a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id;
    pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
  }
  for (const { a, b, c } of contacts) {
    const key = a.id < b.id ? a.id + ':' + b.id : b.id + ':' + a.id;
    const total = a.invMass + b.invMass;
    if (total > 0) {
      const corr = Math.max(c.pen - 0.3, 0) * 0.85 / (total * pairCounts.get(key));
      a.x -= c.nx * corr * a.invMass; a.y -= c.ny * corr * a.invMass;
      b.x += c.nx * corr * b.invMass; b.y += c.ny * corr * b.invMass;
    }
  }
  // Solve impulses over several rounds; each round recomputes the relative
  // velocity from the current state, so the rounds converge instead of
  // overshooting.
  for (let it = 0; it < w.iterations; it++) {
    for (const { a, b, c } of contacts) {
      const rest = Math.max(a.restitution, b.restitution);
      const imp = applyImpulse(a, b, c, it === 0 ? rest : 0);
      if (it === 0 && imp > 900) w.impacts.push({ x: c.px, y: c.py, strength: imp });
    }
    for (const j of w.joints) solveJoint(j);
  }
  // Cull bodies that fell far below the world.
  for (let i = w.bodies.length - 1; i >= 0; i--) {
    const b = w.bodies[i];
    if (!b.isStatic && b.y > 4000) worldRemoveBody(w, b);
  }
  w.time += dt;
  w.stats.steps++;
}

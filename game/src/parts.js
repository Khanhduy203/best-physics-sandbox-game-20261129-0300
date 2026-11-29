// parts.js — factories for everything the player can place in the yard:
// beams, blocks, wheels, balls, weights, thrusters and ropes. Every part is
// a body (or a joint) from engine.js, dressed with a material.
'use strict';

function rectVerts(w, h) {
  const hw = w / 2, hh = h / 2;
  return [{ x: -hw, y: -hh }, { x: hw, y: -hh }, { x: hw, y: hh }, { x: -hw, y: hh }];
}

function spawnBeam(x, y, len, angle, material) {
  const m = materialOf(material);
  // The top edge ramps down at the left end, so a ball rolling onto the
  // beam climbs a gentle 60 px slope from the ground to the flat top. The
  // bottom edge stays flat for the full length: a wedge with a short
  // underside contact (tried before) pivots under a rolling load and the
  // bridge collapses.
  const hw = len / 2, ramp = Math.min(60, len / 4);
  return makeBody({
    shape: 'poly', x, y, angle: angle || 0,
    verts: [{ x: -hw, y: 5 }, { x: -hw + ramp, y: -5 }, { x: hw, y: -5 }, { x: hw, y: 5 }],
    density: m.density, friction: m.friction, restitution: m.restitution,
    material, label: 'beam',
  });
}

function spawnBlock(x, y, w, h, material) {
  const m = materialOf(material);
  return makeBody({
    shape: 'poly', x, y,
    verts: rectVerts(w, h),
    density: m.density, friction: m.friction, restitution: m.restitution,
    material, label: 'block',
  });
}

function spawnBall(x, y, r, material) {
  const m = materialOf(material || 'rubber');
  return makeBody({
    shape: 'circle', x, y, radius: r,
    density: m.density, friction: m.friction, restitution: m.restitution,
    material: material || 'rubber', label: 'ball',
  });
}

function spawnWheel(x, y, r) {
  const m = materialOf('rubber');
  return makeBody({
    shape: 'circle', x, y, radius: r,
    density: m.density * 1.4, friction: 0.9, restitution: 0.25,
    material: 'rubber', label: 'wheel',
  });
}

function spawnWeight(x, y, r) {
  const m = materialOf('stone');
  return makeBody({
    shape: 'circle', x, y, radius: r || 26,
    density: m.density, friction: m.friction, restitution: m.restitution,
    material: 'stone', label: 'weight',
  });
}

function spawnThruster(x, y, angle) {
  const m = materialOf('steel');
  const b = makeBody({
    shape: 'poly', x, y, angle: angle || 0,
    verts: rectVerts(34, 44),
    density: m.density, friction: m.friction, restitution: m.restitution,
    material: 'steel', label: 'thruster',
  });
  b.thrust = b.mass * 1900; // net ~500 px/s^2 up: a firm lift, not a rocket
  return b;
}

// A rope is a joint, not a body: it links two bodies at the points the
// player clicked, and only stops them drifting apart (max length).
function spawnRope(world, a, ax, ay, b, bx, by) {
  const j = makeJoint(a, b, ax, ay, bx, by, 'rope');
  world.joints.push(j);
  return j;
}

// A weld is two stiff rod joints: one at the clicked points and one 28 px
// to the side, so the weld resists rotation instead of acting like a hinge.
// The side step runs perpendicular to the line between the two bodies'
// centres (not between the clicked points, which may coincide).
function spawnWeld(world, a, ax, ay, b, bx, by) {
  const j1 = makeJoint(a, b, ax, ay, bx, by, 'rod');
  const pa = worldPoint(a, ax, ay), pb = worldPoint(b, bx, by);
  let dx = b.x - a.x, dy = b.y - a.y;
  const d = len2(dx, dy);
  if (d < 1) { dx = 0; dy = 1; } else { dx /= d; dy /= d; }
  const px = -dy * 48, py = dx * 48;
  const la2 = localPoint(a, pa.x + px, pa.y + py);
  const lb2 = localPoint(b, pb.x + px, pb.y + py);
  const j2 = makeJoint(a, b, la2.x, la2.y, lb2.x, lb2.y, 'rod');
  world.joints.push(j1, j2);
  return j1;
}

// Handy demo builders used by levels.js and the screenshot scenes.
function buildCar(world, x, y) {
  const body = spawnBlock(x, y - 26, 120, 26, 'steel');
  const w1 = spawnWheel(x - 42, y + 8, 20);
  const w2 = spawnWheel(x + 42, y + 8, 20);
  worldAddBody(world, body); worldAddBody(world, w1); worldAddBody(world, w2);
  // Pin joints (axles): each wheel's centre is pinned to a point just below
  // the body's bottom edge, so the wheel hangs clear of the body and spins
  // freely instead of grinding against it. The anchor need not sit on the
  // body — it is the axle point the wheel hangs from.
  world.joints.push(makePin(body, w1, -42, 34, 0, 0));
  world.joints.push(makePin(body, w2, 42, 34, 0, 0));
  return { body, w1, w2 };
}

function buildTower(world, x, baseY, rows, material) {
  const made = [];
  for (let r = 0; r < rows; r++) {
    const w = 90 - r * 4;
    const b = spawnBlock(x, baseY - 14 - r * 29, w, 28, material || 'wood');
    worldAddBody(world, b);
    made.push(b);
  }
  return made;
}

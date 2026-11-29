// tools.js — the build toolbar and the mouse. Tools: beam, block, wheel,
// ball, weight, thruster, rope, weld, grab and eraser. Dragging a beam sets
// its length and angle; every other part drops where you click. R rotates
// the ghost, Space fires thrusters, C clears the yard.
'use strict';

const TOOLS = [
  { id: 'beam',     name: 'Beam',     key: '1', hint: 'Drag to set length + angle' },
  { id: 'block',    name: 'Block',    key: '2', hint: 'Click to place a block' },
  { id: 'wheel',    name: 'Wheel',    key: '3', hint: 'Click to place a wheel' },
  { id: 'ball',     name: 'Ball',     key: '4', hint: 'Click to drop a bouncy ball' },
  { id: 'weight',   name: 'Weight',   key: '5', hint: 'Click to drop a heavy stone' },
  { id: 'thruster', name: 'Thruster', key: '6', hint: 'Click to place — hold Space to fire' },
  { id: 'rope',     name: 'Rope',     key: '7', hint: 'Click two parts to tie them' },
  { id: 'weld',     name: 'Weld',     key: '8', hint: 'Click two parts to glue them' },
  { id: 'grab',     name: 'Grab',     key: '9', hint: 'Drag parts around' },
  { id: 'eraser',   name: 'Eraser',   key: '0', hint: 'Click a part to remove it' },
];

const PART_SIZES = { beam: 120, block: 64, wheel: 20, ball: 18, weight: 26, thruster: 40 };

function makeToolState() {
  return {
    tool: 'beam',
    material: 'wood',
    angle: 0,
    mouse: { x: 0, y: 0, down: false, startX: 0, startY: 0 },
    dragging: false,
    grabBody: null,
    grabLocal: { x: 0, y: 0 },
    ropeFirst: null,   // {body, lx, ly} while picking the rope's first end
    weldFirst: null,
    hoverBody: null,
  };
}

function toolById(id) { return TOOLS.find(t => t.id === id) || TOOLS[0]; }

// Topmost dynamic body under a point (static ground excluded).
function pickBody(world, x, y) {
  for (let i = world.bodies.length - 1; i >= 0; i--) {
    const b = world.bodies[i];
    if (b.isStatic) continue;
    if (b.shape === 'circle') {
      if (len2(x - b.x, y - b.y) <= b.radius) return b;
    } else {
      const wv = bodyWorldVerts(b);
      if (pointInPoly(x, y, wv)) return b;
    }
  }
  return null;
}

function placePart(world, tools, x, y) {
  const mat = tools.material;
  let b = null;
  switch (tools.tool) {
    case 'beam': {
      const len = Math.max(40, Math.min(320, len2(x - tools.mouse.startX, y - tools.mouse.startY)));
      const ang = Math.atan2(y - tools.mouse.startY, x - tools.mouse.startX);
      const cx = (x + tools.mouse.startX) / 2, cy = (y + tools.mouse.startY) / 2;
      b = spawnBeam(cx, cy, len, ang, mat);
      break;
    }
    case 'block': b = spawnBlock(x, y, 64, 64, mat); break;
    case 'wheel': b = spawnWheel(x, y, 20); break;
    case 'ball': b = spawnBall(x, y, 18, 'rubber'); break;
    case 'weight': b = spawnWeight(x, y, 26); break;
    case 'thruster': b = spawnThruster(x, y, tools.angle); break;
  }
  if (b) worldAddBody(world, b);
  return b;
}

// A click (mouse down + up without much movement) with the current tool.
function toolClick(world, tools, x, y, onEvent) {
  const t = tools.tool;
  if (t === 'eraser') {
    const b = pickBody(world, x, y);
    if (b) { worldRemoveBody(world, b); onEvent && onEvent('erase', b); }
    return;
  }
  if (t === 'grab') return; // handled by drag
  if (t === 'rope' || t === 'weld') {
    const b = pickBody(world, x, y);
    if (!b) return;
    const lp = localPoint(b, x, y);
    const first = t === 'rope' ? tools.ropeFirst : tools.weldFirst;
    if (!first) {
      if (t === 'rope') tools.ropeFirst = { body: b, lx: lp.x, ly: lp.y };
      else tools.weldFirst = { body: b, lx: lp.x, ly: lp.y };
      onEvent && onEvent('link-first', b);
      return;
    }
    if (first.body === b) { // clicked the same part twice: cancel
      if (t === 'rope') tools.ropeFirst = null; else tools.weldFirst = null;
      return;
    }
    if (t === 'rope') { spawnRope(world, first.body, first.lx, first.ly, b, lp.x, lp.y); onEvent && onEvent('rope', b); tools.ropeFirst = null; }
    else { spawnWeld(world, first.body, first.lx, first.ly, b, lp.x, lp.y); onEvent && onEvent('weld', b); tools.weldFirst = null; }
    return;
  }
  if (t === 'beam') return; // beams are drag-only
  const b = placePart(world, tools, x, y);
  if (b) onEvent && onEvent('place', b);
}

// Mouse down: start a drag (beam sizing, or grabbing a body).
function toolMouseDown(world, tools, x, y) {
  tools.mouse.down = true;
  tools.mouse.startX = x; tools.mouse.startY = y;
  if (tools.tool === 'grab') {
    const b = pickBody(world, x, y);
    if (b) {
      tools.grabBody = b;
      tools.grabLocal = localPoint(b, x, y);
      b.sleep = 0;
    }
  }
  tools.dragging = true;
}

function toolMouseUp(world, tools, x, y, onEvent) {
  const moved = len2(x - tools.mouse.startX, y - tools.mouse.startY);
  tools.mouse.down = false;
  tools.dragging = false;
  if (tools.tool === 'beam' && moved > 12) {
    const b = placePart(world, tools, x, y);
    if (b) onEvent && onEvent('place', b);
  } else if (moved <= 12) {
    toolClick(world, tools, x, y, onEvent);
  }
  if (tools.grabBody) tools.grabBody = null;
}

// While grabbing, pull the body toward the mouse with a spring applied at
// the grabbed point, so heavy parts feel heavy and light parts feel light.
function toolApplyGrab(world, tools, dt) {
  const b = tools.grabBody;
  if (!b || !tools.mouse.down) return;
  const gp = worldPoint(b, tools.grabLocal.x, tools.grabLocal.y);
  const pv = pointVelocity(b, gp.x, gp.y);
  const k = 28 * b.mass, c = 4 * b.mass;
  const fx = (tools.mouse.x - gp.x) * k - pv.x * c;
  const fy = (tools.mouse.y - gp.y) * k - pv.y * c;
  const rx = gp.x - b.x, ry = gp.y - b.y;
  b.vx += fx * b.invMass * dt;
  b.vy += fy * b.invMass * dt;
  b.angVel += b.invInertia * (rx * fy - ry * fx) * dt;
}

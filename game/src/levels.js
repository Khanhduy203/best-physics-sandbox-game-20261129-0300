// levels.js — the goals beyond free play, and the demo scenes the game can
// build for itself (used by the ?scene= links and the screenshots).
// The yard is 1280 x 720; the floor sits at y = 660.
'use strict';

const YARD_W = 1280, YARD_H = 720, FLOOR_Y = 660;

function groundSlab(x, y, w, h) {
  return makeBody({
    shape: 'poly', x, y, isStatic: true,
    verts: rectVerts(w, h),
    density: 0, friction: 0.9, restitution: 0.05,
    material: 'stone', label: 'ground',
  });
}

function clearYard(world) {
  world.bodies.length = 0;
  world.joints.length = 0;
  world.time = 0;
}

// ---------------------------------------------------------------- challenges
const CHALLENGES = {
  free: {
    id: 'free', name: 'Free Play',
    goal: 'Build anything. Drag beams, stack blocks, tie ropes, fire thrusters — then knock it all down.',
    setup(world) {
      clearYard(world);
      worldAddBody(world, groundSlab(YARD_W / 2, FLOOR_Y + 30, YARD_W, 60));
    },
    check() { return { done: false, text: '' }; },
  },

  bridge: {
    id: 'bridge', name: 'Bridge the Gap',
    goal: 'Span the gap with beams and welds, then press TEST — the ball must roll across to the far cliff.',
    setup(world) {
      clearYard(world);
      worldAddBody(world, groundSlab(270, FLOOR_Y + 30, 540, 60));   // left cliff
      worldAddBody(world, groundSlab(1010, FLOOR_Y + 30, 540, 60));  // right cliff
      // No starter planks on the cliff: the test ball rolls in from the left
      // and anything lying in its path stops it before the gap.
    },
    check(world, state) {
      const ball = state.testBall;
      if (!ball) return { done: false, text: 'Press TEST to roll the weight across.' };
      if (ball.x > 780 && ball.y < FLOOR_Y - 10) return { done: true, text: 'BRIDGE HOLDS! The ball crossed the gap.' };
      if (ball.y > FLOOR_Y + 40 || ball.x > YARD_W) return { done: false, text: 'The ball fell into the gap. Rebuild and TEST again.' };
      return { done: false, text: 'Ball rolling… hold your breath.' };
    },
  },

  tower: {
    id: 'tower', name: 'Tower High',
    goal: 'Stack blocks so the top of your tower passes the red line — and stays there for 2 seconds.',
    setup(world) {
      clearYard(world);
      worldAddBody(world, groundSlab(YARD_W / 2, FLOOR_Y + 30, YARD_W, 60));
      // A starter course so the tower has a base to grow from.
      for (const dx of [-70, 0, 70]) {
        worldAddBody(world, spawnBlock(YARD_W / 2 + dx, FLOOR_Y - 14, 64, 28, 'wood'));
      }
    },
    check(world, state) {
      let top = FLOOR_Y;
      for (const b of world.bodies) {
        if (b.isStatic) continue;
        const bb = bodyAABB(b);
        if (bb.minX > 480 && bb.maxX < 800 && bb.minY < top) top = bb.minY;
      }
      const height = FLOOR_Y - top;
      if (height >= 420) return { done: true, text: 'TOWER REACHED THE LINE! ' + Math.round(height) + ' px tall.' };
      return { done: false, text: 'Tower height: ' + Math.round(height) + ' px — need 420 px.' };
    },
  },

  launch: {
    id: 'launch', name: 'Hit the Target',
    goal: 'Build a ramp or a catapult, then press TEST — launch the ball into the glowing target ring.',
    setup(world) {
      clearYard(world);
      worldAddBody(world, groundSlab(YARD_W / 2, FLOOR_Y + 30, YARD_W, 60));
      // Launch chute on the left: a sloped steel plate the ball rolls down.
      const ramp = spawnBeam(180, FLOOR_Y - 120, 260, 0.5, 'steel');
      worldAddBody(world, ramp);
      const back = spawnBlock(60, FLOOR_Y - 60, 30, 220, 'steel');
      worldAddBody(world, back);
    },
    check(world, state) {
      const ball = state.testBall;
      if (!ball) return { done: false, text: 'Press TEST to launch the ball.' };
      const tx = 1120, ty = FLOOR_Y - 60;
      const d = len2(ball.x - tx, ball.y - ty);
      if (d < 55) return { done: true, text: 'BULLSEYE! The ball hit the target.' };
      if (ball.y > FLOOR_Y + 40 || ball.x > YARD_W + 40) return { done: false, text: 'Missed the target. Rebuild the ramp and TEST again.' };
      return { done: false, text: 'Ball in flight…' };
    },
  },
};

// The TEST button drops a ball for the current challenge.
function launchTestBall(world, challengeId) {
  let ball;
  if (challengeId === 'bridge') {
    ball = spawnBall(170, FLOOR_Y - 60, 18, 'rubber');
    ball.vx = 300;
  } else if (challengeId === 'launch') {
    ball = spawnBall(120, FLOOR_Y - 260, 18, 'rubber');
    ball.vx = 120; ball.vy = 40;
  } else {
    ball = spawnBall(640, 120, 18, 'rubber');
  }
  worldAddBody(world, ball);
  return ball;
}

// --------------------------------------------------------------- demo scenes
// Each scene builds a busy yard on its own so screenshots show a game in
// motion, not an empty canvas. They run on top of a challenge's ground.
const DEMO_SCENES = {
  // A stepped two-beam bridge: the left beam rides 11 px higher than the
  // right one, so they overlap in x without interpenetrating, and the ball
  // steps down from one to the other. Both beams rest deep on their cliffs.
  bridge(world) {
    CHALLENGES.bridge.setup(world);
    const b1 = spawnBeam(560, FLOOR_Y - 6, 200, 0, 'wood');
    const b2 = spawnBeam(720, FLOOR_Y + 5, 200, 0, 'wood');
    worldAddBody(world, b1); worldAddBody(world, b2);
    spawnWeld(world, b1, 95, 5, b2, -95, 5);
    const ball = spawnBall(170, FLOOR_Y - 60, 18, 'rubber');
    ball.vx = 300;
    worldAddBody(world, ball);
    const stack = buildTower(world, 80, FLOOR_Y, 3, 'wood');
    void stack;
    return { testBall: ball };
  },

  // A tall tower just as a wrecking weight lands on it — mid-collapse.
  collapse(world) {
    CHALLENGES.free.setup(world);
    const tower = buildTower(world, 640, FLOOR_Y, 9, 'wood');
    // Lean the top two blocks so the collapse is already starting.
    tower[7].angle = 0.18; tower[8].angle = -0.22; tower[8].x += 12;
    const wreck = spawnWeight(640, 120, 30);
    wreck.vy = 60;
    worldAddBody(world, wreck);
    const beam1 = spawnBeam(400, FLOOR_Y - 60, 180, 0.35, 'steel');
    worldAddBody(world, beam1);
    const beam2 = spawnBeam(880, FLOOR_Y - 40, 160, -0.3, 'wood');
    worldAddBody(world, beam2);
    return { testBall: wreck };
  },

  // A wheeled car with a thruster flying off a ramp toward the target ring.
  vehicle(world) {
    CHALLENGES.launch.setup(world);
    const car = buildCar(world, 420, FLOOR_Y - 60);
    const thr = spawnThruster(420, FLOOR_Y - 120, 0);
    thr.thrustOn = true;
    worldAddBody(world, thr);
    spawnWeld(world, car.body, 0, -10, thr, 0, 18);
    car.body.vx = 320; car.w1.vx = 320; car.w2.vx = 320;
    car.body.vy = -140;
    const ball = spawnBall(760, FLOOR_Y - 220, 18, 'rubber');
    ball.vx = 260; ball.vy = -80;
    worldAddBody(world, ball);
    buildTower(world, 1000, FLOOR_Y, 3, 'foam');
    return { testBall: ball };
  },

  // A crane of beams and rope holding a weight over a stacked yard.
  freeplay(world) {
    CHALLENGES.free.setup(world);
    const post = spawnBlock(300, FLOOR_Y - 110, 30, 220, 'steel');
    worldAddBody(world, post);
    const arm = spawnBeam(420, FLOOR_Y - 200, 300, 0.08, 'wood');
    worldAddBody(world, arm);
    world.joints.push(makeJoint(post, arm, 0, -100, -120, 0, 'rod'));
    const load = spawnWeight(540, FLOOR_Y - 120, 26);
    worldAddBody(world, load);
    spawnRope(world, arm, 110, 0, load, 0, -20);
    buildTower(world, 800, FLOOR_Y, 5, 'wood');
    buildTower(world, 950, FLOOR_Y, 3, 'stone');
    const b1 = spawnBall(1120, FLOOR_Y - 18, 18, 'rubber');
    worldAddBody(world, b1);
    const car = buildCar(world, 150, FLOOR_Y - 28);
    return {};
  },
};

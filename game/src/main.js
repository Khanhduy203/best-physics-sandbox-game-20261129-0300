// main.js — wires the yard together: canvas + loop, toolbar UI, keyboard,
// challenges, the TEST button, URL scenes (?scene=bridge|collapse|vehicle|
// freeplay, ?challenge=bridge|tower|launch|free) and the debug hook the
// play-tests read (window.__game / #debug).
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const world = makeWorld();
const tools = makeToolState();
const particles = makeParticles();
const params = new URLSearchParams(location.search);

let challengeId = params.get('challenge') || 'free';
let challenge = CHALLENGES[challengeId] || CHALLENGES.free;
let state = { testBall: null, announced: false, lastCheck: 0, checkText: '' };
let paused = false;
let lastThudAt = 0;
let frames = 0, fpsAt = performance.now(), fps = 60;
const STEP = 1 / 60;
const errors = [];

window.addEventListener('error', (e) => { errors.push(String(e.message || e.error)); });

// ------------------------------------------------------------------ setup
function setChallenge(id, keepScene) {
  challengeId = CHALLENGES[id] ? id : 'free';
  challenge = CHALLENGES[challengeId];
  if (!keepScene) challenge.setup(world);
  state = { testBall: null, announced: false, lastCheck: 0, checkText: '' };
  document.getElementById('goalName').textContent = challenge.name;
  document.getElementById('goalText').textContent = challenge.goal;
  document.getElementById('challenge').value = challengeId;
  updateCounts();
}

function updateCounts() {
  const dyn = world.bodies.filter(b => !b.isStatic).length;
  document.getElementById('partCount').textContent = dyn;
  document.getElementById('jointCount').textContent = world.joints.length;
}

// ------------------------------------------------------------- toolbar UI
const toolsDiv = document.getElementById('tools');
for (const t of TOOLS) {
  const btn = document.createElement('button');
  btn.className = 'tool';
  btn.dataset.tool = t.id;
  btn.innerHTML = '<span>' + t.name + '</span><span class="key">' + t.key + '</span>';
  btn.addEventListener('click', () => selectTool(t.id));
  toolsDiv.appendChild(btn);
}

const matSelect = document.getElementById('material');
for (const [key, m] of Object.entries(MATERIALS)) {
  const opt = document.createElement('option');
  opt.value = key;
  opt.textContent = m.name + ' — ' + m.blurb;
  matSelect.appendChild(opt);
}
matSelect.value = tools.material;
matSelect.addEventListener('change', () => { tools.material = matSelect.value; });

function selectTool(id) {
  tools.tool = id;
  tools.ropeFirst = null; tools.weldFirst = null;
  for (const btn of toolsDiv.querySelectorAll('.tool')) {
    btn.classList.toggle('active', btn.dataset.tool === id);
  }
  document.getElementById('toolHint').textContent = toolById(id).hint;
}
selectTool('beam');

const challengeSelect = document.getElementById('challenge');
for (const c of Object.values(CHALLENGES)) {
  const opt = document.createElement('option');
  opt.value = c.id; opt.textContent = c.name;
  challengeSelect.appendChild(opt);
}
challengeSelect.addEventListener('change', () => setChallenge(challengeSelect.value));

document.getElementById('testBtn').addEventListener('click', runTest);
document.getElementById('clearBtn').addEventListener('click', () => {
  challenge.setup(world);
  state.testBall = null;
  updateCounts();
  playClick();
});
document.getElementById('pauseBtn').addEventListener('click', togglePause);
document.getElementById('muteBtn').addEventListener('click', (e) => {
  audioMuted = !audioMuted;
  e.target.textContent = audioMuted ? '🔇 Muted' : '🔊 Sound';
});

function togglePause() {
  paused = !paused;
  document.getElementById('pauseBtn').textContent = paused ? '▶ Resume' : '⏸ Pause';
}

function runTest() {
  if (state.testBall) worldRemoveBody(world, state.testBall);
  state.testBall = launchTestBall(world, challengeId);
  state.announced = false;
  playSnap();
  updateCounts();
}

// --------------------------------------------------------------- input
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) * (YARD_W / r.width),
    y: (e.clientY - r.top) * (YARD_H / r.height),
  };
}

canvas.addEventListener('mousedown', (e) => {
  ensureAudio();
  const p = canvasPos(e);
  tools.mouse.x = p.x; tools.mouse.y = p.y;
  toolMouseDown(world, tools, p.x, p.y);
});
canvas.addEventListener('mousemove', (e) => {
  const p = canvasPos(e);
  tools.mouse.x = p.x; tools.mouse.y = p.y;
  tools.hoverBody = pickBody(world, p.x, p.y);
});
canvas.addEventListener('mouseup', (e) => {
  const p = canvasPos(e);
  tools.mouse.x = p.x; tools.mouse.y = p.y;
  toolMouseUp(world, tools, p.x, p.y, (kind) => {
    if (kind === 'place') { playClick(); updateCounts(); }
    else if (kind === 'erase') { playSnap(); updateCounts(); }
    else if (kind === 'rope' || kind === 'weld') { playSnap(); updateCounts(); }
  });
});
canvas.addEventListener('mouseleave', () => { tools.mouse.down = false; tools.grabBody = null; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT')) return;
  const k = e.key.toLowerCase();
  const byKey = TOOLS.find(t => t.key === k);
  if (byKey) { selectTool(byKey.id); return; }
  if (k === 'r') { tools.angle += Math.PI / 12; playClick(); }
  else if (k === ' ') {
    e.preventDefault();
    for (const b of world.bodies) if (b.thrust > 0) b.thrustOn = true;
  } else if (k === 't') runTest();
  else if (k === 'c') document.getElementById('clearBtn').click();
  else if (k === 'p') togglePause();
  else if (k === 'm') document.getElementById('muteBtn').click();
});
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') for (const b of world.bodies) if (b.thrust > 0) b.thrustOn = false;
});

// ------------------------------------------------------------ scene setup
const scene = params.get('scene');
if (scene && DEMO_SCENES[scene]) {
  const sceneChallenge = scene === 'bridge' ? 'bridge' : scene === 'vehicle' ? 'launch' : 'free';
  setChallenge(sceneChallenge, true);
  const s = DEMO_SCENES[scene](world);
  state.testBall = s.testBall || null;
  updateCounts();
} else {
  setChallenge(challengeId);
  // A few starter parts so a fresh yard never looks empty.
  const starter = buildTower(world, 900, FLOOR_Y, 3, 'wood');
  void starter;
  updateCounts();
}

// Auto-fire thrusters in the vehicle scene so the shot shows flight.
if (scene === 'vehicle') {
  for (const b of world.bodies) if (b.thrust > 0) b.thrustOn = true;
}

// ?run=N pre-steps the world N fixed steps right after setup, so a scene
// opens already in motion (used by the screenshot links and for testing).
const runSteps = Math.min(600, Math.max(0, parseInt(params.get('run') || '0', 10) || 0));
for (let i = 0; i < runSteps; i++) {
  toolApplyGrab(world, tools, STEP);
  worldStep(world, STEP / 2);
  worldStep(world, STEP / 2);
  for (const imp of world.impacts) spawnImpact(particles, imp.x, imp.y, imp.strength);
  updateParticles(particles, STEP);
}

// ------------------------------------------------------------------- loop
let last = performance.now();
let acc = 0;
let lastElapsed = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const elapsed = Math.min(0.1, (now - last) / 1000);
  lastElapsed = elapsed;
  last = now;
  frames++;
  if (now - fpsAt >= 1000) {
    fps = Math.round(frames * 1000 / (now - fpsAt));
    frames = 0; fpsAt = now;
    document.getElementById('fps').textContent = fps;
  }
  if (!paused) {
    acc += elapsed;
    let n = 0;
    while (acc >= STEP && n < 5) {
      toolApplyGrab(world, tools, STEP);
      worldStep(world, STEP / 2);
      worldStep(world, STEP / 2);
      acc -= STEP;
      n++;
    }
    if (n === 5) acc = 0;
    updateParticles(particles, elapsed);
    // Impacts become dust and sound.
    for (const imp of world.impacts) {
      spawnImpact(particles, imp.x, imp.y, imp.strength);
      if (now - lastThudAt > 90 && imp.strength > 1200) {
        playThud(imp.strength);
        lastThudAt = now;
      }
    }
    // Challenge check, a few times a second.
    if (now - state.lastCheck > 300) {
      state.lastCheck = now;
      const res = challenge.check(world, state);
      state.checkText = res.text;
      document.getElementById('goalText').textContent =
        challenge.goal + (res.text ? ' — ' + res.text : '');
      const goalEl = document.getElementById('goalName');
      if (res.done && !state.announced) {
        state.announced = true;
        playSuccess();
        goalEl.innerHTML = challenge.name + ' <span class="ok">✓ DONE</span>';
      } else if (!res.done && state.announced) {
        state.announced = false;
        goalEl.textContent = challenge.name;
      }
      if (res.done && !res.text.startsWith('BRIDGE') && !res.text.startsWith('TOWER') && !res.text.startsWith('BULLSEYE')) {
        // keep the done banner
      }
      document.getElementById('stats').textContent =
        'Challenge: ' + challenge.name + ' · ' + (res.text || 'build something');
    }
  }
  renderWorld(ctx, world, tools, particles, challengeId, world.time);
  // Debug hook for play-tests: body count, contacts, fps, errors.
  const dbg = document.getElementById('debug');
  if (dbg && now - (frame._dbgAt || 0) > 500) {
    frame._dbgAt = now;
    dbg.textContent = JSON.stringify({
      bodies: world.bodies.length,
      dynamic: world.bodies.filter(b => !b.isStatic).length,
      joints: world.joints.length,
      contacts: world.stats.contacts,
      fps, errors,
      time: Math.round(world.time * 10) / 10,
      frames, lastElapsed: Math.round(lastElapsed * 1000) / 1000,
      rafNow: Math.round(now),
    });
  }
}

window.__game = { world, tools, particles, challengeId, errors };
requestAnimationFrame(frame);

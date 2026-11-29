// render.js — everything the player sees: sky, ground, bodies with
// material textures, joints, impact dust, thruster flames, the ghost preview
// of the part about to be placed, and the challenge markers.
'use strict';

function makeParticles() { return []; }

function spawnImpact(particles, x, y, strength) {
  const n = Math.min(14, 2 + Math.floor(strength / 400));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 30 + Math.random() * Math.min(220, strength / 8);
    particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      life: 0.5 + Math.random() * 0.4, age: 0,
      size: 2 + Math.random() * 4, color: '#cbb489', // dust tan
    });
  }
}

function updateParticles(particles, dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.age += dt;
    if (p.age >= p.life) { particles.splice(i, 1); continue; }
    p.vy += 500 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
}

// Deterministic speckles for a body: same body, same speckles every frame.
function hash01(seed) {
  let h = seed * 2654435761 % 4294967296;
  h ^= h >>> 15; h = (h * 2246822519) % 4294967296; h ^= h >>> 13;
  return ((h >>> 0) % 1000) / 1000;
}

function drawBackground(ctx, w, h) {
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#7ec3ee');
  sky.addColorStop(0.65, '#cfe9f7');
  sky.addColorStop(1, '#eef6da');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  // Sun and a few drifting clouds.
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(1120, 90, 42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (const [cx, cy, s] of [[220, 90, 1], [520, 140, 0.7], [860, 70, 0.85]]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, 70 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 40 * s, cy + 6, 46 * s, 16 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant hills.
  ctx.fillStyle = '#a8cf8e';
  ctx.beginPath();
  ctx.moveTo(0, 620);
  ctx.quadraticCurveTo(300, 540, 640, 610);
  ctx.quadraticCurveTo(950, 560, 1280, 615);
  ctx.lineTo(1280, 720); ctx.lineTo(0, 720);
  ctx.closePath(); ctx.fill();
}

function drawGroundBody(ctx, b) {
  const bb = bodyAABB(b);
  ctx.fillStyle = '#7a5a34';
  ctx.fillRect(bb.minX, bb.minY, bb.maxX - bb.minX, bb.maxY - bb.minY);
  ctx.fillStyle = '#5d9c46';
  ctx.fillRect(bb.minX, bb.minY, bb.maxX - bb.minX, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  for (let i = 0; i < Math.floor((bb.maxX - bb.minX) / 46); i++) {
    const x = bb.minX + 20 + i * 46;
    ctx.fillRect(x, bb.minY + 22, 5, 5);
  }
}

function drawBody(ctx, b, time) {
  const m = materialOf(b.material);
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.angle);
  if (b.shape === 'circle') {
    ctx.fillStyle = m.color;
    ctx.beginPath(); ctx.arc(0, 0, b.radius, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = m.dark; ctx.lineWidth = 2.5;
    ctx.stroke();
    if (b.label === 'wheel') {
      // Hub + spokes so rolling is visible.
      ctx.fillStyle = m.dark;
      ctx.beginPath(); ctx.arc(0, 0, b.radius * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = m.light; ctx.lineWidth = 3;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * b.radius * 0.32, Math.sin(a) * b.radius * 0.32);
        ctx.lineTo(Math.cos(a) * b.radius * 0.9, Math.sin(a) * b.radius * 0.9);
        ctx.stroke();
      }
    } else if (b.label === 'weight') {
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(-b.radius * 0.3, -b.radius * 0.35, b.radius * 0.35, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('25t', 0, 1);
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.arc(-b.radius * 0.3, -b.radius * 0.35, b.radius * 0.3, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    const wv = b.verts;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const v of wv) {
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
    }
    const w = maxX - minX, h = maxY - minY;
    ctx.fillStyle = m.color;
    ctx.beginPath();
    ctx.moveTo(wv[0].x, wv[0].y);
    for (let i = 1; i < wv.length; i++) ctx.lineTo(wv[i].x, wv[i].y);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = m.dark; ctx.lineWidth = 2; ctx.stroke();
    // Material texture, drawn in local space.
    ctx.save();
    ctx.clip();
    if (m.texture === 'grain') {
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const yy = minY + ((i + 1) * h) / 4;
        ctx.beginPath(); ctx.moveTo(minX + 4, yy); ctx.lineTo(maxX - 4, yy + (i % 2 ? 2 : -2)); ctx.stroke();
      }
    } else if (m.texture === 'rivets') {
      ctx.fillStyle = m.light;
      for (const [rx, ry] of [[minX + 8, minY + 8], [maxX - 8, minY + 8], [minX + 8, maxY - 8], [maxX - 8, maxY - 8]]) {
        ctx.beginPath(); ctx.arc(rx, ry, 3, 0, Math.PI * 2); ctx.fill();
      }
    } else if (m.texture === 'dots') {
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      const cols = Math.max(2, Math.floor(w / 22)), rows = Math.max(2, Math.floor(h / 22));
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        ctx.beginPath();
        ctx.arc(minX + 11 + i * 22, minY + 11 + j * 22, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (m.texture === 'speckle') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      for (let i = 0; i < 10; i++) {
        const sx = minX + hash01(b.id * 31 + i) * w;
        const sy = minY + hash01(b.id * 17 + i * 3) * h;
        ctx.beginPath(); ctx.arc(sx, sy, 2, 0, Math.PI * 2); ctx.fill();
      }
    } else if (m.texture === 'shine') {
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.moveTo(minX + w * 0.2, minY); ctx.lineTo(minX + w * 0.45, minY);
      ctx.lineTo(minX + w * 0.25, maxY); ctx.lineTo(minX, maxY);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
    if (b.label === 'thruster') {
      // Nozzle at the bottom (local +Y is the exhaust side).
      ctx.fillStyle = '#2c2f36';
      ctx.fillRect(-10, h / 2 - 4, 20, 8);
      if (b.thrustOn) {
        const flick = 26 + Math.sin(time * 40 + b.id) * 8;
        const grad = ctx.createLinearGradient(0, h / 2, 0, h / 2 + flick + 22);
        grad.addColorStop(0, '#ffd23e'); grad.addColorStop(0.6, '#ff7a1a'); grad.addColorStop(1, 'rgba(255,60,20,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-11, h / 2 + 4);
        ctx.lineTo(11, h / 2 + 4);
        ctx.lineTo(0, h / 2 + flick + 22);
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('THR', 0, -2);
    }
  }
  ctx.restore();
}

function drawJoints(ctx, world) {
  for (const j of world.joints) {
    if (j.broken) continue;
    const pa = worldPoint(j.a, j.ax, j.ay), pb = worldPoint(j.b, j.bx, j.by);
    if (j.type === 'rope') {
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2 + 14;
      ctx.strokeStyle = '#6b4a1f'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.quadraticCurveTo(mx, my, pb.x, pb.y); ctx.stroke();
    } else {
      ctx.strokeStyle = '#3a3f47'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      ctx.fillStyle = '#c9a227';
      ctx.beginPath(); ctx.arc(pa.x, pa.y, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(pb.x, pb.y, 4, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawParticles(ctx, particles) {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.age / p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGhost(ctx, tools, world) {
  if (!tools.mouse.down && tools.tool !== 'beam') {
    // Idle ghost: a faint outline of the part that would drop on click.
    const m = materialOf(tools.material);
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = m.color;
    ctx.strokeStyle = m.dark; ctx.lineWidth = 2;
    const { x, y } = tools.mouse;
    if (tools.tool === 'block') { ctx.fillRect(x - 32, y - 32, 64, 64); ctx.strokeRect(x - 32, y - 32, 64, 64); }
    else if (tools.tool === 'wheel' || tools.tool === 'ball' || tools.tool === 'weight') {
      ctx.beginPath(); ctx.arc(x, y, PART_SIZES[tools.tool], 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else if (tools.tool === 'thruster') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(tools.angle);
      ctx.fillRect(-17, -22, 34, 44); ctx.strokeRect(-17, -22, 34, 44); ctx.restore();
    }
    ctx.restore();
    return;
  }
  if (tools.tool === 'beam' && tools.mouse.down) {
    const sx = tools.mouse.startX, sy = tools.mouse.startY;
    const { x, y } = tools.mouse;
    const len = Math.max(40, Math.min(320, len2(x - sx, y - sy)));
    const ang = Math.atan2(y - sy, x - sx);
    ctx.save();
    ctx.translate((sx + x) / 2, (sy + y) / 2);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = materialOf(tools.material).color;
    ctx.fillRect(-len / 2, -7, len, 14);
    ctx.strokeStyle = materialOf(tools.material).dark; ctx.lineWidth = 2;
    ctx.strokeRect(-len / 2, -7, len, 14);
    ctx.restore();
    ctx.fillStyle = '#222';
    ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(Math.round(len) + ' px', x + 12, y - 10);
  }
}

function drawChallengeMarkers(ctx, challengeId, time) {
  if (challengeId === 'tower') {
    const y = FLOOR_Y - 420;
    ctx.save();
    ctx.strokeStyle = 'rgba(220,40,40,0.9)'; ctx.lineWidth = 3;
    ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.moveTo(480, y); ctx.lineTo(800, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#dc2828';
    ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('TARGET HEIGHT', 486, y - 8);
    ctx.restore();
  }
  if (challengeId === 'launch') {
    const tx = 1120, ty = FLOOR_Y - 60;
    const pulse = 46 + Math.sin(time * 3) * 6;
    ctx.save();
    ctx.strokeStyle = '#ff5a1f'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(tx, ty, pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,90,31,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tx, ty, pulse + 12, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ff5a1f';
    ctx.beginPath(); ctx.arc(tx, ty, 8, 0, Math.PI * 2); ctx.fill();
    ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('TARGET', tx, ty - pulse - 10);
    ctx.restore();
  }
}

function renderWorld(ctx, world, tools, particles, challengeId, time) {
  drawBackground(ctx, YARD_W, YARD_H);
  drawChallengeMarkers(ctx, challengeId, time);
  for (const b of world.bodies) {
    if (b.isStatic) drawGroundBody(ctx, b);
  }
  drawJoints(ctx, world);
  for (const b of world.bodies) {
    if (!b.isStatic) drawBody(ctx, b, time);
  }
  drawParticles(ctx, particles);
  drawGhost(ctx, tools, world);
}

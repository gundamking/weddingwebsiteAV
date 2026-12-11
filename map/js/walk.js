// First-person step on the diorama. Yaw 0 faces -Z. No Three.js.

const NO_LOOK = [
  'dock',
  'panel',
  'passport',
  'complete',
  'info',
  'lang-picker',
  'header-tools',
  'zoom-tools',
  'walk-stick',
  'walk-btn',
  'walk-arrows',
  'walk-forward',
  'walk-back',
  'walk-locate',
  'locate-btn',
  'locate-note',
  'locate-mini',
  'sheet',
  'photo-lightbox',
];

function moveSpeed({ throttle, faster, edge }) {
  const t = Math.min(1, Math.max(0, throttle));
  if (t === 0) return 0;
  if (faster || edge) return 16;
  return 9 * t;
}

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const crosses = (zi > z) !== (zj > z);
    if (crosses && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function hitsBuilding(x, z, building, margin) {
  const rot = ((building.rot || 0) * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const dx = x - building.x;
  const dz = z - building.z;
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  return Math.abs(lx) < building.w / 2 + margin && Math.abs(lz) < building.d / 2 + margin;
}

function blocked(x, z, buildings, waters, margin) {
  for (const building of buildings || []) {
    if (hitsBuilding(x, z, building, margin)) return true;
  }
  for (const water of waters || []) {
    if (water && water.length >= 3 && pointInPoly(x, z, water)) return true;
  }
  return false;
}

function axis(n) {
  return Math.abs(n) < 1e-9 ? 0 : n;
}

function stepWalk({ x, z, yaw, moveX, moveZ, dt, speed, buildings, waters, margin }) {
  const len = Math.hypot(moveX, moveZ);
  if (!(len > 0)) return { x, z };
  const dist = speed * dt;
  const right = moveX / len;
  const forward = moveZ / len;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // cos(PI/2) and sin(PI) are ~1e-16, not 0. A cardinal step stays on its axis.
  const dx = axis((right * cos + forward * sin) * dist);
  const dz = axis((right * sin - forward * cos) * dist);
  const tries = [
    [x + dx, z + dz],
    [x + dx, z],
    [x, z + dz],
  ];
  for (const [nx, nz] of tries) {
    if (!blocked(nx, nz, buildings, waters, margin)) return { x: nx, z: nz };
  }
  return { x, z };
}

function glideStep({ x, z, tx, tz, yaw, dt, speed, buildings, waters, margin }) {
  const slices = Math.max(1, Math.ceil((speed * dt) / 1.5));
  const sliceDt = dt / slices;
  let cx = x;
  let cz = z;
  let done = false;
  for (let i = 0; i < slices && !done; i++) {
    const dx = tx - cx;
    const dz = tz - cz;
    const dist = Math.hypot(dx, dz);
    if (!(dist > 0.4)) { done = true; break; }
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const forward = dx * sin - dz * cos;
    const right = dx * cos + dz * sin;
    const len = Math.hypot(forward, right) || 1;
    const next = stepWalk({
      x: cx, z: cz, yaw,
      moveX: right / len,
      moveZ: forward / len,
      dt: sliceDt,
      speed: Math.min(speed, dist / Math.max(sliceDt, 0.001)),
      buildings, waters, margin,
    });
    if (Math.hypot(next.x - cx, next.z - cz) < 0.05) done = true;
    cx = next.x;
    cz = next.z;
    if (Math.hypot(tx - cx, tz - cz) < 0.45) done = true;
  }
  return { x: cx, z: cz, done };
}

function allowsLook(ancestorIds) {
  const blockedIds = new Set(NO_LOOK);
  return !(ancestorIds || []).some((id) => blockedIds.has(id));
}

function pointOutsideBuilding(x, z, building, margin) {
  const rot = ((building.rot || 0) * Math.PI) / 180;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const dx = x - building.x;
  const dz = z - building.z;
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  const hx = building.w / 2 + margin;
  const hz = building.d / 2 + margin;
  if (!(Math.abs(lx) < hx && Math.abs(lz) < hz)) return null;
  const distL = lx + hx;
  const distR = hx - lx;
  const distD = lz + hz;
  const distU = hz - lz;
  const nearest = Math.min(distL, distR, distD, distU);
  let clx = lx;
  let clz = lz;
  const eps = 0.05;
  if (nearest === distL) clx = -hx - eps;
  else if (nearest === distR) clx = hx + eps;
  else if (nearest === distD) clz = -hz - eps;
  else clz = hz + eps;
  return {
    x: building.x + clx * cos - clz * sin,
    z: building.z + clx * sin + clz * cos,
  };
}

function nearestClearLand(x, z, buildings, waters, margin) {
  let best = null;
  let bestDist = Infinity;
  const offer = (px, pz) => {
    if (blocked(px, pz, buildings, waters, margin)) return;
    const dist = Math.hypot(px - x, pz - z);
    if (!(dist < bestDist)) return;
    bestDist = dist;
    best = { x: px, z: pz };
  };
  for (const building of buildings || []) {
    const out = pointOutsideBuilding(x, z, building, margin);
    if (out) offer(out.x, out.z);
  }
  const gap = 1;
  for (const water of waters || []) {
    if (!water || water.length < 3 || !pointInPoly(x, z, water)) continue;
    for (let i = 0, j = water.length - 1; i < water.length; j = i++) {
      const ax = water[j][0];
      const az = water[j][1];
      const bx = water[i][0];
      const bz = water[i][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (!(len > 0)) continue;
      let nx = -dz / len;
      let nz = dx / len;
      const midX = (ax + bx) / 2;
      const midZ = (az + bz) / 2;
      if (pointInPoly(midX + nx * gap, midZ + nz * gap, water)) {
        nx = -nx;
        nz = -nz;
      }
      const t0 = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (len * len)));
      const steps = Math.ceil(len);
      for (let step = 0; step <= steps; step++) {
        const dirs = step === 0 ? [0] : [-1, 1];
        for (const dir of dirs) {
          const t = t0 + (dir * step) / len;
          if (t < 0 || t > 1) continue;
          const sx = ax + dx * t;
          const sz = az + dz * t;
          const shoreDist = Math.hypot(sx - x, sz - z);
          if (shoreDist >= bestDist) continue;
          for (let out = gap; out <= gap + 64; out += 1) {
            const px = sx + nx * out;
            const pz = sz + nz * out;
            if (!blocked(px, pz, buildings, waters, margin)) {
              offer(px, pz);
              break;
            }
          }
        }
      }
    }
  }
  return best;
}

function placeWalker({ x, z, yaw, areas, gate, buildings, waters }) {
  let cx = x;
  let cz = z;
  let best = Infinity;
  let area = null;
  for (const candidate of areas || []) {
    const dist = Math.hypot(candidate.x - x, candidate.z - z);
    if (dist <= 40 && dist < best) {
      best = dist;
      area = candidate;
    }
  }
  if (area) {
    const dx = gate.x - area.x;
    const dz = gate.z - area.z;
    const len = Math.hypot(dx, dz);
    if (len > 0) {
      cx = area.x + (dx / len) * 18;
      cz = area.z + (dz / len) * 18;
    } else {
      cx = area.x;
      cz = area.z;
    }
  }
  const margin = 0.8;
  if (blocked(cx, cz, buildings, waters, margin)) {
    for (let radius = 4; radius <= 48; radius += 4) {
      let clear = null;
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const px = cx + Math.cos(angle) * radius;
        const pz = cz + Math.sin(angle) * radius;
        if (!blocked(px, pz, buildings, waters, margin)) {
          clear = { x: px, z: pz };
          break;
        }
      }
      if (clear) return { x: clear.x, z: clear.z, yaw };
    }
    const land = nearestClearLand(cx, cz, buildings, waters, margin);
    if (land) return { x: land.x, z: land.z, yaw };
  }
  return { x: cx, z: cz, yaw };
}

// Horizontal reach of a canopy box, in the same units as the terrain.
function canopyReach(kind, size) {
  const sz = size || 1;
  if (kind === 3) return 5.5;
  const rad = (kind === 0 ? 4.2 : kind === 1 ? 4.6 : 2.8) * sz;
  const half = kind === 1 ? 1 : kind === 0 ? 0.85 : 0.65;
  return rad * half;
}

function skyClear(x, z, trees, gap) {
  const need = gap;
  for (const tree of trees || []) {
    const reach = canopyReach(tree[2], tree[3]) + need;
    const dx = tree[0] - x;
    const dz = tree[1] - z;
    if (dx * dx + dz * dz < reach * reach) return false;
  }
  return true;
}

function snapWalkable({ x, z, buildings, waters, margin }) {
  const pad = margin == null ? 0.8 : margin;
  if (!blocked(x, z, buildings, waters, pad)) return { x, z };
  for (let radius = 2; radius <= 48; radius += 2) {
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const px = x + Math.cos(angle) * radius;
      const pz = z + Math.sin(angle) * radius;
      if (!blocked(px, pz, buildings, waters, pad)) return { x: px, z: pz };
    }
  }
  return nearestClearLand(x, z, buildings, waters, pad) || { x, z };
}

// An open patch near the venue center, looking slightly down at the nearest setup.
function openSpawn({ x, z, trees, buildings, waters, setups, clearance }) {
  const gap = clearance == null ? 14 : clearance;
  const margin = 0.8;
  let spot = null;
  for (let ring = 0; ring <= 36 && !spot; ring++) {
    const steps = ring === 0 ? 1 : ring * 8;
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const px = x + Math.cos(angle) * ring * 4;
      const pz = z + Math.sin(angle) * ring * 4;
      if (blocked(px, pz, buildings, waters, margin)) continue;
      if (!skyClear(px, pz, trees, gap)) continue;
      spot = { x: px, z: pz };
      break;
    }
  }
  if (!spot) spot = { x, z };
  let yaw = 0;
  let best = Infinity;
  let aimAt = null;
  for (const setup of setups || []) {
    const dist = Math.hypot(setup.x - spot.x, setup.z - spot.z);
    if (dist > 1 && dist < best) {
      best = dist;
      aimAt = setup;
    }
  }
  if (aimAt) yaw = Math.atan2(aimAt.x - spot.x, -(aimAt.z - spot.z));
  return { x: spot.x, z: spot.z, yaw, pitch: -0.16 };
}

const SETUP_KIND = {
  mehendi: 'seating',
  haldi: 'cushions',
  sangeet: 'stage',
  baraat: 'arch',
  pheras: 'mandap',
  reception: 'tables',
};

function layoutSetups(events, areas, buildings) {
  return (events || []).map((event) => {
    const area = (areas || []).find((candidate) => candidate.name === event.area);
    let x = area ? area.x : 0;
    let z = area ? area.z : 0;
    if (event.id === 'mehendi') x -= 22;
    if (event.id === 'pheras') x += 22;
    for (let step = 0; step < 20 && blocked(x, z, buildings, [], 0.8); step++) x += 2;
    return { id: event.id, kind: SETUP_KIND[event.id], x, z };
  });
}

function visitGate({ x, z, setups, latched }) {
  const next = { ...(latched || {}) };
  let openId = null;
  let best = Infinity;
  for (const setup of setups || []) {
    const dist = Math.hypot(setup.x - x, setup.z - z);
    if (dist > 22) delete next[setup.id];
    if (dist <= 14 && !(latched && latched[setup.id]) && dist < best) {
      best = dist;
      openId = setup.id;
    }
  }
  if (openId) next[openId] = true;
  return { openId, latched: next };
}

const FLY_CONTROLS = new Set([
  'map',
  'there',
  'schedule',
  'stamp',
  'room',
  'essential',
  'reset',
  'view',
]);

const GUIDE_CONTROLS = new Set(['there', 'schedule', 'stamp', 'room', 'essential']);

function onPlaceControl(walking, action) {
  if (GUIDE_CONTROLS.has(action)) return ['guide'];
  if (!FLY_CONTROLS.has(action)) return ['stay'];
  return walking ? ['exit-walk', 'fly'] : ['fly'];
}

function guideSpeed(pace) {
  return pace === 'fast' ? 14 : 4.5;
}

function planRoute({ x, z, tx, tz, buildings, waters, margin, half = 360, step = 8 }) {
  const n = Math.max(2, Math.ceil((half * 2) / step));
  const world = (ix, iz) => ({ x: -half + ix * step, z: -half + iz * step });
  const cell = (px, pz) => ({
    ix: Math.max(0, Math.min(n - 1, Math.round((px + half) / step))),
    iz: Math.max(0, Math.min(n - 1, Math.round((pz + half) / step))),
  });
  const openCell = (ix, iz) => {
    if (ix < 0 || iz < 0 || ix >= n || iz >= n) return false;
    const p = world(ix, iz);
    return !blocked(p.x, p.z, buildings, waters, margin);
  };
  const nearest = (ix, iz) => {
    if (openCell(ix, iz)) return { ix, iz };
    for (let radius = 1; radius < n; radius++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
          if (openCell(ix + dx, iz + dz)) return { ix: ix + dx, iz: iz + dz };
        }
      }
    }
    return null;
  };
  const from = cell(x, z);
  const to = cell(tx, tz);
  const start = nearest(from.ix, from.iz);
  const goal = nearest(to.ix, to.iz);
  if (!start || !goal) return [{ x, z }, { x: tx, z: tz }];
  const key = (ix, iz) => ix + n * iz;
  const startKey = key(start.ix, start.iz);
  const goalKey = key(goal.ix, goal.iz);
  if (startKey === goalKey) return [{ x, z }, world(goal.ix, goal.iz)];
  const open = [startKey];
  const gScore = new Map([[startKey, 0]]);
  const came = new Map();
  const heuristic = (ix, iz) => Math.hypot(ix - goal.ix, iz - goal.iz);
  const fScore = new Map([[startKey, heuristic(start.ix, start.iz)]]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  let found = false;
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) {
      if ((fScore.get(open[i]) ?? Infinity) < (fScore.get(open[best]) ?? Infinity)) best = i;
    }
    const current = open.splice(best, 1)[0];
    if (current === goalKey) { found = true; break; }
    const ix = current % n;
    const iz = (current - ix) / n;
    for (const [dx, dz] of dirs) {
      const nx = ix + dx;
      const nz = iz + dz;
      if (!openCell(nx, nz)) continue;
      if (dx !== 0 && dz !== 0 && (!openCell(ix + dx, iz) || !openCell(ix, iz + dz))) continue;
      const nextKey = key(nx, nz);
      const cost = gScore.get(current) + Math.hypot(dx, dz);
      if (cost >= (gScore.get(nextKey) ?? Infinity)) continue;
      came.set(nextKey, current);
      gScore.set(nextKey, cost);
      fScore.set(nextKey, cost + heuristic(nx, nz));
      if (!open.includes(nextKey)) open.push(nextKey);
    }
  }
  if (!found) return [{ x, z }, world(goal.ix, goal.iz)];
  const points = [{ x, z }];
  const chain = [];
  let cursor = goalKey;
  chain.push(cursor);
  while (cursor !== startKey) {
    cursor = came.get(cursor);
    if (cursor === undefined) break;
    chain.push(cursor);
  }
  chain.reverse();
  for (const cellKey of chain) {
    const ix = cellKey % n;
    const iz = (cellKey - ix) / n;
    points.push(world(ix, iz));
  }
  return points;
}

function nudgeFlag(x, z, setups) {
  let nx = x;
  for (let step = 0; step < 4; step++) {
    const crowded = (setups || []).some((setup) => Math.hypot(setup.x - nx, setup.z - z) <= 6);
    if (!crowded) break;
    nx += 8;
  }
  return { x: nx, z };
}

export {
  moveSpeed,
  stepWalk,
  glideStep,
  allowsLook,
  placeWalker,
  openSpawn,
  snapWalkable,
  NO_LOOK,
  SETUP_KIND,
  layoutSetups,
  visitGate,
  nudgeFlag,
  onPlaceControl,
  guideSpeed,
  planRoute,
};

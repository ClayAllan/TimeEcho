import {
  FIXED_DT,
  PLAYER_RADIUS,
  PLAYER_SPEED,
  SHIELD_DISTANCE,
  TILE_SIZE,
} from './types.ts';
import type {
  ActorState,
  ChannelId,
  Direction,
  DoorRuntime,
  EchoRecord,
  EchoSpan,
  InputFrame,
  LaserDef,
  LaserRuntime,
  LevelDef,
  PlateRuntime,
  SimState,
  TileKind,
  Vec2,
} from './types.ts';

export const SHIELD_DOME_RADIUS = 19;
export const SHIELD_DOME_OFFSET = 16; // Center in front of actor so it covers adjacent beam lanes too
const HIT_ACTOR_RADIUS = 10; // Slight grazing forgiveness for lethal lasers
const PICKUP_RADIUS = 28;
const RELAY_RADIUS = 32;
const PORTAL_RADIUS = 22;
const PORTAL_EXIT_RADIUS = 30;
const PORTAL_COOLDOWN_SEC = 0.2;
const EXIT_RADIUS = 24;
const LATCH_REARM_SEC = 0.45;
const DIVERGENCE_DIST_PX = 32;
const DIVERGENCE_LIMIT_SEC = 0.55;

export function dirToVec(dir: Direction): Vec2 {
  switch (dir) {
    case 'right':
      return { x: 1, y: 0 };
    case 'left':
      return { x: -1, y: 0 };
    case 'up':
      return { x: 0, y: -1 };
    case 'down':
      return { x: 0, y: 1 };
  }
}

export function tileCenter(gx: number, gy: number): Vec2 {
  return {
    x: (gx + 0.5) * TILE_SIZE,
    y: (gy + 0.5) * TILE_SIZE,
  };
}

export function getTileKind(level: LevelDef, gx: number, gy: number): TileKind {
  if (gy < 0 || gy >= level.grid.length) return 'wall';
  const row = level.grid[gy];
  if (gx < 0 || gx >= row.length) return 'wall';
  const ch = row[gx];
  if (ch === '#') return 'wall';
  if (ch === '=') return 'grate';
  return 'floor';
}

export function getShieldCenter(actor: ActorState): Vec2 {
  // Keep SHIELD_DISTANCE imported/consistent visually
  const offset = SHIELD_DOME_OFFSET || SHIELD_DISTANCE * 0.72;
  return {
    x: actor.x + actor.facingX * offset,
    y: actor.y + actor.facingY * offset,
  };
}

function makeActor(id: string, isEcho: boolean, echoIndex: number, colorIndex: number, spawn: Vec2): ActorState {
  return {
    id,
    isEcho,
    echoIndex,
    colorIndex,
    x: spawn.x,
    y: spawn.y,
    vx: 0,
    vy: 0,
    facingX: 1,
    facingY: 0,
    shieldActive: false,
    shieldBlend: 0,
    alive: true,
    heldCoreIds: [],
    active: true,
    divergenceTimer: 0,
    divergenceTarget: null,
    blockingLaser: false,
    squash: 0,
    trail: [{ x: spawn.x, y: spawn.y }],
  };
}

function computeLaserEmission(def: LaserDef, tick: number, channels: Record<ChannelId, boolean>): {
  state: 'off' | 'charging' | 'on';
  chargeProgress: number;
} {
  // Check channel gating first
  if (def.channel) {
    const chOn = channels[def.channel];
    const enabled = def.invertControl ? chOn : !chOn;
    if (!enabled) {
      return { state: 'off', chargeProgress: 0 };
    }
  }

  if (!def.pulse) {
    return { state: 'on', chargeProgress: 1 };
  }

  const offSec = Math.max(0.2, def.pulse.offSec);
  const onSec = Math.max(0.2, def.pulse.onSec);
  const period = offSec + onSec;
  const offset = def.pulse.phaseOffsetSec ?? 0;
  const t = (((tick * FIXED_DT + offset) % period) + period) % period;

  if (t >= offSec) {
    return { state: 'on', chargeProgress: 1 };
  }
  const chargeWindow = Math.min(0.85, offSec * 0.5);
  const timeToOn = offSec - t;
  if (timeToOn <= chargeWindow) {
    return { state: 'charging', chargeProgress: 1 - timeToOn / chargeWindow };
  }
  return { state: 'off', chargeProgress: 0 };
}

function isDoorOpen(def: DoorRuntime['def'], tick: number, channels: Record<ChannelId, boolean>): {
  open: boolean;
  timeRemaining?: number;
} {
  if (def.sealAtSec !== undefined) {
    const remaining = def.sealAtSec - tick * FIXED_DT;
    if (remaining <= 0) {
      return { open: false, timeRemaining: 0 };
    }
    if (def.channels.length === 0) {
      return { open: true, timeRemaining: remaining };
    }
    const satisfied = def.channels.every((c) => channels[c]);
    return { open: def.inverted ? !satisfied : satisfied, timeRemaining: remaining };
  }
  const satisfied = def.channels.length === 0 ? true : def.channels.every((c) => channels[c]);
  return { open: def.inverted ? !satisfied : satisfied };
}

export function createSimState(level: LevelDef, echoRecords: EchoRecord[] = []): SimState {
  const heightTiles = level.grid.length;
  const widthTiles = level.grid.reduce((m, r) => Math.max(m, r.length), 0);
  const spawn = tileCenter(level.spawn.gx, level.spawn.gy);

  const plates: PlateRuntime[] = level.plates.map((def) => ({
    def,
    pressed: false,
    latchOn: false,
    pressCooldown: 0,
    justToggled: false,
    glow: 0,
  }));

  const doors: DoorRuntime[] = level.doors.map((def) => {
    const init = isDoorOpen(def, 0, { A: false, B: false, C: false });
    return {
      def,
      isOpen: init.open,
      openBlend: init.open ? 1 : 0,
      timeRemaining: init.timeRemaining,
    };
  });

  const lasers: LaserRuntime[] = level.lasers.map((def) => {
    const origin = tileCenter(def.gx, def.gy);
    const dv = dirToVec(def.dir);
    return {
      def,
      state: 'off',
      chargeProgress: 0,
      originX: origin.x + dv.x * (TILE_SIZE * 0.4),
      originY: origin.y + dv.y * (TILE_SIZE * 0.4),
      endX: origin.x,
      endY: origin.y,
      hitKind: 'none',
      hitActorId: null,
      hitNormalX: -dv.x,
      hitNormalY: -dv.y,
    };
  });

  const cores = level.cores.map((def) => {
    const p = tileCenter(def.gx, def.gy);
    return {
      def,
      x: p.x,
      y: p.y,
      holderId: null,
      collected: false,
      pulsePhase: 0,
    };
  });

  const echoes = echoRecords.map((rec, idx) => makeActor(`echo-${rec.id}`, true, idx, rec.colorIndex, spawn));
  const player = makeActor('player', false, -1, -1, spawn);

  const prevPlatePressed: Record<string, boolean> = {};
  for (const p of plates) prevPlatePressed[p.def.id] = false;
  const prevDoorOpen: Record<string, boolean> = {};
  for (const d of doors) prevDoorOpen[d.def.id] = d.isOpen;
  const prevLaserState: Record<string, 'off' | 'charging' | 'on'> = {};
  for (const l of lasers) prevLaserState[l.def.id] = 'off';

  const state: SimState = {
    level,
    widthTiles,
    heightTiles,
    widthPx: widthTiles * TILE_SIZE,
    heightPx: heightTiles * TILE_SIZE,
    tick: 0,
    maxTicks: Math.round(level.maxDurationSec / FIXED_DT),
    channels: { A: false, B: false, C: false },
    player,
    echoes,
    echoRecords: echoRecords.map((r) => ({ ...r })),
    doors,
    plates,
    lasers,
    cores,
    currentRecording: [],
    currentPositions: [{ x: spawn.x, y: spawn.y }],
    currentShields: [false],
    currentMarkers: [],
    exitOpen: false,
    status: 'playing',
    paradox: null,
    killReason: null,
    events: [],
    prevPlatePressed,
    prevDoorOpen,
    prevLaserState,
    prevShield: {},
    relayCooldown: 0,
    portalCooldowns: {},
    portalLockIds: {},
    lastEchoPositions: echoRecords.map((r) => r.recordedPositions),
    exitPulse: 0,
  };

  // Compute initial laser beams cleanly for frame 0 display
  updateLasers(state, false);
  for (const l of state.lasers) {
    state.prevLaserState[l.def.id] = l.state;
  }

  return state;
}

function resolveCircleAABB(
  actor: ActorState,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  radius: number,
): boolean {
  const closestX = Math.max(minX, Math.min(actor.x, maxX));
  const closestY = Math.max(minY, Math.min(actor.y, maxY));
  const dx = actor.x - closestX;
  const dy = actor.y - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= radius * radius) return false;

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    actor.x += (dx / dist) * push;
    actor.y += (dy / dist) * push;
  } else {
    // Center is inside box; push out along shortest axis
    const left = actor.x - minX;
    const right = maxX - actor.x;
    const top = actor.y - minY;
    const bottom = maxY - actor.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) actor.x = minX - radius;
    else if (m === right) actor.x = maxX + radius;
    else if (m === top) actor.y = minY - radius;
    else actor.y = maxY + radius;
  }
  return true;
}

function isPointInsideClosedDoor(x: number, y: number, doors: DoorRuntime[], pad = 0): boolean {
  for (const d of doors) {
    if (d.isOpen) continue;
    const minX = d.def.gx * TILE_SIZE + pad;
    const minY = d.def.gy * TILE_SIZE + pad;
    const maxX = (d.def.gx + 1) * TILE_SIZE - pad;
    const maxY = (d.def.gy + 1) * TILE_SIZE - pad;
    if (x >= minX && x <= maxX && y >= minY && y <= maxY) return true;
  }
  return false;
}

function isSegmentBlockedByClosedDoor(ax: number, ay: number, bx: number, by: number, doors: DoorRuntime[]): boolean {
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = ax + (bx - ax) * t;
    const sy = ay + (by - ay) * t;
    if (isPointInsideClosedDoor(sx, sy, doors, 2)) return true;
  }
  return false;
}

function moveActor(actor: ActorState, input: InputFrame, state: SimState): boolean {
  const { level, doors } = state;
  let ix = input.ix;
  let iy = input.iy;
  const hasDir = ix !== 0 || iy !== 0;

  if (hasDir) {
    const len = Math.hypot(ix, iy);
    actor.facingX = ix / len;
    actor.facingY = iy / len;
  }

  // Cannot shield while carrying a Core (keeps core rules clean and prevents drops)
  const wantShield = input.shield && actor.heldCoreIds.length === 0;
  actor.shieldActive = wantShield;
  actor.shieldBlend += ((wantShield ? 1 : 0) - actor.shieldBlend) * 0.35;

  if (wantShield) {
    actor.vx = 0;
    actor.vy = 0;
  } else if (hasDir) {
    const len = Math.hypot(ix, iy);
    actor.vx = (ix / len) * PLAYER_SPEED;
    actor.vy = (iy / len) * PLAYER_SPEED;
  } else {
    actor.vx = 0;
    actor.vy = 0;
  }

  const targetX = actor.x + actor.vx * FIXED_DT;
  const targetY = actor.y + actor.vy * FIXED_DT;
  actor.x = targetX;
  actor.y = targetY;

  let hitClosedDoor = false;
  const minGx = Math.max(0, Math.floor((actor.x - PLAYER_RADIUS) / TILE_SIZE) - 1);
  const maxGx = Math.min(state.widthTiles - 1, Math.floor((actor.x + PLAYER_RADIUS) / TILE_SIZE) + 1);
  const minGy = Math.max(0, Math.floor((actor.y - PLAYER_RADIUS) / TILE_SIZE) - 1);
  const maxGy = Math.min(state.heightTiles - 1, Math.floor((actor.y + PLAYER_RADIUS) / TILE_SIZE) + 1);

  for (let pass = 0; pass < 2; pass++) {
    for (let gy = minGy; gy <= maxGy; gy++) {
      for (let gx = minGx; gx <= maxGx; gx++) {
        const tile = getTileKind(level, gx, gy);
        if (tile === 'wall' || tile === 'grate') {
          resolveCircleAABB(
            actor,
            gx * TILE_SIZE,
            gy * TILE_SIZE,
            (gx + 1) * TILE_SIZE,
            (gy + 1) * TILE_SIZE,
            PLAYER_RADIUS,
          );
        }
      }
    }
    for (const d of doors) {
      if (d.isOpen) continue;
      if (
        resolveCircleAABB(
          actor,
          d.def.gx * TILE_SIZE,
          d.def.gy * TILE_SIZE,
          (d.def.gx + 1) * TILE_SIZE,
          (d.def.gy + 1) * TILE_SIZE,
          PLAYER_RADIUS,
        )
      ) {
        hitClosedDoor = true;
      }
    }
  }

  // Clamp strictly within world bounds
  actor.x = Math.max(PLAYER_RADIUS, Math.min(state.widthPx - PLAYER_RADIUS, actor.x));
  actor.y = Math.max(PLAYER_RADIUS, Math.min(state.heightPx - PLAYER_RADIUS, actor.y));

  // Squash visual hint when turning or shielding
  const speedNorm = Math.hypot(actor.vx, actor.vy) / PLAYER_SPEED;
  actor.squash += ((wantShield ? -0.1 : speedNorm * 0.06) - actor.squash) * 0.25;

  // Record smooth trail for renderer
  const lastTrail = actor.trail[actor.trail.length - 1];
  if (!lastTrail || Math.hypot(actor.x - lastTrail.x, actor.y - lastTrail.y) > 3.5) {
    actor.trail.push({ x: actor.x, y: actor.y });
    if (actor.trail.length > 280) actor.trail.shift();
  }

  return hitClosedDoor;
}

function rayAABBIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): { t: number; nx: number; ny: number } | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  let nx = 0;
  let ny = 0;

  if (Math.abs(dx) > 1e-8) {
    const t1 = (minX - ox) / dx;
    const t2 = (maxX - ox) / dx;
    const nearT = Math.min(t1, t2);
    const farT = Math.max(t1, t2);
    if (nearT > tmin) {
      tmin = nearT;
      nx = t1 < t2 ? -1 : 1;
      ny = 0;
    }
    tmax = Math.min(tmax, farT);
  } else if (ox < minX || ox > maxX) {
    return null;
  }

  if (Math.abs(dy) > 1e-8) {
    const t1 = (minY - oy) / dy;
    const t2 = (maxY - oy) / dy;
    const nearT = Math.min(t1, t2);
    const farT = Math.max(t1, t2);
    if (nearT > tmin) {
      tmin = nearT;
      nx = 0;
      ny = t1 < t2 ? -1 : 1;
    }
    tmax = Math.min(tmax, farT);
  } else if (oy < minY || oy > maxY) {
    return null;
  }

  if (tmax < Math.max(0, tmin)) return null;
  if (tmin <= 0.001) return null;
  return { t: tmin, nx, ny };
}

function rayCircleIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  cx: number,
  cy: number,
  r: number,
): { t: number; nx: number; ny: number } | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;

  if (c <= 0) {
    // Ray starts inside circle! Immediate hit at t=0.01
    const len = Math.hypot(fx, fy) || 1;
    return { t: 0.01, nx: fx / len, ny: fy / len };
  }

  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) * 0.5;
  if (t <= 0.001) return null;
  const hx = ox + dx * t;
  const hy = oy + dy * t;
  const len = Math.hypot(hx - cx, hy - cy) || 1;
  return { t, nx: (hx - cx) / len, ny: (hy - cy) / len };
}

function updateLasers(state: SimState, emitEvents: boolean): void {
  const allActors: ActorState[] = [...state.echoes, state.player];
  for (const a of allActors) a.blockingLaser = false;

  for (const laser of state.lasers) {
    const emission = computeLaserEmission(laser.def, state.tick, state.channels);
    laser.state = emission.state;
    laser.chargeProgress = emission.chargeProgress;

    const prevState = state.prevLaserState[laser.def.id];
    if (emitEvents && emission.state === 'charging' && prevState !== 'charging') {
      state.events.push({
        type: 'laser_charge',
        x: laser.originX,
        y: laser.originY,
      });
    }
    state.prevLaserState[laser.def.id] = emission.state;

    const dv = dirToVec(laser.def.dir);
    const ox = laser.originX;
    const oy = laser.originY;
    const dx = dv.x;
    const dy = dv.y;

    let bestT = Math.max(state.widthPx, state.heightPx) + TILE_SIZE;
    let bestHit: { kind: LaserRuntime['hitKind']; actorId: string | null; nx: number; ny: number } = {
      kind: 'none',
      actorId: null,
      nx: -dx,
      ny: -dy,
    };

    const consider = (
      hit: { t: number; nx: number; ny: number } | null,
      kind: LaserRuntime['hitKind'],
      actorId: string | null = null,
    ) => {
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestHit = { kind, actorId, nx: hit.nx, ny: hit.ny };
      }
    };

    // Walls block lasers; grates let lasers pass through!
    for (let gy = 0; gy < state.heightTiles; gy++) {
      for (let gx = 0; gx < state.widthTiles; gx++) {
        if (getTileKind(state.level, gx, gy) === 'wall') {
          if (gx === laser.def.gx && gy === laser.def.gy) continue;
          consider(
            rayAABBIntersect(
              ox,
              oy,
              dx,
              dy,
              gx * TILE_SIZE,
              gy * TILE_SIZE,
              (gx + 1) * TILE_SIZE,
              (gy + 1) * TILE_SIZE,
            ),
            'wall',
          );
        }
      }
    }

    // Closed doors block lasers (solid 28px thick slab in center? Use full tile so visuals match tight seals)
    for (const d of state.doors) {
      if (d.isOpen) continue;
      consider(
        rayAABBIntersect(
          ox,
          oy,
          dx,
          dy,
          d.def.gx * TILE_SIZE + 2,
          d.def.gy * TILE_SIZE + 2,
          (d.def.gx + 1) * TILE_SIZE - 2,
          (d.def.gy + 1) * TILE_SIZE - 2,
        ),
        'door',
      );
    }

    // Only collide shields and actors when laser beam is ON (so during charging/off you can aim safely)
    if (laser.state === 'on') {
      for (const actor of allActors) {
        if (!actor.alive) continue;
        if (actor.shieldActive) {
          const sc = getShieldCenter(actor);
          consider(
            rayCircleIntersect(ox, oy, dx, dy, sc.x, sc.y, SHIELD_DOME_RADIUS),
            'shield',
            actor.id,
          );
        }
        consider(
          rayCircleIntersect(ox, oy, dx, dy, actor.x, actor.y, HIT_ACTOR_RADIUS),
          actor.isEcho ? 'echo' : 'player',
          actor.id,
        );
      }
    }

    laser.endX = ox + dx * bestT;
    laser.endY = oy + dy * bestT;
    laser.hitKind = bestHit.kind;
    laser.hitActorId = bestHit.actorId;
    laser.hitNormalX = bestHit.nx;
    laser.hitNormalY = bestHit.ny;

    if (laser.state === 'on' && bestHit.kind === 'shield' && bestHit.actorId) {
      const shielder = allActors.find((a) => a.id === bestHit.actorId);
      if (shielder) shielder.blockingLaser = true;
      if (emitEvents) {
        state.events.push({
          type: 'shield_block',
          x: laser.endX,
          y: laser.endY,
          actorId: bestHit.actorId,
        });
      }
    }
  }
}

export function stepSim(state: SimState, rawPlayerInput: InputFrame): void {
  state.events = [];
  if (state.status !== 'playing') return;

  // Normalize quantized input
  const playerInput: InputFrame = {
    ix: rawPlayerInput.ix === 0 ? 0 : rawPlayerInput.ix > 0 ? 1 : -1,
    iy: rawPlayerInput.iy === 0 ? 0 : rawPlayerInput.iy > 0 ? 1 : -1,
    shield: Boolean(rawPlayerInput.shield),
  };

  const currentTick = state.tick;

  // 1. Move Echoes (deterministic input replay; once past endTick, hold final pose & shield)
  const echoBlockedFlags: boolean[] = [];
  for (let i = 0; i < state.echoes.length; i++) {
    const echo = state.echoes[i];
    const rec = state.echoRecords[i];
    let frame: InputFrame;
    if (currentTick < rec.inputs.length) {
      frame = rec.inputs[currentTick];
      echo.active = true;
    } else {
      const last = rec.inputs[rec.inputs.length - 1];
      frame = {
        ix: 0,
        iy: 0,
        shield: last ? last.shield : false,
      };
      echo.active = false;
    }
    const prevS = state.prevShield[echo.id] ?? false;
    const hitDoor = moveActor(echo, frame, state);
    if (echo.shieldActive && !prevS) {
      state.events.push({ type: 'shield_up', x: echo.x, y: echo.y, actorId: echo.id });
    }
    state.prevShield[echo.id] = echo.shieldActive;
    echoBlockedFlags.push(hitDoor);
  }

  // 2. Move Player
  const prevPlayerShield = state.prevShield[state.player.id] ?? false;
  moveActor(state.player, playerInput, state);
  const actualPlayerInput: InputFrame = {
    ix: playerInput.ix,
    iy: playerInput.iy,
    shield: state.player.shieldActive,
  };
  if (state.player.shieldActive && !prevPlayerShield) {
    state.events.push({ type: 'shield_up', x: state.player.x, y: state.player.y, actorId: 'player' });
  }
  state.prevShield[state.player.id] = state.player.shieldActive;

  // Record player input & state snapshot for future echoes
  state.currentRecording.push(actualPlayerInput);
  state.currentPositions.push({ x: state.player.x, y: state.player.y });
  state.currentShields.push(state.player.shieldActive);

  // Advance simulation tick
  state.tick += 1;
  state.exitPulse += FIXED_DT;
  if (state.relayCooldown > 0) state.relayCooldown -= FIXED_DT;

  // 2b. Chronal Portals (latch-on-exit hysteresis prevents accidental ping-pong back!)
  const allActors: ActorState[] = [...state.echoes, state.player];
  const portalList = state.level.portals ?? [];
  if (portalList.length >= 2) {
    for (const actor of allActors) {
      const cd = Math.max(0, (state.portalCooldowns[actor.id] ?? 0) - FIXED_DT);
      state.portalCooldowns[actor.id] = cd;

      // Clear destination portal lock only after actor walks cleanly off the pad
      const lockedId = state.portalLockIds[actor.id] ?? null;
      if (lockedId) {
        const lockedDef = portalList.find((q) => q.id === lockedId);
        if (!lockedDef) {
          state.portalLockIds[actor.id] = null;
        } else {
          const lc = tileCenter(lockedDef.gx, lockedDef.gy);
          if (Math.hypot(actor.x - lc.x, actor.y - lc.y) > PORTAL_EXIT_RADIUS) {
            state.portalLockIds[actor.id] = null;
          }
        }
      }

      if (!actor.alive || actor.shieldActive || cd > 0) continue;

      for (const p of portalList) {
        if (state.portalLockIds[actor.id] === p.id) continue;
        if (p.channel && !state.channels[p.channel]) continue;
        const src = tileCenter(p.gx, p.gy);
        if (Math.hypot(actor.x - src.x, actor.y - src.y) <= PORTAL_RADIUS) {
          const destDef = portalList.find(
            (q) => q.pair === p.pair && q.id !== p.id && (!q.channel || state.channels[q.channel]),
          );
          if (!destDef) continue;
          const dest = tileCenter(destDef.gx, destDef.gy);
          actor.x = dest.x;
          actor.y = dest.y;
          actor.trail.push({ x: dest.x, y: dest.y });
          state.portalCooldowns[actor.id] = PORTAL_COOLDOWN_SEC;
          state.portalLockIds[actor.id] = destDef.id;
          if (!actor.isEcho) {
            state.currentPositions[state.currentPositions.length - 1] = { x: dest.x, y: dest.y };
            state.currentMarkers.push({ kind: 'portal', tick: state.tick });
          }
          const color = p.pair === 'blue' ? '#38BDF8' : p.pair === 'orange' ? '#FB923C' : '#C084FC';
          state.events.push({
            type: 'portal_warp',
            x: src.x,
            y: src.y,
            x2: dest.x,
            y2: dest.y,
            color,
            actorId: actor.id,
          });
          break;
        }
      }
    }
  }

  // 3. Evaluate Pressure Plates & Latch Toggles
  const nextChannels: Record<ChannelId, boolean> = { A: false, B: false, C: false };

  for (const plate of state.plates) {
    plate.justToggled = false;
    if (plate.pressCooldown > 0) plate.pressCooldown -= FIXED_DT;

    const c = tileCenter(plate.def.gx, plate.def.gy);
    let occupied = false;
    for (const actor of allActors) {
      if (!actor.alive) continue;
      if (Math.hypot(actor.x - c.x, actor.y - c.y) <= TILE_SIZE * 0.43) {
        occupied = true;
        break;
      }
    }

    const wasPressed = state.prevPlatePressed[plate.def.id] ?? false;
    plate.pressed = occupied;

    if (plate.def.kind === 'hold') {
      if (occupied && !wasPressed) {
        state.events.push({ type: 'plate_down', x: c.x, y: c.y, channel: plate.def.channel });
      } else if (!occupied && wasPressed) {
        state.events.push({ type: 'plate_up', x: c.x, y: c.y, channel: plate.def.channel });
      }
      if (occupied) {
        nextChannels[plate.def.channel] = true;
      }
    } else {
      // Latch toggle: fires on rising edge when re-armed
      if (occupied && !wasPressed && plate.pressCooldown <= 0) {
        plate.latchOn = !plate.latchOn;
        plate.justToggled = true;
        plate.pressCooldown = LATCH_REARM_SEC;
        state.events.push({ type: 'latch_toggle', x: c.x, y: c.y, channel: plate.def.channel });
        // Record marker if Player triggered it
        if (Math.hypot(state.player.x - c.x, state.player.y - c.y) <= TILE_SIZE * 0.46) {
          state.currentMarkers.push({ kind: 'latch', tick: state.tick, channel: plate.def.channel });
        }
      }
      if (plate.latchOn) {
        nextChannels[plate.def.channel] = true;
      }
    }

    const targetGlow = (plate.def.kind === 'hold' ? occupied : plate.latchOn) ? 1 : 0;
    plate.glow += (targetGlow - plate.glow) * 0.25;
    state.prevPlatePressed[plate.def.id] = occupied;
  }
  state.channels = nextChannels;

  // 4. Update Doors & Check Door Crush
  for (const door of state.doors) {
    const status = isDoorOpen(door.def, state.tick, state.channels);
    const wasOpen = state.prevDoorOpen[door.def.id];
    door.isOpen = status.open;
    door.timeRemaining = status.timeRemaining;
    door.openBlend += ((door.isOpen ? 1 : 0) - door.openBlend) * 0.28;

    const c = tileCenter(door.def.gx, door.def.gy);
    if (door.isOpen && !wasOpen) {
      state.events.push({ type: 'door_open', x: c.x, y: c.y });
    } else if (!door.isOpen && wasOpen) {
      state.events.push({ type: 'door_close', x: c.x, y: c.y });
    }
    state.prevDoorOpen[door.def.id] = door.isOpen;

    // Door crush check: if a closed door now swallows an actor's center tightly
    if (!door.isOpen) {
      for (const actor of allActors) {
        if (!actor.alive) continue;
        if (
          Math.abs(actor.x - c.x) < TILE_SIZE * 0.26 &&
          Math.abs(actor.y - c.y) < TILE_SIZE * 0.26
        ) {
          if (actor.isEcho) {
            const sec = (state.tick * FIXED_DT).toFixed(1);
            const message = `悖论：残影 #${actor.echoIndex + 1} 在 ${sec}s 被关闭的闸门夹毁`;
            state.status = 'paradox';
            state.paradox = {
              echoIndex: actor.echoIndex,
              tick: state.tick,
              reason: 'crush',
              x: actor.x,
              y: actor.y,
              message,
            };
            state.events.push({ type: 'paradox', x: actor.x, y: actor.y, message, tag: 'PARADOX · CRUSH' });
            return;
          }
          state.status = 'killed';
          state.killReason = '你被关闭的闸门夹住了';
          state.player.alive = false;
          state.events.push({ type: 'player_killed', x: actor.x, y: actor.y, message: state.killReason });
          return;
        }
      }
    }
  }

  // 5. Cast Lasers & Check Hits
  updateLasers(state, true);
  for (const laser of state.lasers) {
    if (laser.state !== 'on') continue;
    if (laser.hitKind === 'player') {
      state.status = 'killed';
      state.killReason = '你被激光击中了 · 试试用残影举盾 (Space) 挡光';
      state.player.alive = false;
      state.events.push({ type: 'player_killed', x: laser.endX, y: laser.endY, message: state.killReason });
      return;
    }
    if (laser.hitKind === 'echo' && laser.hitActorId) {
      const hitEcho = state.echoes.find((e) => e.id === laser.hitActorId);
      if (hitEcho) {
        const sec = (state.tick * FIXED_DT).toFixed(1);
        const message = `悖论：残影 #${hitEcho.echoIndex + 1} 在 ${sec}s 被激光击毁（原时间线存活）`;
        state.status = 'paradox';
        state.paradox = {
          echoIndex: hitEcho.echoIndex,
          tick: state.tick,
          reason: 'laser',
          x: hitEcho.x,
          y: hitEcho.y,
          message,
        };
        state.events.push({ type: 'paradox', x: hitEcho.x, y: hitEcho.y, message, tag: 'PARADOX · LASER' });
        return;
      }
    }
  }

  // 6. Causal Block Divergence Check for Echoes
  for (let i = 0; i < state.echoes.length; i++) {
    const echo = state.echoes[i];
    const rec = state.echoRecords[i];
    const expectedIdx = Math.min(state.tick, rec.recordedPositions.length - 1);
    const expected = rec.recordedPositions[expectedIdx];
    const dist = Math.hypot(echo.x - expected.x, echo.y - expected.y);
    const blocked =
      dist > DIVERGENCE_DIST_PX &&
      (echoBlockedFlags[i] || isSegmentBlockedByClosedDoor(echo.x, echo.y, expected.x, expected.y, state.doors));

    if (blocked) {
      echo.divergenceTimer += FIXED_DT;
      echo.divergenceTarget = expected;
      if (echo.divergenceTimer >= DIVERGENCE_LIMIT_SEC) {
        const sec = (state.tick * FIXED_DT).toFixed(1);
        const message = `悖论：残影 #${echo.echoIndex + 1} 在 ${sec}s 的路径被关闭的门阻断`;
        state.status = 'paradox';
        state.paradox = {
          echoIndex: echo.echoIndex,
          tick: state.tick,
          reason: 'blocked',
          x: echo.x,
          y: echo.y,
          targetX: expected.x,
          targetY: expected.y,
          message,
        };
        state.events.push({ type: 'paradox', x: echo.x, y: echo.y, message, tag: 'PARADOX · BLOCKED' });
        return;
      }
    } else {
      echo.divergenceTimer = Math.max(0, echo.divergenceTimer - FIXED_DT * 2.2);
      if (echo.divergenceTimer <= 0.01) echo.divergenceTarget = null;
    }
  }

  // 7. Cores: Pickup & Echo-to-Player Relay
  for (const core of state.cores) {
    core.pulsePhase += FIXED_DT * 3.2;

    if (!core.holderId) {
      // Check player first, then echoes (skip shielding actors!)
      for (const actor of [state.player, ...state.echoes]) {
        if (!actor.alive || actor.shieldActive) continue;
        if (Math.hypot(actor.x - core.x, actor.y - core.y) <= PICKUP_RADIUS) {
          core.holderId = actor.id;
          core.collected = true;
          actor.heldCoreIds.push(core.def.id);
          state.events.push({ type: 'core_pickup', x: core.x, y: core.y, actorId: actor.id });
          if (!actor.isEcho) {
            state.currentMarkers.push({ kind: 'core', tick: state.tick });
          }
          break;
        }
      }
    }

    if (core.holderId) {
      const holder = allActors.find((a) => a.id === core.holderId);
      if (holder) {
        core.x = holder.x;
        core.y = holder.y - 18;
        // Core Relay: if an Echo holds a core and Player brushes past, hand it straight off!
        if (
          holder.isEcho &&
          state.relayCooldown <= 0 &&
          Math.hypot(state.player.x - holder.x, state.player.y - holder.y) <= RELAY_RADIUS
        ) {
          holder.heldCoreIds = holder.heldCoreIds.filter((id) => id !== core.def.id);
          state.player.heldCoreIds.push(core.def.id);
          core.holderId = 'player';
          state.relayCooldown = 0.25;
          state.currentMarkers.push({ kind: 'relay', tick: state.tick });
          state.events.push({
            type: 'core_relay',
            x: (holder.x + state.player.x) * 0.5,
            y: (holder.y + state.player.y) * 0.5,
            actorId: holder.id,
          });
        }
      }
    }
  }

  // 8. Exit Anchor Check (Player must personally hold ALL cores!)
  state.exitOpen = state.cores.every((c) => c.holderId === 'player');
  const exitPos = tileCenter(state.level.exit.gx, state.level.exit.gy);
  if (state.exitOpen && Math.hypot(state.player.x - exitPos.x, state.player.y - exitPos.y) <= EXIT_RADIUS) {
    state.status = 'won';
    state.events.push({ type: 'win', x: exitPos.x, y: exitPos.y });
    return;
  }

  // 9. Time Limit Check
  if (state.tick >= state.maxTicks) {
    state.status = 'timeout';
    state.events.push({ type: 'time_up', x: state.player.x, y: state.player.y });
  }
}

/**
 * Extract rich timeline activity spans from the current player recording by replaying it
 * against the existing echoes cleanly up to endTick!
 */
export function buildEchoRecord(state: SimState, echoId: number, colorIndex: number): EchoRecord {
  const inputs = state.currentRecording.map((f) => ({ ...f }));
  const positions = state.currentPositions.map((p) => ({ x: p.x, y: p.y }));
  const shields = state.currentShields.slice();
  const spans: EchoSpan[] = [];

  // Reconstruct plate/shield/core spans by checking recorded positions against level geometry
  const pushSpan = (kind: EchoSpan['kind'], tick: number, channel?: ChannelId) => {
    const last = spans[spans.length - 1];
    if (last && last.kind === kind && last.channel === channel && last.endTick === tick - 1) {
      last.endTick = tick;
    } else {
      spans.push({ kind, startTick: tick, endTick: tick, channel });
    }
  };

  for (let t = 0; t < inputs.length; t++) {
    const p = positions[t];
    if (!p) continue;
    for (const plate of state.level.plates) {
      if (plate.kind !== 'hold') continue;
      const c = tileCenter(plate.gx, plate.gy);
      if (Math.hypot(p.x - c.x, p.y - c.y) <= TILE_SIZE * 0.43) {
        pushSpan('plate', t, plate.channel);
      }
    }
    if (shields[t]) {
      pushSpan('shield', t);
    }
  }

  // Also mark final hold pose if player committed early while on a plate or shielding
  const lastIdx = inputs.length - 1;
  if (lastIdx >= 0 && state.tick < state.maxTicks) {
    const p = positions[positions.length - 1];
    const lastInput = inputs[lastIdx];
    for (const plate of state.level.plates) {
      if (plate.kind !== 'hold') continue;
      const c = tileCenter(plate.gx, plate.gy);
      if (Math.hypot(p.x - c.x, p.y - c.y) <= TILE_SIZE * 0.43) {
        spans.push({ kind: 'plate', startTick: inputs.length, endTick: state.maxTicks, channel: plate.channel });
      }
    }
    if (lastInput.shield) {
      spans.push({ kind: 'shield', startTick: inputs.length, endTick: state.maxTicks });
    }
  }

  return {
    id: echoId,
    colorIndex,
    inputs,
    endTick: inputs.length,
    recordedPositions: positions,
    recordedShields: shields,
    recordedAlive: state.status !== 'killed',
    spans,
    markers: state.currentMarkers.map((m) => ({ ...m })),
  };
}

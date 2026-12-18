import {
  buildEchoRecord,
  createSimState,
  getTileKind,
  stepSim,
  tileCenter,
} from '../src/engine.ts';
import { LEVELS } from '../src/levels.ts';
import { FIXED_DT, TILE_SIZE } from '../src/types.ts';
import type { EchoRecord, LevelDef, SimState } from '../src/types.ts';

function moveToPx(
  state: SimState,
  tx: number,
  ty: number,
  maxTicks = 420,
  tol = 4,
): boolean {
  for (let i = 0; i < maxTicks; i++) {
    if (state.status !== 'playing') return state.status === 'won';
    const dx = tx - state.player.x;
    const dy = ty - state.player.y;
    if (Math.hypot(dx, dy) <= tol) return true;
    const ix: -1 | 0 | 1 = Math.abs(dx) <= 2 ? 0 : dx > 0 ? 1 : -1;
    const iy: -1 | 0 | 1 = Math.abs(dy) <= 2 ? 0 : dy > 0 ? 1 : -1;
    stepSim(state, { ix, iy, shield: false });
  }
  return Math.hypot(tx - state.player.x, ty - state.player.y) <= tol;
}

function moveToTile(state: SimState, gx: number, gy: number, tol = 5): boolean {
  const c = tileCenter(gx, gy);
  return moveToPx(state, c.x, c.y, 460, tol);
}

function waitSec(state: SimState, sec: number, shield = false, ix: -1 | 0 | 1 = 0, iy: -1 | 0 | 1 = 0): void {
  const ticks = Math.round(sec / FIXED_DT);
  for (let i = 0; i < ticks; i++) {
    if (state.status !== 'playing') return;
    stepSim(state, { ix, iy, shield });
  }
}

function waitUntil(state: SimState, cond: () => boolean, maxSec = 14): boolean {
  const maxTicks = Math.round(maxSec / FIXED_DT);
  for (let i = 0; i < maxTicks; i++) {
    if (cond()) return true;
    if (state.status !== 'playing') return false;
    stepSim(state, { ix: 0, iy: 0, shield: false });
  }
  return cond();
}

function commitEcho(state: SimState, echoes: EchoRecord[]): EchoRecord[] {
  const rec = buildEchoRecord(state, echoes.length + 1, echoes.length);
  return [...echoes, rec];
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function checkGridSanity(level: LevelDef): void {
  const h = level.grid.length;
  const w = level.grid[0].length;
  for (let gy = 0; gy < h; gy++) {
    assert(level.grid[gy].length === w, `${level.id}: ragged row ${gy}`);
  }
  const mustBeFloor = [
    level.spawn,
    level.exit,
    ...level.plates.map((p) => ({ gx: p.gx, gy: p.gy })),
    ...level.doors.map((d) => ({ gx: d.gx, gy: d.gy })),
    ...level.cores.map((c) => ({ gx: c.gx, gy: c.gy })),
    ...(level.portals ?? []).map((p) => ({ gx: p.gx, gy: p.gy })),
  ];
  for (const pos of mustBeFloor) {
    const kind = getTileKind(level, pos.gx, pos.gy);
    assert(kind === 'floor', `${level.id}: (${pos.gx},${pos.gy}) expected floor, got ${kind}`);
  }
}

function verifyLevel(id: string, runner: (level: LevelDef) => SimState): void {
  const level = LEVELS.find((l) => l.id === id);
  assert(Boolean(level), `Missing level ${id}`);
  checkGridSanity(level!);
  const finalState = runner(level!);
  assert(
    finalState.status === 'won',
    `${id}: expected won, got ${finalState.status} (${finalState.killReason ?? finalState.paradox?.message ?? ''}) at t=${(finalState.tick * FIXED_DT).toFixed(2)}s player=(${(finalState.player.x / TILE_SIZE).toFixed(2)},${(finalState.player.y / TILE_SIZE).toFixed(2)})`,
  );
  assert(
    finalState.echoes.length <= level!.parEchoes,
    `${id}: used ${finalState.echoes.length} echoes > par ${level!.parEchoes}`,
  );
  console.log(
    `PASS ${level!.index.toString().padStart(2, '0')} ${level!.title} | echoes=${finalState.echoes.length}/${level!.parEchoes} | time=${(finalState.tick * FIXED_DT).toFixed(2)}s/${level!.maxDurationSec}s`,
  );
}

function shieldHorizontalBeam(state: SimState, gx: number, gy: number, beamTileY: number, fromBelow: boolean): void {
  assert(moveToTile(state, gx, gy), `move shield tile (${gx},${gy})`);
  const targetY = fromBelow ? (beamTileY + 0.5) * TILE_SIZE + 19 : (beamTileY + 0.5) * TILE_SIZE - 19;
  assert(moveToPx(state, (gx + 0.5) * TILE_SIZE, targetY), `hug beam y`);
  waitSec(state, 0.2, true, 0, fromBelow ? -1 : 1);
}

function shieldVerticalBeam(state: SimState, gx: number, gy: number, beamTileX: number, fromLeft: boolean): void {
  assert(moveToTile(state, gx, gy), `move shield tile (${gx},${gy})`);
  const targetX = fromLeft ? (beamTileX + 0.5) * TILE_SIZE - 19 : (beamTileX + 0.5) * TILE_SIZE + 19;
  assert(moveToPx(state, targetX, (gy + 0.5) * TILE_SIZE), `hug beam x`);
  waitSec(state, 0.2, true, fromLeft ? 1 : -1, 0);
}

// ---------- Verify all 10 Levels ----------

verifyLevel('l01-echo-hello', (lvl) => {
  let s = createSimState(lvl);
  assert(moveToTile(s, 3, 2), 'l01 e1 pA');
  const echoes = commitEcho(s, []);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 10, 3), 'l01 exit');
  return s;
});

verifyLevel('l02-twin-lock', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  assert(moveToTile(s, 6, 3), 'l02 e1 corner');
  assert(moveToTile(s, 6, 1), 'l02 e1 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 6, 3), 'l02 e2 corner');
  assert(moveToTile(s, 6, 7), 'l02 e2 pB');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 6, 4), 'l02 mid');
  assert(moveToTile(s, 11, 4), 'l02 exit');
  return s;
});

verifyLevel('l03-hard-light', (lvl) => {
  let s = createSimState(lvl);
  shieldHorizontalBeam(s, 5, 4, 3, true);
  const echoes = commitEcho(s, []);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 5, 4), 'l03 step1');
  assert(moveToTile(s, 5, 3), 'l03 step2');
  assert(moveToTile(s, 10, 3), 'l03 exit');
  return s;
});

verifyLevel('l04-toggle-ripple', (lvl) => {
  let s = createSimState(lvl);
  assert(moveToTile(s, 3, 2), 'l04 hit1');
  assert(moveToTile(s, 3, 3), 'l04 off');
  waitSec(s, 4.0);
  assert(moveToTile(s, 3, 2), 'l04 hit2');
  const echoes = commitEcho(s, []);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 5, 3), 'l04 wait dA');
  assert(waitUntil(s, () => s.doors[0].isOpen), 'l04 dA open');
  assert(moveToTile(s, 7, 3), 'l04 mid');
  assert(moveToTile(s, 7, 5), 'l04 core');
  assert(moveToTile(s, 7, 3), 'l04 back');
  assert(waitUntil(s, () => s.doors[1].isOpen), 'l04 dB open');
  assert(moveToTile(s, 10, 3), 'l04 exit');
  return s;
});

verifyLevel('l05-pulse-cadence', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  assert(moveToTile(s, 10, 3), 'l05 e1 across');
  assert(moveToTile(s, 10, 2), 'l05 e1 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 1, 3), 'l05 e2 left');
  assert(moveToTile(s, 1, 7), 'l05 e2 down');
  assert(moveToTile(s, 8, 7), 'l05 e2 right');
  shieldHorizontalBeam(s, 8, 6, 5, true);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 1, 3), 'l05 p left');
  assert(moveToTile(s, 1, 7), 'l05 p down');
  assert(moveToTile(s, 8, 7), 'l05 p right');
  assert(moveToTile(s, 8, 5), 'l05 p shadow');
  assert(moveToTile(s, 11, 5), 'l05 p door');
  assert(moveToTile(s, 11, 7), 'l05 p exit');
  return s;
});

verifyLevel('l06-crossfire', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  shieldHorizontalBeam(s, 3, 4, 5, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 6, 4), 'l06 e2 mid');
  shieldVerticalBeam(s, 7, 4, 8, true);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 6, 4), 'l06 e3 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 7, 4), 'l06 p approach');
  assert(moveToTile(s, 8, 4), 'l06 p shadow');
  assert(moveToTile(s, 8, 5), 'l06 p core');
  assert(moveToTile(s, 11, 5), 'l06 p exit');
  return s;
});

verifyLevel('l07-baton-pass', (lvl) => {
  let s = createSimState(lvl);
  assert(moveToTile(s, 1, 4), 'l07 e1 left');
  assert(moveToTile(s, 1, 1), 'l07 e1 up');
  assert(moveToTile(s, 13, 1), 'l07 e1 core1+gate');
  assert(moveToTile(s, 13, 4), 'l07 e1 lobby');
  const echoes = commitEcho(s, []);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 1, 4), 'l07 p left');
  assert(moveToTile(s, 1, 7), 'l07 p down');
  assert(moveToTile(s, 13, 7), 'l07 p core2+gate');
  assert(moveToTile(s, 13, 4), 'l07 p wait exit');
  assert(waitUntil(s, () => s.exitOpen, 4), 'l07 wait relay');
  return s;
});

verifyLevel('l08-paradox-edge', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 2), 'l08 e1 flip1');
  assert(moveToTile(s, 3, 3), 'l08 e1 step off');
  assert(moveToTile(s, 7, 3), 'l08 e1 cross laser zone');
  assert(moveToTile(s, 7, 5), 'l08 e1 down');
  assert(moveToTile(s, 8, 5), 'l08 e1 pB safe');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l08 e2 ready');
  waitSec(s, 4.2);
  assert(moveToTile(s, 3, 2), 'l08 e2 flip off safely');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 4, 3), 'l08 p wait dA');
  assert(waitUntil(s, () => s.doors[0].isOpen, 6), 'l08 p dA open');
  assert(moveToTile(s, 7, 3), 'l08 p cross x=6');
  assert(moveToTile(s, 7, 5), 'l08 p down');
  assert(moveToTile(s, 9, 5), 'l08 p core');
  assert(moveToTile(s, 7, 5), 'l08 p up1');
  assert(moveToTile(s, 7, 3), 'l08 p wait dNotA');
  assert(waitUntil(s, () => s.doors[1].isOpen, 8), 'l08 p dNotA open');
  assert(moveToTile(s, 11, 3), 'l08 p exit');
  return s;
});

verifyLevel('l09-bodyguard', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  shieldHorizontalBeam(s, 3, 3, 4, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l09 e2 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l09 e2 wait shield');
  assert(moveToTile(s, 3, 4), 'l09 e2 b1');
  assert(moveToTile(s, 6, 4), 'l09 e2 b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l09 e2 pulse off');
  assert(moveToTile(s, 11, 4), 'l09 e2 hall');
  assert(moveToTile(s, 11, 2), 'l09 e2 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l09 e3 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l09 e3 wait shield');
  assert(moveToTile(s, 3, 4), 'l09 e3 b1');
  assert(moveToTile(s, 6, 4), 'l09 e3 b2');
  assert(moveToTile(s, 6, 6), 'l09 e3 pB');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l09 p ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l09 p wait shield');
  assert(moveToTile(s, 3, 4), 'l09 p b1');
  assert(moveToTile(s, 6, 4), 'l09 p b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l09 p pulse');
  assert(moveToTile(s, 11, 4), 'l09 p mid');
  assert(waitUntil(s, () => s.doors[0].isOpen, 10), 'l09 p dAB');
  assert(moveToTile(s, 11, 6), 'l09 p core');
  assert(moveToTile(s, 11, 7), 'l09 p turn');
  assert(moveToTile(s, 12, 7), 'l09 p exit');
  return s;
});

verifyLevel('l10-chronal-symphony', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  shieldHorizontalBeam(s, 3, 3, 4, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l10 e2 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l10 e2 wait shield');
  assert(moveToTile(s, 3, 4), 'l10 e2 b1');
  assert(moveToTile(s, 6, 4), 'l10 e2 b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l10 e2 pulse');
  assert(moveToTile(s, 10, 4), 'l10 e2 cross');
  assert(moveToTile(s, 10, 2), 'l10 e2 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l10 e3 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l10 e3 wait shield');
  assert(moveToTile(s, 3, 4), 'l10 e3 b1');
  assert(moveToTile(s, 6, 4), 'l10 e3 b2');
  assert(moveToTile(s, 6, 7), 'l10 e3 pB');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l10 e4 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l10 e4 wait shield');
  assert(moveToTile(s, 3, 4), 'l10 e4 b1');
  assert(moveToTile(s, 6, 4), 'l10 e4 b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l10 e4 pulse');
  assert(moveToTile(s, 10, 4), 'l10 e4 mid');
  assert(moveToTile(s, 10, 6), 'l10 e4 pC');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l10 p ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l10 p wait shield');
  assert(moveToTile(s, 3, 4), 'l10 p b1');
  assert(moveToTile(s, 6, 4), 'l10 p b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l10 p pulse');
  assert(moveToTile(s, 10, 4), 'l10 p wait door');
  assert(waitUntil(s, () => s.doors[0].isOpen, 12), 'l10 p dABC');
  assert(moveToTile(s, 13, 4), 'l10 p vault');
  assert(moveToTile(s, 13, 3), 'l10 p c1');
  assert(moveToTile(s, 13, 5), 'l10 p c2');
  assert(moveToTile(s, 13, 4), 'l10 p exit');
  return s;
});

// ---------- Anti-Cheese & Core Mechanics Tests ----------

{
  const l07 = LEVELS.find((l) => l.id === 'l07-baton-pass')!;
  const s = createSimState(l07);
  moveToTile(s, 1, 4);
  moveToTile(s, 1, 1);
  moveToTile(s, 13, 1);
  moveToTile(s, 13, 7);
  moveToTile(s, 11, 7);
  assert(!s.cores[1].collected, 'L07 anti-cheese: solo player must NOT reach bottom core after seal');
  console.log('PASS test: L07 solo anti-cheese verified (seal door blocked bottom core)');
}

{
  const l08 = LEVELS.find((l) => l.id === 'l08-paradox-edge')!;
  const e1 = createSimState(l08);
  assert(moveToTile(e1, 3, 2), 'p-test e1 flip');
  assert(moveToTile(e1, 3, 3), 'p-test e1 off');
  assert(moveToTile(e1, 6, 3), 'p-test e1 stands under laser zone');
  const rec = buildEchoRecord(e1, 1, 0);

  const s = createSimState(l08, [rec]);
  assert(moveToTile(s, 3, 3), 'p-test p ready');
  waitSec(s, 1.8); // Wait until Echo 1 stands in (6,3) laser zone
  moveToTile(s, 3, 2);
  waitSec(s, 0.5);
  assert(s.status === 'paradox', `L08 paradox test: expected paradox, got ${s.status}`);
  console.log(`PASS test: Laser paradox detected -> ${s.paradox?.message}`);
}

{
  // Anti-cheese: L08 cannot be beaten solo (must pass dNotA and dB)
  const l08 = LEVELS.find((l) => l.id === 'l08-paradox-edge')!;
  const s = createSimState(l08);
  moveToTile(s, 3, 2); // flip A ON
  moveToTile(s, 3, 3);
  moveToTile(s, 7, 3);
  moveToTile(s, 7, 5);
  moveToTile(s, 9, 5); // grab core
  moveToTile(s, 11, 5); // blocked by sealed wall at x=10!
  assert(s.player.x < 10 * TILE_SIZE, 'L08 anti-cheese: bottom wall at x=10 must block direct bypass');
  moveToTile(s, 9, 3); // blocked by sealed wall at y=4!
  assert(s.player.y > 4 * TILE_SIZE, 'L08 anti-cheese: wall at (9,4) must block bypassing dNotA');
  assert(s.status === 'playing', 'L08 anti-cheese: solo player must not win');
  console.log('PASS test: L08 anti-cheese verified (both bottom bypass and vertical bypass sealed)');
}

{
  // Closed-door causal block paradox test on L01
  const l01 = LEVELS.find((l) => l.id === 'l01-echo-hello')!;
  const e1 = createSimState(l01);
  assert(moveToTile(e1, 3, 2), 'b-test e1 pA');
  const rec1 = buildEchoRecord(e1, 1, 0);
  const e2 = createSimState(l01, [rec1]);
  assert(moveToTile(e2, 9, 3), 'b-test e2 crosses door A');
  const rec2 = buildEchoRecord(e2, 2, 1);

  // Now play Loop 3 with ONLY rec2 (nobody holds Plate A so Door A stays closed!)
  const s = createSimState(l01, [rec2]);
  waitSec(s, 3.0);
  assert(
    s.status === 'paradox' && s.paradox?.reason === 'blocked',
    `L01 causal-block test: expected blocked paradox, got ${s.status} (${s.paradox?.reason})`,
  );
  console.log(`PASS test: Causal-block paradox detected -> ${s.paradox?.message}`);
}

{
  const l03 = LEVELS.find((l) => l.id === 'l03-hard-light')!;
  const s = createSimState(l03);
  moveToTile(s, 4, 3);
  assert(s.status === 'killed', `L03 anti-cheese: expected killed, got ${s.status}`);
  console.log('PASS test: L03 unshielded laser kills player');
}

// ---------- Expansion Levels (11–18) ----------

function warpVia(state: SimState, gx: number, gy: number, landed: () => boolean): void {
  const c = tileCenter(gx, gy);
  for (let i = 0; i < 420; i++) {
    if (landed()) return;
    if (state.status !== 'playing') {
      throw new Error(`warpVia aborted: status=${state.status} (${state.killReason ?? state.paradox?.message ?? ''})`);
    }
    const dx = c.x - state.player.x;
    const dy = c.y - state.player.y;
    const ix: -1 | 0 | 1 = Math.abs(dx) <= 2 ? 0 : dx > 0 ? 1 : -1;
    const iy: -1 | 0 | 1 = Math.abs(dy) <= 2 ? 0 : dy > 0 ? 1 : -1;
    stepSim(state, { ix, iy, shield: false });
  }
  assert(landed(), `warpVia (${gx},${gy}) did not land`);
}

verifyLevel('l11-warp-step', (lvl) => {
  let s = createSimState(lvl);
  assert(moveToTile(s, 3, 2), 'l11 e1 pA');
  const echoes = commitEcho(s, []);
  s = createSimState(lvl, echoes);
  warpVia(s, 4, 3, () => s.player.x > 6 * TILE_SIZE);
  assert(moveToTile(s, 11, 3), 'l11 p exit');
  return s;
});

verifyLevel('l12-phantom-guard', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  assert(moveToTile(s, 2, 1), 'l12 e1 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  warpVia(s, 4, 3, () => s.player.x > 6 * TILE_SIZE);
  shieldHorizontalBeam(s, 8, 2, 3, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  warpVia(s, 4, 3, () => s.player.x > 6 * TILE_SIZE);
  assert(waitUntil(s, () => s.echoes[1].blockingLaser, 4), 'l12 p wait shield');
  assert(moveToTile(s, 8, 3), 'l12 p shadow');
  assert(moveToTile(s, 11, 3), 'l12 p exit');
  return s;
});

verifyLevel('l13-mirror-relay', (lvl) => {
  let s = createSimState(lvl);
  assert(moveToTile(s, 1, 4), 'l13 e1 left');
  assert(moveToTile(s, 1, 1), 'l13 e1 up');
  warpVia(s, 10, 1, () => s.player.x > 11.5 * TILE_SIZE);
  assert(moveToTile(s, 12, 4), 'l13 e1 exit lobby');
  const echoes = commitEcho(s, []);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 1, 4), 'l13 p left');
  assert(moveToTile(s, 1, 7), 'l13 p down');
  warpVia(s, 10, 7, () => s.player.x > 11.5 * TILE_SIZE);
  assert(moveToTile(s, 12, 4), 'l13 p exit');
  assert(waitUntil(s, () => s.status === 'won', 4), 'l13 p relay win');
  return s;
});

verifyLevel('l14-phase-shift', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 2), 'l14 e1 flip on');
  assert(moveToTile(s, 3, 3), 'l14 e1 step off');
  warpVia(s, 8, 3, () => s.player.x > 9.5 * TILE_SIZE);
  assert(moveToTile(s, 10, 3), 'l14 e1 pB');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l14 e2 ready');
  assert(waitUntil(s, () => s.echoes[0].x > 9.5 * TILE_SIZE, 6), 'l14 e2 wait warp');
  waitSec(s, 0.3);
  assert(moveToTile(s, 3, 2), 'l14 e2 flip off safely');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 4, 3), 'l14 p wait dA');
  assert(waitUntil(s, () => s.doors[0].isOpen, 6), 'l14 p dA open');
  warpVia(s, 8, 3, () => s.player.x > 9.5 * TILE_SIZE);
  assert(moveToTile(s, 10, 2), 'l14 p wait dNotA');
  assert(waitUntil(s, () => s.doors[1].isOpen, 8), 'l14 p dNotA open');
  assert(moveToTile(s, 12, 2), 'l14 p core');
  assert(moveToTile(s, 10, 2), 'l14 p back');
  assert(moveToTile(s, 10, 4), 'l14 p down');
  assert(waitUntil(s, () => s.doors[2].isOpen, 8), 'l14 p dB open');
  assert(moveToTile(s, 12, 4), 'l14 p exit');
  return s;
});

verifyLevel('l15-pulse-jump', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  assert(moveToTile(s, 6, 3), 'l15 e1 cross p1');
  assert(moveToTile(s, 6, 7), 'l15 e1 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 7, 3), 'l15 e2 mid');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l15 e2 wait p2');
  assert(moveToTile(s, 10, 3), 'l15 e2 cross p2');
  warpVia(s, 10, 2, () => s.player.x > 12 * TILE_SIZE);
  assert(moveToTile(s, 13, 6), 'l15 e2 pB');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 7, 3), 'l15 p mid');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l15 p wait p2');
  assert(moveToTile(s, 10, 4), 'l15 p wait door');
  assert(waitUntil(s, () => s.doors[0].isOpen, 10), 'l15 p dAB open');
  assert(moveToTile(s, 13, 4), 'l15 p exit');
  return s;
});

verifyLevel('l16-phalanx', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  shieldHorizontalBeam(s, 3, 3, 4, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  shieldVerticalBeam(s, 5, 3, 6, true);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l16 e3 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l16 e3 wait s1');
  assert(moveToTile(s, 4, 4), 'l16 e3 cross1');
  assert(moveToTile(s, 8, 4), 'l16 e3 cross2');
  shieldVerticalBeam(s, 8, 5, 9, true);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l16 p ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l16 p wait s1');
  assert(moveToTile(s, 5, 4), 'l16 p c0');
  assert(waitUntil(s, () => s.echoes[1].blockingLaser, 3), 'l16 p wait s2');
  assert(moveToTile(s, 8, 4), 'l16 p c1');
  assert(waitUntil(s, () => s.echoes[2].blockingLaser, 4), 'l16 p wait s3');
  assert(moveToTile(s, 12, 4), 'l16 p exit');
  return s;
});

verifyLevel('l17-chronal-heist', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  shieldHorizontalBeam(s, 3, 3, 4, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l17 e2 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l17 e2 wait shield');
  assert(moveToTile(s, 3, 4), 'l17 e2 b1');
  assert(moveToTile(s, 6, 4), 'l17 e2 b2');
  warpVia(s, 6, 2, () => s.player.y < 2 * TILE_SIZE);
  warpVia(s, 12, 1, () => s.player.y > 4.5 * TILE_SIZE);
  assert(moveToTile(s, 13, 5), 'l17 e2 wait exit');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l17 e3 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l17 e3 wait shield');
  assert(moveToTile(s, 3, 4), 'l17 e3 b1');
  assert(moveToTile(s, 6, 4), 'l17 e3 b2');
  assert(moveToTile(s, 6, 7), 'l17 e3 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l17 p ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l17 p wait shield');
  assert(moveToTile(s, 3, 4), 'l17 p b1');
  assert(moveToTile(s, 9, 4), 'l17 p c2');
  assert(moveToTile(s, 10, 4), 'l17 p wait dA');
  assert(waitUntil(s, () => s.doors[0].isOpen, 10), 'l17 p dA open');
  assert(moveToTile(s, 12, 4), 'l17 p in');
  assert(moveToTile(s, 13, 5), 'l17 p exit');
  assert(waitUntil(s, () => s.status === 'won', 5), 'l17 p relay win');
  return s;
});

verifyLevel('l18-infinity-loop', (lvl) => {
  let echoes: EchoRecord[] = [];
  let s = createSimState(lvl, echoes);
  shieldHorizontalBeam(s, 3, 3, 4, false);
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l18 e2 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l18 e2 wait s1');
  assert(moveToTile(s, 3, 4), 'l18 e2 b1');
  assert(moveToTile(s, 5, 4), 'l18 e2 b2');
  warpVia(s, 5, 6, () => s.player.x > 8.5 * TILE_SIZE);
  assert(moveToTile(s, 10, 1), 'l18 e2 pA');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l18 e3 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l18 e3 wait s1');
  assert(moveToTile(s, 3, 4), 'l18 e3 b1');
  assert(moveToTile(s, 6, 4), 'l18 e3 b2');
  warpVia(s, 6, 7, () => s.player.x > 8.5 * TILE_SIZE);
  assert(moveToTile(s, 10, 6), 'l18 e3 pB');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l18 e4 ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l18 e4 wait s1');
  assert(moveToTile(s, 3, 4), 'l18 e4 b1');
  assert(moveToTile(s, 6, 4), 'l18 e4 b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l18 e4 pulse');
  assert(moveToTile(s, 9, 3), 'l18 e4 pC');
  echoes = commitEcho(s, echoes);
  s = createSimState(lvl, echoes);
  assert(moveToTile(s, 3, 3), 'l18 p ready');
  assert(waitUntil(s, () => s.echoes[0].blockingLaser, 3), 'l18 p wait s1');
  assert(moveToTile(s, 3, 4), 'l18 p b1');
  assert(moveToTile(s, 6, 4), 'l18 p b2');
  assert(waitUntil(s, () => s.lasers[1].state === 'off', 5), 'l18 p pulse');
  assert(moveToTile(s, 10, 4), 'l18 p wait dABC');
  assert(waitUntil(s, () => s.doors[0].isOpen, 12), 'l18 p dABC open');
  assert(moveToTile(s, 12, 4), 'l18 p in');
  assert(moveToTile(s, 12, 2), 'l18 p c1');
  assert(moveToTile(s, 12, 6), 'l18 p c2');
  assert(moveToTile(s, 13, 4), 'l18 p exit');
  return s;
});

{
  const l13 = LEVELS.find((l) => l.id === 'l13-mirror-relay')!;
  const s = createSimState(l13);
  moveToTile(s, 1, 4);
  moveToTile(s, 1, 1);
  warpVia(s, 10, 1, () => s.player.x > 11.5 * TILE_SIZE);
  warpVia(s, 12, 6, () => s.player.x < 11 * TILE_SIZE);
  moveToTile(s, 8, 7);
  assert(!s.cores[1].collected, 'L13 anti-cheese: solo player must NOT reach bottom core backwards through portal');
  console.log('PASS test: L13 portal-relay anti-cheese verified (seal door blocked backwards entry)');
}

// Portal hysteresis test: standing still on exit portal for 3.0s must NOT bounce back; stepping off & back re-warps!
{
  const l11 = LEVELS.find((l) => l.id === 'l11-warp-step')!;
  const s = createSimState(l11);
  warpVia(s, 4, 3, () => s.player.x > 6 * TILE_SIZE);
  waitSec(s, 3.0);
  assert(s.player.x > 6 * TILE_SIZE, 'Portal hysteresis: standing on destination portal must NOT bounce back');
  assert(s.portalLockIds['player'] === 'pb2', 'Portal hysteresis: exit lock should remain active while standing on pad');
  assert(moveToTile(s, 8, 3), 'Portal hysteresis: step off destination portal');
  assert(s.portalLockIds['player'] === null, 'Portal hysteresis: stepping off must re-arm portal');
  warpVia(s, 7, 3, () => s.player.x < 5 * TILE_SIZE);
  console.log('PASS test: Portal exit-latch hysteresis verified (no accidental bounce-back)');
}

console.log('\nALL 18 LEVELS & MECHANIC INVARIANTS VERIFIED!');

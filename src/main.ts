import { ChronalAudio } from './audio.ts';
import { buildEchoRecord, createSimState, stepSim, tileCenter } from './engine.ts';
import { DEMO_LEVEL, LEVELS } from './levels.ts';
import { CHANNEL_COLORS, ChronalRenderer, ECHO_COLORS } from './renderer.ts';
import { loadSave, persistSave, recordLevelWin } from './storage.ts';
import { FIXED_DT } from './types.ts';
import type { EchoRecord, InputFrame, SimState } from './types.ts';
import './styles.css';

// ---------- DOM References ----------
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

const hudTop = document.getElementById('hud-top')!;
const hudBottom = document.getElementById('hud-bottom')!;
const hudLevelNum = document.getElementById('hud-level-num')!;
const hudLevelTitle = document.getElementById('hud-level-title')!;
const hudLevelSubtitle = document.getElementById('hud-level-subtitle')!;
const hudHint = document.getElementById('hud-hint')!;
const hudHintMobile = document.getElementById('hud-hint-mobile')!;
const touchControls = document.getElementById('touch-controls')!;
const touchJoystick = document.getElementById('touch-joystick')!;
const touchKnob = document.getElementById('touch-knob')!;
const touchShieldBtn = document.getElementById('touch-shield')!;
const hudCores = document.getElementById('hud-cores')!;
const hudEchoes = document.getElementById('hud-echoes')!;
const hudTimeNow = document.getElementById('hud-time-now')!;
const hudTimeMax = document.getElementById('hud-time-max')!;
const echoPipsEl = document.getElementById('echo-pips')!;
const timelineTracksEl = document.getElementById('timeline-tracks')!;
const timelinePlayheadEl = document.getElementById('timeline-playhead')!;

const eventBanner = document.getElementById('event-banner')!;
const eventBannerTag = document.getElementById('event-banner-tag')!;
const eventBannerText = document.getElementById('event-banner-text')!;

const overlayTitle = document.getElementById('overlay-title')!;
const overlayLevels = document.getElementById('overlay-levels')!;
const overlayPause = document.getElementById('overlay-pause')!;
const overlayWin = document.getElementById('overlay-win')!;
const levelsGrid = document.getElementById('levels-grid')!;
const levelsProgress = document.getElementById('levels-progress')!;
const hudStandbyDot = document.getElementById('hud-standby-dot')!;
const pauseSubtitle = document.getElementById('pause-subtitle')!;

const btnPlay = document.getElementById('btn-play')!;
const btnTitleLevels = document.getElementById('btn-title-levels')!;
const btnLevels = document.getElementById('btn-levels')!;
const btnLevelsClose = document.getElementById('btn-levels-close')!;
const btnPause = document.getElementById('btn-pause')!;
const iconPause = document.getElementById('icon-pause')!;
const iconResume = document.getElementById('icon-resume')!;
const btnPauseResume = document.getElementById('btn-pause-resume')!;
const btnPauseRetry = document.getElementById('btn-pause-retry')!;
const btnPauseLevels = document.getElementById('btn-pause-levels')!;
const btnPauseReset = document.getElementById('btn-pause-reset')!;
const btnHintToggle = document.getElementById('btn-hint-toggle')!;
const btnAudio = document.getElementById('btn-audio')!;
const iconAudioOn = document.getElementById('icon-audio-on')!;
const iconAudioOff = document.getElementById('icon-audio-off')!;
const btnCommit = document.getElementById('btn-commit') as HTMLButtonElement;
const btnRetry = document.getElementById('btn-retry')!;
const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;

const winTitle = document.getElementById('win-title')!;
const winStars = document.getElementById('win-stars')!;
const winEchoes = document.getElementById('win-echoes')!;
const winPar = document.getElementById('win-par')!;
const winTime = document.getElementById('win-time')!;
const winMaxTime = document.getElementById('win-max-time')!;
const btnWinReplay = document.getElementById('btn-win-replay')!;
const btnWinNext = document.getElementById('btn-win-next') as HTMLButtonElement;

// ---------- Live Animated Title Demo ----------
function makeDemoEchoes(): EchoRecord[] {
  const recList: EchoRecord[] = [];
  const walkTo = (st: SimState, gx: number, gy: number) => {
    const c = tileCenter(gx, gy);
    for (let i = 0; i < 240; i++) {
      if (st.status !== 'playing') return;
      const dx = c.x - st.player.x;
      const dy = c.y - st.player.y;
      if (Math.hypot(dx, dy) <= 5) return;
      stepSim(st, {
        ix: Math.abs(dx) <= 2 ? 0 : dx > 0 ? 1 : -1,
        iy: Math.abs(dy) <= 2 ? 0 : dy > 0 ? 1 : -1,
        shield: false,
      });
    }
  };

  // Echo 1: shields the laser right beneath row 3 so Echo 3 can safely cross y=4
  const s1 = createSimState(DEMO_LEVEL);
  walkTo(s1, 3, 3);
  for (let i = 0; i < 12; i++) {
    stepSim(s1, { ix: 0, iy: 1, shield: true });
  }
  recList.push(buildEchoRecord(s1, 1, 0));

  // Echo 2: holds Gold Plate A (6,1)
  const s2 = createSimState(DEMO_LEVEL, recList);
  walkTo(s2, 6, 3);
  walkTo(s2, 6, 1);
  recList.push(buildEchoRecord(s2, 2, 1));

  // Echo 3: waits until Echo 1 shields laser, then crosses to hold Rose Plate B (6,6)
  const s3 = createSimState(DEMO_LEVEL, recList);
  for (let i = 0; i < 60 && !s3.echoes[0].blockingLaser; i++) {
    stepSim(s3, { ix: 0, iy: 0, shield: false });
  }
  walkTo(s3, 6, 3);
  walkTo(s3, 6, 6);
  recList.push(buildEchoRecord(s3, 3, 2));
  return recList;
}

const demoEchoes = makeDemoEchoes();

function createDemoSim(): SimState {
  return createSimState(DEMO_LEVEL, demoEchoes);
}

// ---------- App State ----------
let save = loadSave();
const audio = new ChronalAudio(save.muted);
const renderer = new ChronalRenderer();

type Mode = 'title' | 'playing' | 'won';
let mode: Mode = 'title';
let paused = false;
let waitingForStart = true;
const MOVE_SHIELD_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);
const ignoredHoldKeys = new Set<string>();
let levelIndex = Math.max(0, Math.min(LEVELS.length - 1, save.lastLevelIndex));
let echoes: EchoRecord[] = [];
let sim: SimState = createDemoSim();
let pendingResetTimer = 0;
let pendingResetAction: 'retry' | 'none' = 'none';
let bannerTimer = 0;
let accumulator = 0;
let lastFrameTime = performance.now();
let viewW = window.innerWidth;
let viewH = window.innerHeight;
let nextEchoId = 1;

// Input tracking (keyboard + multi-touch)
const keys = new Set<string>();
const hasTouchCapable = window.matchMedia('(pointer: coarse)').matches;
let touchMode = hasTouchCapable;
let touchIx: -1 | 0 | 1 = 0;
let touchIy: -1 | 0 | 1 = 0;
let touchShield = false;
let joyPointerId: number | null = null;
let shieldPointerId: number | null = null;
let requireFreshTouchMove = false;
let requireFreshTouchShield = false;

function shouldShowTouchControls(): boolean {
  return (
    mode === 'playing' &&
    !paused &&
    overlayLevels.classList.contains('hidden') &&
    (touchMode || viewW <= 780 || (viewH <= 500 && viewW > viewH))
  );
}

function syncTouchVisibility(): void {
  const show = shouldShowTouchControls();
  touchControls.classList.toggle('hidden', !show);
  touchControls.setAttribute('aria-hidden', show ? 'false' : 'true');
}

function resetTouchState(freezeIfHeld = false): void {
  if (freezeIfHeld && (touchIx !== 0 || touchIy !== 0 || joyPointerId !== null)) {
    requireFreshTouchMove = true;
  }
  if (freezeIfHeld && (touchShield || shieldPointerId !== null)) {
    requireFreshTouchShield = true;
  }
  touchIx = 0;
  touchIy = 0;
  touchShield = false;
  joyPointerId = null;
  shieldPointerId = null;
  touchJoystick.classList.remove('active');
  touchShieldBtn.classList.remove('active');
  touchKnob.style.transform = 'translate(0px, 0px)';
}

// ---------- Helpers ----------
function updateAudioIcons(): void {
  iconAudioOn.classList.toggle('hidden', audio.isMuted());
  iconAudioOff.classList.toggle('hidden', !audio.isMuted());
}

function showBanner(tag: string, text: string, variant: 'info' | 'paradox' | 'relay' = 'info', duration = 2.6): void {
  eventBannerTag.textContent = tag;
  eventBannerText.textContent = text;
  eventBanner.classList.remove('hidden', 'paradox', 'relay');
  if (variant !== 'info') eventBanner.classList.add(variant);
  bannerTimer = duration;
}

function hideBanner(): void {
  eventBanner.classList.add('hidden');
  bannerTimer = 0;
}

function resizeCanvas(): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  canvas.width = Math.floor(viewW * dpr);
  canvas.height = Math.floor(viewH * dpr);
  canvas.style.width = `${viewW}px`;
  canvas.style.height = `${viewH}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setPaused(next: boolean): void {
  if (mode !== 'playing') return;
  paused = next;
  iconPause.classList.toggle('hidden', paused);
  iconResume.classList.toggle('hidden', !paused);
  btnPause.classList.toggle('active', paused);
  overlayPause.classList.toggle('hidden', !paused);
  if (paused) {
    keys.clear();
    resetTouchState(false);
    accumulator = 0;
    const tNow = (sim.tick * FIXED_DT).toFixed(1);
    pauseSubtitle.textContent = waitingForStart
      ? '尚未开始计时 · 按 P 或移动以启动'
      : `已冻结在 ${tNow}s / ${sim.level.maxDurationSec.toFixed(1)}s`;
  } else {
    lastFrameTime = performance.now();
  }
  syncTouchVisibility();
  syncLiveHud();
}

function togglePause(): void {
  if (mode !== 'playing' || !overlayLevels.classList.contains('hidden')) return;
  setPaused(!paused);
}

function readInput(): InputFrame {
  const active = (code: string) => keys.has(code) && !ignoredHoldKeys.has(code);
  let ix: -1 | 0 | 1 = 0;
  let iy: -1 | 0 | 1 = 0;
  if (active('KeyA') || active('ArrowLeft')) ix = (ix - 1) as -1 | 0 | 1;
  if (active('KeyD') || active('ArrowRight')) ix = (ix + 1) as -1 | 0 | 1;
  if (active('KeyW') || active('ArrowUp')) iy = (iy - 1) as -1 | 0 | 1;
  if (active('KeyS') || active('ArrowDown')) iy = (iy + 1) as -1 | 0 | 1;
  let shield = active('Space');

  if (!requireFreshTouchMove && (touchIx !== 0 || touchIy !== 0)) {
    ix = touchIx;
    iy = touchIy;
  }
  if (!requireFreshTouchShield && touchShield) {
    shield = true;
  }
  return { ix, iy, shield };
}

function hasActionInput(input: InputFrame): boolean {
  return input.ix !== 0 || input.iy !== 0 || input.shield;
}

// ---------- Level Lifecycle ----------
function startLevel(idx: number, preserveEchoes = false): void {
  levelIndex = (idx + LEVELS.length) % LEVELS.length;
  save = { ...save, lastLevelIndex: levelIndex };
  persistSave(save);
  if (!preserveEchoes) {
    echoes = [];
  }
  const lvl = LEVELS[levelIndex];
  sim = createSimState(lvl, echoes);
  pendingResetTimer = 0;
  pendingResetAction = 'none';
  mode = 'playing';
  paused = false;
  waitingForStart = true;
  accumulator = 0;
  ignoredHoldKeys.clear();
  for (const code of keys) {
    if (MOVE_SHIELD_CODES.has(code)) ignoredHoldKeys.add(code);
  }
  resetTouchState(true);
  renderer.clearEffects();
  renderer.triggerSpawnRipple(sim.player.x, sim.player.y, '#FFFFFF');
  hideBanner();

  iconPause.classList.remove('hidden');
  iconResume.classList.add('hidden');
  btnPause.classList.remove('active');
  overlayTitle.classList.add('hidden');
  overlayLevels.classList.add('hidden');
  overlayPause.classList.add('hidden');
  overlayWin.classList.add('hidden');
  hudTop.classList.remove('hidden');
  hudBottom.classList.remove('hidden');

  syncStaticHud();
  rebuildTimelineTracks();
  syncTouchVisibility();
  syncLiveHud();
}

function commitEcho(): void {
  if (mode !== 'playing' || pendingResetTimer > 0) return;
  const lvl = LEVELS[levelIndex];
  if (echoes.length >= lvl.maxEchoes) {
    showBanner('LIMIT', `已达本关残影上限（${lvl.maxEchoes}），按 Z 撤销上一个或按 X 清空`, 'info', 2.4);
    return;
  }
  if (sim.currentRecording.length < 3) {
    showBanner('EMPTY', '先移动或举盾，再按 E 固化为残影', 'info', 1.8);
    return;
  }

  audio.unlock();
  audio.playCommit();
  const colorIdx = echoes.length % ECHO_COLORS.length;
  const rec = buildEchoRecord(sim, nextEchoId++, colorIdx);
  echoes.push(rec);
  renderer.triggerRewindFlash();
  startLevel(levelIndex, true);
  showBanner(`ECHO #${echoes.length}`, '已固化为残影，时间已回到起点', 'info', 1.8);
}

function retryCurrentLoop(): void {
  if (mode !== 'playing') return;
  audio.unlock();
  audio.playRetry();
  renderer.triggerRewindFlash();
  startLevel(levelIndex, true);
}

function undoLastEcho(): void {
  if (mode !== 'playing') return;
  if (echoes.length === 0) return;
  audio.unlock();
  audio.playRetry();
  echoes.pop();
  renderer.triggerRewindFlash();
  startLevel(levelIndex, true);
  showBanner('UNDO', '已撤销最后一个残影', 'info', 1.6);
}

function fullResetLevel(): void {
  if (mode !== 'playing') return;
  audio.unlock();
  audio.playRetry();
  echoes = [];
  renderer.triggerRewindFlash();
  startLevel(levelIndex, false);
  showBanner('RESET', '已清空全部残影', 'info', 1.6);
}

// ---------- HUD Sync ----------
function syncStaticHud(): void {
  const lvl = LEVELS[levelIndex];
  hudLevelNum.textContent = String(lvl.index).padStart(2, '0');
  hudLevelTitle.textContent = lvl.title;
  hudLevelSubtitle.textContent = lvl.subtitle;
  hudHint.textContent = lvl.hint;
  hudHint.classList.toggle('hidden', !save.showHint || !lvl.hint);
  hudHintMobile.textContent = lvl.hint;
  hudHintMobile.classList.toggle('hidden', !save.showHint || !lvl.hint);
  hudTimeMax.textContent = `${lvl.maxDurationSec.toFixed(1)}s`;

  // Echo capacity pips
  echoPipsEl.innerHTML = '';
  for (let i = 0; i < lvl.maxEchoes; i++) {
    const pip = document.createElement('span');
    pip.className = i < echoes.length ? 'echo-pip used' : 'echo-pip';
    if (i < echoes.length) {
      const col = ECHO_COLORS[echoes[i].colorIndex % ECHO_COLORS.length];
      pip.style.background = col;
      pip.style.color = col;
    }
    echoPipsEl.appendChild(pip);
  }

  btnUndo.disabled = echoes.length === 0;
  btnCommit.disabled = echoes.length >= lvl.maxEchoes;
}

function rebuildTimelineTracks(): void {
  // Remove old lanes while preserving playhead element
  Array.from(timelineTracksEl.querySelectorAll('.timeline-lane')).forEach((el) => el.remove());

  const maxTicks = sim.maxTicks;
  const toPct = (tick: number) => `${Math.max(0, Math.min(100, (tick / maxTicks) * 100)).toFixed(2)}%`;

  if (echoes.length === 0) {
    const lane = document.createElement('div');
    lane.className = 'timeline-lane';
    timelineTracksEl.insertBefore(lane, timelinePlayheadEl);
    return;
  }

  echoes.forEach((rec) => {
    const lane = document.createElement('div');
    lane.className = 'timeline-lane';
    const baseColor = ECHO_COLORS[rec.colorIndex % ECHO_COLORS.length];

    // Active recording bar
    const active = document.createElement('div');
    active.className = 'timeline-lane-active';
    active.style.left = '0%';
    active.style.width = toPct(rec.endTick);
    active.style.background = baseColor;
    lane.appendChild(active);

    // Spans (plate / shield)
    for (const sp of rec.spans) {
      const el = document.createElement('div');
      el.className = 'timeline-span';
      el.style.left = toPct(sp.startTick);
      const wPct = Math.max(0.8, ((sp.endTick - sp.startTick + 1) / maxTicks) * 100);
      el.style.width = `${wPct.toFixed(2)}%`;
      el.style.background = sp.kind === 'plate' && sp.channel ? CHANNEL_COLORS[sp.channel] : baseColor;
      lane.appendChild(el);
    }

    // Event diamond markers (latch / core / relay)
    for (const m of rec.markers) {
      const el = document.createElement('div');
      el.className = 'timeline-marker';
      el.style.left = toPct(m.tick);
      const col =
        m.kind === 'latch' && m.channel
          ? CHANNEL_COLORS[m.channel]
          : m.kind === 'portal'
            ? '#38BDF8'
            : '#FFD166';
      el.style.background = col;
      el.style.color = col;
      lane.appendChild(el);
    }

    timelineTracksEl.insertBefore(lane, timelinePlayheadEl);
  });
}

function syncLiveHud(): void {
  const heldCount = sim.cores.filter((c) => c.holderId === 'player').length;
  hudCores.textContent = `${heldCount}/${sim.cores.length}`;
  hudEchoes.textContent = `${echoes.length}/${sim.level.maxEchoes}`;
  hudTimeNow.textContent = (sim.tick * FIXED_DT).toFixed(1);
  hudStandbyDot.classList.toggle('hidden', (!waitingForStart && !paused) || mode !== 'playing');
  hudStandbyDot.textContent = paused ? '暂停' : '待机';
  const pct = Math.max(0, Math.min(100, (sim.tick / sim.maxTicks) * 100));
  timelinePlayheadEl.style.left = `${pct.toFixed(2)}%`;
}

// ---------- Level Select Modal ----------
function openLevelSelect(): void {
  levelsGrid.innerHTML = '';
  let doneCount = 0;
  LEVELS.forEach((lvl, idx) => {
    const prog = save.levels[lvl.id];
    if (prog?.completed) doneCount++;
    const isPar = prog?.completed && prog.bestEchoes <= lvl.parEchoes;

    const card = document.createElement('button');
    card.className = 'level-card';
    if (idx === levelIndex && mode !== 'title') card.classList.add('active');
    if (prog?.completed) card.classList.add('done');
    card.innerHTML = `
      <div class="level-card-top">
        <span class="level-card-idx">${String(lvl.index).padStart(2, '0')}</span>
        <span class="level-card-star">${prog?.completed ? (isPar ? '★★' : '★') : ''}</span>
      </div>
      <div class="level-card-title">${lvl.title}</div>
      <div class="level-card-tags">${lvl.tags.map((t) => `<span class="tag-chip">${t}</span>`).join('')}</div>
      <div class="level-card-meta">
        <span>推荐 ≤ ${lvl.parEchoes} 残影</span>
        <span>${prog?.completed ? `最佳 ${prog.bestEchoes} / ${prog.bestTimeSec.toFixed(1)}s` : `${lvl.maxDurationSec}s`}</span>
      </div>
    `;
    card.addEventListener('click', () => {
      audio.unlock();
      startLevel(idx, false);
    });
    levelsGrid.appendChild(card);
  });
  levelsProgress.textContent = `${doneCount} / ${LEVELS.length}`;
  overlayLevels.classList.remove('hidden');
  syncTouchVisibility();
}

// ---------- Victory Handling ----------
function handleWin(): void {
  const lvl = LEVELS[levelIndex];
  const clearTime = sim.tick * FIXED_DT;
  const used = echoes.length;
  const isPar = used <= lvl.parEchoes;
  mode = 'won';
  resetTouchState(false);
  syncTouchVisibility();
  save = recordLevelWin(save, lvl.id, used, clearTime);
  persistSave(save);

  winTitle.textContent = levelIndex === LEVELS.length - 1 ? '全实验通关！' : `${lvl.title} · 已稳定`;
  winStars.textContent = isPar ? '★ ★ ★' : '★ ★ ☆';
  winEchoes.textContent = String(used);
  winPar.textContent = isPar ? `达成推荐 (≤ ${lvl.parEchoes})` : `推荐 ≤ ${lvl.parEchoes}`;
  winTime.textContent = `${clearTime.toFixed(1)}s`;
  winMaxTime.textContent = `上限 ${lvl.maxDurationSec.toFixed(1)}s`;
  btnWinNext.textContent = levelIndex === LEVELS.length - 1 ? '返回关卡列表' : '下一关';

  setTimeout(() => {
    if (mode === 'won') overlayWin.classList.remove('hidden');
  }, 420);
}

// ---------- Event Processing ----------
function processSimEvents(): void {
  for (const ev of sim.events) {
    switch (ev.type) {
      case 'plate_down':
        audio.playPlate(true, ev.channel);
        break;
      case 'plate_up':
        audio.playPlate(false, ev.channel);
        break;
      case 'latch_toggle':
        audio.playLatch(ev.channel);
        renderer.triggerSpawnRipple(ev.x, ev.y, ev.channel ? CHANNEL_COLORS[ev.channel] : '#F5B041');
        break;
      case 'door_open':
        audio.playDoor(true);
        break;
      case 'door_close':
        audio.playDoor(false);
        break;
      case 'shield_up':
        audio.playShieldUp();
        break;
      case 'shield_block':
        audio.playShieldBlock();
        renderer.spawnShieldSpark(ev.x, ev.y, -1, 0, '#38D9FF');
        break;
      case 'laser_charge':
        audio.playLaserCharge();
        break;
      case 'core_pickup':
        audio.playCorePickup();
        renderer.triggerCorePickup(ev.x, ev.y);
        break;
      case 'portal_warp':
        audio.playPortalWarp();
        renderer.triggerPortalWarp(ev.x, ev.y, ev.x2 ?? ev.x, ev.y2 ?? ev.y, ev.color ?? '#38BDF8');
        break;
      case 'core_relay':
        audio.playCoreRelay();
        renderer.triggerRelayArc(ev.x - 16, ev.y, sim.player.x, sim.player.y);
        showBanner('RELAY', '核心已从残影交接至本体！', 'relay', 2.0);
        break;
      case 'player_killed':
        audio.playKilled();
        renderer.triggerKillBurst(ev.x, ev.y);
        showBanner('TERMINATED', ev.message ?? '本回合失败，自动重录中…', 'paradox', 2.1);
        pendingResetTimer = 0.88;
        pendingResetAction = 'retry';
        break;
      case 'paradox':
        audio.playParadox();
        renderer.triggerParadoxFlash(ev.x, ev.y);
        showBanner(ev.tag ?? 'PARADOX', ev.message ?? '时间线坍缩，请调整本回合操作', 'paradox', 2.8);
        pendingResetTimer = 1.25;
        pendingResetAction = 'retry';
        break;
      case 'time_up':
        if (echoes.length < sim.level.maxEchoes) {
          audio.playCommit();
          const colorIdx = echoes.length % ECHO_COLORS.length;
          echoes.push(buildEchoRecord(sim, nextEchoId++, colorIdx));
          renderer.triggerRewindFlash();
          const nextNum = echoes.length;
          startLevel(levelIndex, true);
          showBanner('LOOP END', `时间到达上限，已自动固化为残影 #${nextNum}`, 'info', 2.1);
        } else {
          audio.playRetry();
          showBanner('TIME UP', '时间到达上限（已满残影），自动重录本回合', 'info', 2.0);
          pendingResetTimer = 0.6;
          pendingResetAction = 'retry';
        }
        break;
      case 'win':
        audio.playWin();
        renderer.triggerWinBurst(ev.x, ev.y);
        handleWin();
        break;
    }
  }
}

// ---------- Main Loop ----------
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrameTime) / 1000));
  lastFrameTime = now;

  renderer.update(paused ? 0 : dt);

  if (bannerTimer > 0 && !paused) {
    bannerTimer -= dt;
    if (bannerTimer <= 0) hideBanner();
  }

  if (mode === 'title') {
    accumulator += dt;
    while (accumulator >= FIXED_DT) {
      accumulator -= FIXED_DT;
      // Autonomous looping title background demo player
      const t = sim.tick * FIXED_DT;
      let input: InputFrame = { ix: 0, iy: 0, shield: false };
      if (t > 2.2 && t < 6.0) {
        const tx = tileCenter(11, 3).x;
        input = { ix: sim.player.x < tx - 4 ? 1 : 0, iy: 0, shield: false };
      }
      stepSim(sim, input);
      for (const ev of sim.events) {
        if (ev.type === 'shield_block') renderer.spawnShieldSpark(ev.x, ev.y, -1, 0, '#38D9FF');
        if (ev.type === 'core_pickup') renderer.triggerCorePickup(ev.x, ev.y);
        if (ev.type === 'win') renderer.triggerWinBurst(ev.x, ev.y);
      }
      if (sim.status !== 'playing' || sim.tick > 360) {
        sim = createDemoSim();
      }
    }
  } else if (mode === 'playing') {
    if (pendingResetTimer > 0) {
      pendingResetTimer -= dt;
      if (pendingResetTimer <= 0 && pendingResetAction === 'retry') {
        pendingResetAction = 'none';
        renderer.triggerRewindFlash();
        startLevel(levelIndex, true);
      }
    } else if (!paused && overlayLevels.classList.contains('hidden')) {
      const currentInput = readInput();
      if (waitingForStart) {
        if (hasActionInput(currentInput)) {
          waitingForStart = false;
          accumulator = FIXED_DT; // Process first frame of movement with zero latency
        } else {
          accumulator = 0;
        }
      }
      if (!waitingForStart) {
        accumulator += dt;
        while (accumulator >= FIXED_DT) {
          accumulator -= FIXED_DT;
          stepSim(sim, readInput());
          processSimEvents();
          if (sim.status !== 'playing') {
            accumulator = 0;
            break;
          }
        }
      }
      syncLiveHud();
    }
  }

  const showControls = shouldShowTouchControls();
  let insets = { top: 68, bottom: 112, left: 16, right: 16 };
  if (mode === 'title') {
    insets = { top: 0, bottom: 0, left: 0, right: 0 };
  } else if (viewH <= 500 && viewW > viewH) {
    // Landscape phone: virtual controls flank the board
    insets = { top: 48, bottom: 84, left: showControls ? 116 : 12, right: showControls ? 116 : 12 };
  } else if (viewW <= 680) {
    // Portrait phone: board sits cleanly above virtual joystick & shield button
    const hasHint = save.showHint && Boolean(LEVELS[levelIndex]?.hint);
    insets = { top: hasHint ? 98 : 54, bottom: showControls ? 240 : 112, left: 6, right: 6 };
  } else if (showControls) {
    insets = { top: 96, bottom: 232, left: 16, right: 16 };
  }
  renderer.render(ctx, viewW, viewH, sim, insets);

  requestAnimationFrame(frame);
}

// ---------- Wire Events ----------
window.addEventListener('resize', () => {
  resizeCanvas();
  syncTouchVisibility();
});

// Detect first real touch input so hybrid devices smoothly reveal virtual controls
window.addEventListener(
  'touchstart',
  () => {
    if (!touchMode) {
      touchMode = true;
      syncTouchVisibility();
    }
    audio.unlock();
  },
  { passive: true },
);

// Virtual Joystick (Pointer Events for simultaneous multi-touch!)
const JOY_MAX_RADIUS = 34;
const JOY_DEADZONE = 9;

function updateJoystickFromPointer(clientX: number, clientY: number): void {
  const rect = touchJoystick.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5;
  const cy = rect.top + rect.height * 0.5;
  const rawDx = clientX - cx;
  const rawDy = clientY - cy;
  const dist = Math.hypot(rawDx, rawDy);
  const clamped = Math.min(JOY_MAX_RADIUS, dist);
  const ang = Math.atan2(rawDy, rawDx);
  const kx = dist > 0.5 ? Math.cos(ang) * clamped : 0;
  const ky = dist > 0.5 ? Math.sin(ang) * clamped : 0;
  touchKnob.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;

  if (dist < JOY_DEADZONE) {
    touchIx = 0;
    touchIy = 0;
  } else {
    const nx = rawDx / dist;
    const ny = rawDy / dist;
    touchIx = Math.abs(nx) < 0.36 ? 0 : nx > 0 ? 1 : -1;
    touchIy = Math.abs(ny) < 0.36 ? 0 : ny > 0 ? 1 : -1;
  }
}

touchJoystick.addEventListener('pointerdown', (e) => {
  if (joyPointerId !== null) return;
  e.preventDefault();
  audio.unlock();
  requireFreshTouchMove = false;
  joyPointerId = e.pointerId;
  touchJoystick.setPointerCapture(e.pointerId);
  touchJoystick.classList.add('active');
  updateJoystickFromPointer(e.clientX, e.clientY);
});

touchJoystick.addEventListener('pointermove', (e) => {
  if (e.pointerId !== joyPointerId) return;
  e.preventDefault();
  updateJoystickFromPointer(e.clientX, e.clientY);
});

const releaseJoystick = (e: PointerEvent) => {
  if (e.pointerId !== joyPointerId) return;
  joyPointerId = null;
  touchIx = 0;
  touchIy = 0;
  requireFreshTouchMove = false;
  touchJoystick.classList.remove('active');
  touchKnob.style.transform = 'translate(0px, 0px)';
};
touchJoystick.addEventListener('pointerup', releaseJoystick);
touchJoystick.addEventListener('pointercancel', releaseJoystick);

// Virtual Shield Button (multi-touch hold!)
touchShieldBtn.addEventListener('pointerdown', (e) => {
  if (shieldPointerId !== null) return;
  e.preventDefault();
  audio.unlock();
  requireFreshTouchShield = false;
  shieldPointerId = e.pointerId;
  touchShield = true;
  touchShieldBtn.setPointerCapture(e.pointerId);
  touchShieldBtn.classList.add('active');
});

const releaseShield = (e: PointerEvent) => {
  if (e.pointerId !== shieldPointerId) return;
  shieldPointerId = null;
  touchShield = false;
  requireFreshTouchShield = false;
  touchShieldBtn.classList.remove('active');
};
touchShieldBtn.addEventListener('pointerup', releaseShield);
touchShieldBtn.addEventListener('pointercancel', releaseShield);

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  keys.add(e.code);
  audio.unlock();

  if (e.repeat) return;

  if (e.code === 'KeyM') {
    audio.setMuted(!audio.isMuted());
    save = { ...save, muted: audio.isMuted() };
    persistSave(save);
    updateAudioIcons();
    return;
  }

  if (e.code === 'Escape') {
    if (!overlayLevels.classList.contains('hidden')) {
      overlayLevels.classList.add('hidden');
      return;
    }
    if (mode === 'playing') {
      togglePause();
      return;
    }
  }

  if (mode === 'won') {
    if (e.code === 'Enter' || e.code === 'Space') {
      if (levelIndex === LEVELS.length - 1) {
        overlayWin.classList.add('hidden');
        openLevelSelect();
      } else {
        startLevel(levelIndex + 1, false);
      }
    }
    return;
  }

  if (mode === 'playing' && overlayLevels.classList.contains('hidden')) {
    if (e.code === 'KeyP') {
      togglePause();
      return;
    }
    if (paused && (e.code === 'Enter' || e.code === 'Space')) {
      setPaused(false);
      return;
    }
    if (e.code === 'KeyR') retryCurrentLoop();
    else if (e.code === 'KeyX') fullResetLevel();
    else if (e.code === 'KeyL') {
      setPaused(false);
      openLevelSelect();
    } else if (e.code === 'KeyH') {
      save = { ...save, showHint: !save.showHint };
      persistSave(save);
      syncStaticHud();
    } else if (!paused) {
      if (e.code === 'KeyE') commitEcho();
      else if (e.code === 'KeyZ') undoLastEcho();
    }
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  ignoredHoldKeys.delete(e.code);
});

window.addEventListener('blur', () => {
  keys.clear();
  ignoredHoldKeys.clear();
});

btnPlay.addEventListener('click', () => {
  audio.unlock();
  startLevel(levelIndex, false);
});

btnTitleLevels.addEventListener('click', () => {
  audio.unlock();
  openLevelSelect();
});

btnLevels.addEventListener('click', () => {
  audio.unlock();
  setPaused(false);
  openLevelSelect();
});

btnLevelsClose.addEventListener('click', () => {
  overlayLevels.classList.add('hidden');
  syncTouchVisibility();
});

btnPause.addEventListener('click', () => {
  audio.unlock();
  togglePause();
});

btnPauseResume.addEventListener('click', () => {
  audio.unlock();
  setPaused(false);
});

btnPauseRetry.addEventListener('click', () => {
  retryCurrentLoop();
});

btnPauseLevels.addEventListener('click', () => {
  setPaused(false);
  openLevelSelect();
});

btnPauseReset.addEventListener('click', () => {
  fullResetLevel();
});

btnHintToggle.addEventListener('click', () => {
  save = { ...save, showHint: !save.showHint };
  persistSave(save);
  syncStaticHud();
});

btnAudio.addEventListener('click', () => {
  audio.setMuted(!audio.isMuted());
  save = { ...save, muted: audio.isMuted() };
  persistSave(save);
  updateAudioIcons();
  audio.unlock();
});

btnCommit.addEventListener('click', commitEcho);
btnRetry.addEventListener('click', retryCurrentLoop);
btnUndo.addEventListener('click', undoLastEcho);
btnReset.addEventListener('click', fullResetLevel);

btnWinReplay.addEventListener('click', () => {
  startLevel(levelIndex, false);
});

btnWinNext.addEventListener('click', () => {
  if (levelIndex === LEVELS.length - 1) {
    overlayWin.classList.add('hidden');
    openLevelSelect();
  } else {
    startLevel(levelIndex + 1, false);
  }
});

// Boot
resizeCanvas();
updateAudioIcons();
requestAnimationFrame(frame);

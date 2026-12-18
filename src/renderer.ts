import { getShieldCenter, getTileKind, SHIELD_DOME_RADIUS, tileCenter } from './engine.ts';
import { FIXED_DT, PLAYER_RADIUS, TILE_SIZE } from './types.ts';
import type { ActorState, ChannelId, Direction, SimState, Vec2 } from './types.ts';

export const CHANNEL_COLORS: Record<ChannelId, string> = {
  A: '#F5B041', // Amber Gold
  B: '#FF5C8A', // Coral Rose
  C: '#2EE6A6', // Emerald Mint
};

export const ECHO_COLORS = [
  '#38D9FF', // #1 Electric Cyan
  '#A78BFA', // #2 Soft Violet
  '#34D399', // #3 Mint Seafoam
  '#FDBA74', // #4 Warm Peach
  '#F472B6', // #5 Sky Rose
];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'ring' | 'shard' | 'dot';
}

interface ArcEffect {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  life: number;
  maxLife: number;
  color: string;
}

export class ChronalRenderer {
  private particles: Particle[] = [];
  private arcs: ArcEffect[] = [];
  private shakeMag = 0;
  private rewindFlash = 0;
  private paradoxFlash = 0;
  private time = 0;
  private lastLayout = { scale: 1, offsetX: 0, offsetY: 0 };

  public triggerRewindFlash(): void {
    this.rewindFlash = 1;
    this.shakeMag = Math.max(this.shakeMag, 3.5);
  }

  public triggerParadoxFlash(x: number, y: number): void {
    this.paradoxFlash = 1;
    this.shakeMag = Math.max(this.shakeMag, 12);
    this.spawnRing(x, y, '#FF4D6D', 88, 0.55);
    for (let i = 0; i < 28; i++) {
      const ang = (Math.PI * 2 * i) / 28 + Math.random() * 0.2;
      const spd = 90 + Math.random() * 210;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
        size: 3 + Math.random() * 4.5,
        color: i % 2 === 0 ? '#FF4D6D' : '#FFF1F3',
        kind: 'shard',
      });
    }
  }

  public triggerKillBurst(x: number, y: number): void {
    this.shakeMag = Math.max(this.shakeMag, 9);
    this.spawnRing(x, y, '#FF5C7C', 58, 0.4);
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        size: 2.5 + Math.random() * 3,
        color: i % 3 === 0 ? '#FFFFFF' : '#FF5C7C',
        kind: 'spark',
      });
    }
  }

  public triggerSpawnRipple(x: number, y: number, color = '#38D9FF'): void {
    this.spawnRing(x, y, color, 54, 0.42);
  }

  public triggerPortalWarp(ax: number, ay: number, bx: number, by: number, color = '#38BDF8'): void {
    this.spawnRing(ax, ay, color, 46, 0.34);
    this.spawnRing(bx, by, color, 54, 0.4);
    for (let i = 0; i < 10; i++) {
      const ang = (Math.PI * 2 * i) / 10;
      this.particles.push({
        x: bx,
        y: by,
        vx: Math.cos(ang) * (50 + Math.random() * 55),
        vy: Math.sin(ang) * (50 + Math.random() * 55),
        life: 0.28,
        maxLife: 0.28,
        size: 2.2,
        color,
        kind: 'dot',
      });
    }
  }

  public triggerRelayArc(ax: number, ay: number, bx: number, by: number): void {
    this.arcs.push({ ax, ay, bx, by, life: 0.36, maxLife: 0.36, color: '#FFD166' });
    this.spawnRing((ax + bx) * 0.5, (ay + by) * 0.5, '#FFD166', 50, 0.38);
    this.shakeMag = Math.max(this.shakeMag, 3);
  }

  public triggerCorePickup(x: number, y: number): void {
    this.spawnRing(x, y, '#5EF2FF', 48, 0.4);
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * (65 + Math.random() * 60),
        vy: Math.sin(ang) * (65 + Math.random() * 60),
        life: 0.35,
        maxLife: 0.35,
        size: 2.4,
        color: i % 2 === 0 ? '#FFD166' : '#5EF2FF',
        kind: 'dot',
      });
    }
  }

  public triggerWinBurst(x: number, y: number): void {
    this.shakeMag = Math.max(this.shakeMag, 6);
    this.spawnRing(x, y, '#FFD166', 110, 0.65);
    this.spawnRing(x, y, '#38D9FF', 78, 0.5);
    for (let i = 0; i < 32; i++) {
      const ang = (Math.PI * 2 * i) / 32 + Math.random() * 0.15;
      const spd = 80 + Math.random() * 200;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.6 + Math.random() * 0.4,
        maxLife: 1.0,
        size: 2.5 + Math.random() * 3.5,
        color: ['#FFD166', '#38D9FF', '#2EE6A6', '#FFFFFF'][i % 4],
        kind: 'dot',
      });
    }
  }

  public spawnShieldSpark(x: number, y: number, nx: number, ny: number, color: string): void {
    for (let i = 0; i < 2; i++) {
      const spread = (Math.random() - 0.5) * 1.4;
      const base = Math.atan2(ny, nx) + spread;
      const spd = 65 + Math.random() * 145;
      this.particles.push({
        x,
        y,
        vx: Math.cos(base) * spd,
        vy: Math.sin(base) * spd,
        life: 0.16 + Math.random() * 0.16,
        maxLife: 0.32,
        size: 1.8 + Math.random() * 2.2,
        color: Math.random() < 0.4 ? '#FFFFFF' : color,
        kind: 'spark',
      });
    }
  }

  private spawnRing(x: number, y: number, color: string, size: number, duration: number): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: duration,
      maxLife: duration,
      size,
      color,
      kind: 'ring',
    });
  }

  public update(dt: number): void {
    this.time += dt;
    this.shakeMag *= Math.pow(0.001, dt);
    if (this.shakeMag < 0.1) this.shakeMag = 0;
    this.rewindFlash = Math.max(0, this.rewindFlash - dt * 2.6);
    this.paradoxFlash = Math.max(0, this.paradoxFlash - dt * 1.7);

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      if (p.kind !== 'ring') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
      }
    }

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i].life -= dt;
      if (this.arcs[i].life <= 0) this.arcs.splice(i, 1);
    }
  }

  public clearEffects(): void {
    this.particles = [];
    this.arcs = [];
    this.shakeMag = 0;
  }

  public render(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    state: SimState,
    insets: { top: number; bottom: number; left: number; right: number },
  ): void {
    // 1. Deep Drafting Table Background
    const bgGrad = ctx.createRadialGradient(
      viewW * 0.5,
      viewH * 0.45,
      40,
      viewW * 0.5,
      viewH * 0.5,
      Math.max(viewW, viewH) * 0.72,
    );
    bgGrad.addColorStop(0, '#162033');
    bgGrad.addColorStop(0.6, '#0E1422');
    bgGrad.addColorStop(1, '#080B13');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, viewW, viewH);

    // Subtle full-bleed background drafting grid
    ctx.save();
    ctx.strokeStyle = 'rgba(130, 175, 225, 0.035)';
    ctx.lineWidth = 1;
    const step = 48;
    ctx.beginPath();
    for (let x = (viewW * 0.5) % step; x < viewW; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, viewH);
    }
    for (let y = (viewH * 0.5) % step; y < viewH; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(viewW, y);
    }
    ctx.stroke();
    ctx.restore();

    // Compute centered board transform with HUD safe margins
    const availW = Math.max(200, viewW - insets.left - insets.right);
    const availH = Math.max(180, viewH - insets.top - insets.bottom);
    const pad = 28;
    const scale = Math.min((availW - pad * 2) / state.widthPx, (availH - pad * 2) / state.heightPx, 1.38);
    const boardW = state.widthPx * scale;
    const boardH = state.heightPx * scale;
    const shakeX = this.shakeMag > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const shakeY = this.shakeMag > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const offsetX = insets.left + (availW - boardW) * 0.5 + shakeX;
    const offsetY = insets.top + (availH - boardH) * 0.5 + shakeY;
    this.lastLayout = { scale, offsetX, offsetY };

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // Outer drafting board frame shadow & border ticks
    this.drawBoardFrame(ctx, state);

    // 2. Floor Tiles
    this.drawFloors(ctx, state);

    // 3. Logic Wiring Traces (under entities so cables read crisply like a circuit board)
    this.drawWiring(ctx, state);

    // 4. Spawn Marker, Exit Portal, Plates, Chronal Portals, Floor Hint Marks
    this.drawSpawnAndExit(ctx, state);
    this.drawPortals(ctx, state);
    this.drawPlates(ctx, state);
    this.drawFloorHintMarks(ctx, state);

    // 5. Cast Wall Shadows onto floor
    this.drawWallShadows(ctx, state);

    // 6. Grates, Walls, Doors
    this.drawGratesAndWalls(ctx, state);
    this.drawDoors(ctx, state);

    // 7. Echo Path Ribbons (past solid + future dotted preview!)
    this.drawEchoRibbons(ctx, state);

    // 8. Laser Emitters & Beams
    this.drawLasers(ctx, state);

    // 9. Actors (Echoes first, Present Player on top!)
    for (const echo of state.echoes) {
      this.drawActor(ctx, echo, state);
    }
    if (state.player.alive) {
      this.drawActor(ctx, state.player, state);
    }

    // 10. Paradox Divergence Tethers
    this.drawDivergenceTethers(ctx, state);

    // 11. Cores (ground or floating above holder)
    this.drawCores(ctx, state);

    // 12. Relay Arcs & Particles + Unclipped Floor Hint Labels
    this.drawArcsAndParticles(ctx);
    this.drawFloorHintLabels(ctx, state);

    ctx.restore();

    // 13. Fullscreen Flash Overlays (Rewind / Paradox)
    if (this.rewindFlash > 0.01) {
      ctx.save();
      ctx.fillStyle = `rgba(56, 217, 255, ${this.rewindFlash * 0.18})`;
      ctx.fillRect(0, 0, viewW, viewH);
      // Subtle horizontal scan bands
      ctx.fillStyle = `rgba(255, 255, 255, ${this.rewindFlash * 0.08})`;
      for (let y = 0; y < viewH; y += 10) {
        ctx.fillRect(0, y, viewW, 2);
      }
      ctx.restore();
    }

    if (this.paradoxFlash > 0.01) {
      ctx.save();
      const pGrad = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        viewH * 0.15,
        viewW * 0.5,
        viewH * 0.5,
        Math.max(viewW, viewH) * 0.65,
      );
      pGrad.addColorStop(0, `rgba(255, 77, 109, ${this.paradoxFlash * 0.05})`);
      pGrad.addColorStop(1, `rgba(255, 45, 85, ${this.paradoxFlash * 0.36})`);
      ctx.fillStyle = pGrad;
      ctx.fillRect(0, 0, viewW, viewH);
      ctx.restore();
    }

    // Quiet reference keeping lastLayout used
    void this.lastLayout;
  }

  private drawBoardFrame(ctx: CanvasRenderingContext2D, state: SimState): void {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.58)';
    ctx.shadowBlur = 42;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = '#0D1320';
    this.roundRect(ctx, -6, -6, state.widthPx + 12, state.heightPx + 12, 12);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(130, 175, 230, 0.18)';
    ctx.lineWidth = 1.5;
    this.roundRect(ctx, -6, -6, state.widthPx + 12, state.heightPx + 12, 12);
    ctx.stroke();

    // Subtle ruler index ticks along top & left margins
    ctx.fillStyle = 'rgba(148, 179, 214, 0.32)';
    ctx.font = '500 10px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    for (let gx = 0; gx < state.widthTiles; gx++) {
      ctx.fillText(String(gx + 1).padStart(2, '0'), (gx + 0.5) * TILE_SIZE, -11);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let gy = 0; gy < state.heightTiles; gy++) {
      ctx.fillText(String.fromCharCode(65 + gy), -12, (gy + 0.5) * TILE_SIZE);
    }
    ctx.restore();
  }

  private drawFloors(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (let gy = 0; gy < state.heightTiles; gy++) {
      for (let gx = 0; gx < state.widthTiles; gx++) {
        const x = gx * TILE_SIZE;
        const y = gy * TILE_SIZE;
        const kind = getTileKind(state.level, gx, gy);
        if (kind === 'wall') continue;

        ctx.fillStyle = (gx + gy) % 2 === 0 ? '#111827' : '#131B2C';
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);

        // Delicate recessed panel outline
        ctx.strokeStyle = 'rgba(148, 184, 224, 0.065)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);

        // Tiny blueprint crosshair dot at corner
        ctx.fillStyle = 'rgba(148, 184, 224, 0.14)';
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
  }

  private drawWallShadows(ctx: CanvasRenderingContext2D, state: SimState): void {
    ctx.save();
    for (let gy = 0; gy < state.heightTiles; gy++) {
      for (let gx = 0; gx < state.widthTiles; gx++) {
        if (getTileKind(state.level, gx, gy) === 'wall') continue;
        const x = gx * TILE_SIZE;
        const y = gy * TILE_SIZE;
        if (getTileKind(state.level, gx, gy - 1) === 'wall') {
          const g = ctx.createLinearGradient(0, y, 0, y + 16);
          g.addColorStop(0, 'rgba(3, 6, 12, 0.5)');
          g.addColorStop(1, 'rgba(3, 6, 12, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, TILE_SIZE, 16);
        }
        if (getTileKind(state.level, gx - 1, gy) === 'wall') {
          const g = ctx.createLinearGradient(x, 0, x + 12, 0);
          g.addColorStop(0, 'rgba(3, 6, 12, 0.36)');
          g.addColorStop(1, 'rgba(3, 6, 12, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(x, y, 12, TILE_SIZE);
        }
      }
    }
    ctx.restore();
  }

  private drawWiring(ctx: CanvasRenderingContext2D, state: SimState): void {
    const drawTrace = (ax: number, ay: number, bx: number, by: number, color: string, active: boolean, inverted = false, laneOffset = 0) => {
      const midX = (ax + bx) * 0.5 + laneOffset;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // Dark trench bed
      ctx.strokeStyle = 'rgba(5, 8, 16, 0.72)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(midX, ay);
      ctx.lineTo(midX, by);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Colored wire
      ctx.strokeStyle = active ? color : `${color}40`;
      ctx.lineWidth = active ? 2.6 : 1.7;
      if (inverted) ctx.setLineDash([7, 5]);
      if (active) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 9;
      }
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(midX, ay);
      ctx.lineTo(midX, by);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Animated energy pulse dashes along active wire
      if (active) {
        ctx.setLineDash([6, 18]);
        ctx.lineDashOffset = -this.time * 48;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.4;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(midX, ay);
        ctx.lineTo(midX, by);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
      ctx.restore();
    };

    // Plate -> Door links
    for (const door of state.doors) {
      const dc = tileCenter(door.def.gx, door.def.gy);
      door.def.channels.forEach((ch, idx) => {
        const plate = state.plates.find((p) => p.def.channel === ch);
        if (!plate) return;
        const pc = tileCenter(plate.def.gx, plate.def.gy);
        const laneOffset = (idx - (door.def.channels.length - 1) * 0.5) * 14;
        drawTrace(pc.x, pc.y, dc.x, dc.y, CHANNEL_COLORS[ch], state.channels[ch], Boolean(door.def.inverted), laneOffset);
      });
    }

    // Plate -> Laser links
    for (const laser of state.lasers) {
      if (!laser.def.channel) continue;
      const ch = laser.def.channel;
      const plate = state.plates.find((p) => p.def.channel === ch);
      if (!plate) continue;
      const pc = tileCenter(plate.def.gx, plate.def.gy);
      const lc = tileCenter(laser.def.gx, laser.def.gy);
      drawTrace(pc.x, pc.y, lc.x, lc.y, CHANNEL_COLORS[ch], state.channels[ch], !laser.def.invertControl, -10);
    }
  }

  private drawSpawnAndExit(ctx: CanvasRenderingContext2D, state: SimState): void {
    // Spawn anchor ring
    const sp = tileCenter(state.level.spawn.gx, state.level.spawn.gy);
    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.strokeStyle = 'rgba(220, 240, 255, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, 21, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(220, 240, 255, 0.05)';
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Exit Chronal Anchor Portal
    const ex = tileCenter(state.level.exit.gx, state.level.exit.gy);
    const active = state.exitOpen;
    ctx.save();
    ctx.translate(ex.x, ex.y);

    if (active) {
      const aura = ctx.createRadialGradient(0, 0, 6, 0, 0, 44);
      aura.addColorStop(0, 'rgba(255, 215, 102, 0.45)');
      aura.addColorStop(0.55, 'rgba(56, 217, 255, 0.22)');
      aura.addColorStop(1, 'rgba(56, 217, 255, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, Math.PI * 2);
      ctx.fill();
    }

    // Outer rotating frame
    ctx.save();
    ctx.rotate(this.time * (active ? 1.5 : 0.3));
    ctx.strokeStyle = active ? '#FFD166' : 'rgba(148, 179, 214, 0.32)';
    ctx.lineWidth = active ? 2.8 : 2;
    ctx.setLineDash(active ? [12, 6] : [5, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Inner counter-rotating ring
    ctx.save();
    ctx.rotate(-this.time * (active ? 2.2 : 0.45));
    ctx.strokeStyle = active ? '#38D9FF' : 'rgba(148, 179, 214, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 1.45);
    ctx.stroke();
    ctx.restore();

    // Core slots indicator dots inside dormant exit
    const total = state.cores.length;
    const held = state.cores.filter((c) => c.holderId === 'player').length;
    if (!active && total > 0) {
      for (let i = 0; i < total; i++) {
        const px = (i - (total - 1) * 0.5) * 12;
        ctx.fillStyle = i < held ? '#FFD166' : 'rgba(148, 179, 214, 0.25)';
        ctx.beginPath();
        ctx.moveTo(px, -4.5);
        ctx.lineTo(px + 4, 0);
        ctx.lineTo(px, 4.5);
        ctx.lineTo(px - 4, 0);
        ctx.closePath();
        ctx.fill();
      }
    } else if (active) {
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFD166';
      ctx.shadowBlur = 12;
      const r = 7 + Math.sin(this.time * 6) * 1.8;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private drawPortals(ctx: CanvasRenderingContext2D, state: SimState): void {
    const portals = state.level.portals ?? [];
    if (portals.length === 0) return;

    const palette: Record<string, string> = {
      blue: '#38BDF8',
      orange: '#FB923C',
      violet: '#C084FC',
    };

    for (const p of portals) {
      const c = tileCenter(p.gx, p.gy);
      const col = palette[p.pair] ?? '#38BDF8';
      const active = !p.channel || state.channels[p.channel];
      const disarmedForPlayer = state.portalLockIds['player'] === p.id;

      ctx.save();
      ctx.translate(c.x, c.y);

      if (active) {
        const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 30);
        g.addColorStop(0, `${col}${disarmedForPlayer ? '28' : '55'}`);
        g.addColorStop(0.6, `${col}${disarmedForPlayer ? '0C' : '1E'}`);
        g.addColorStop(1, `${col}00`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, Math.PI * 2);
        ctx.fill();
      }

      const spinSpeed = !active ? 0.3 : disarmedForPlayer ? 0.55 : 2.3;
      ctx.rotate(this.time * (p.pair === 'orange' ? -spinSpeed : spinSpeed));
      ctx.strokeStyle = active ? (disarmedForPlayer ? `${col}88` : col) : `${col}44`;
      ctx.lineWidth = active ? (disarmedForPlayer ? 1.9 : 2.6) : 1.6;
      ctx.setLineDash(disarmedForPlayer ? [6, 8] : [11, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, 21, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(-this.time * (active ? (disarmedForPlayer ? 0.9 : 4.1) : 0.5));
      ctx.setLineDash([]);
      ctx.strokeStyle = active ? (disarmedForPlayer ? 'rgba(255,255,255,0.45)' : '#FFFFFF') : `${col}33`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 1.35);
      ctx.stroke();

      ctx.fillStyle = active ? `${col}${disarmedForPlayer ? '38' : '88'}` : `${col}18`;
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawPlates(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (const plate of state.plates) {
      const c = tileCenter(plate.def.gx, plate.def.gy);
      const color = CHANNEL_COLORS[plate.def.channel];
      const active = plate.def.kind === 'hold' ? plate.pressed : plate.latchOn;
      ctx.save();
      ctx.translate(c.x, c.y);

      if (plate.glow > 0.05) {
        const g = ctx.createRadialGradient(0, 0, 8, 0, 0, 42);
        g.addColorStop(0, `${color}${Math.round(plate.glow * 75).toString(16).padStart(2, '0')}`);
        g.addColorStop(1, `${color}00`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 42, 0, Math.PI * 2);
        ctx.fill();
      }

      if (plate.def.kind === 'hold') {
        // Square chamfered pressure plate
        ctx.fillStyle = '#0A0F1A';
        this.roundRect(ctx, -24, -24, 48, 48, 8);
        ctx.fill();
        ctx.strokeStyle = active ? color : `${color}66`;
        ctx.lineWidth = 2;
        ctx.stroke();

        const inset = active ? 2 : 0;
        ctx.fillStyle = active ? `${color}48` : `${color}18`;
        this.roundRect(ctx, -19 + inset, -19 + inset, 38 - inset * 2, 38 - inset * 2, 6);
        ctx.fill();

        this.drawChannelGlyph(ctx, plate.def.channel, 0, 0, active ? '#FFFFFF' : color, 8.5);
      } else {
        // Circular Latch Toggle Button
        ctx.fillStyle = '#0A0F1A';
        ctx.beginPath();
        ctx.arc(0, 0, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = active ? color : `${color}66`;
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Outer toggle arc ticks
        ctx.save();
        ctx.rotate(active ? Math.PI * 0.5 : 0);
        ctx.strokeStyle = active ? '#FFFFFF' : color;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, 17, -0.7, 0.7);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 17, Math.PI - 0.7, Math.PI + 0.7);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = active ? color : `${color}22`;
        ctx.beginPath();
        ctx.arc(0, 0, 11.5, 0, Math.PI * 2);
        ctx.fill();

        this.drawChannelGlyph(ctx, plate.def.channel, 0, 0, active ? '#0A0F1A' : color, 6.2);
      }

      ctx.restore();
    }
  }

  private drawChannelGlyph(
    ctx: CanvasRenderingContext2D,
    ch: ChannelId,
    x: number,
    y: number,
    color: string,
    r: number,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ch === 'A') {
      // Diamond
      ctx.moveTo(0, -r);
      ctx.lineTo(r, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r, 0);
      ctx.closePath();
    } else if (ch === 'B') {
      // Triangle
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.95, r * 0.78);
      ctx.lineTo(-r * 0.95, r * 0.78);
      ctx.closePath();
    } else {
      // Hexagon
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i - Math.PI / 6;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  private drawFloorHintMarks(ctx: CanvasRenderingContext2D, state: SimState): void {
    const hints = state.level.floorHints;
    if (!hints || hints.length === 0) return;

    ctx.save();
    for (const h of hints) {
      if (h.icon !== 'shield' || !h.dir) continue;
      const c = tileCenter(h.gx, h.gy);
      const pulse = 0.68 + Math.sin(this.time * 3.5) * 0.25;

      // Draw gentle target ring + facing arrow
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.strokeStyle = `rgba(56, 217, 255, ${0.42 * pulse})`;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      const ang =
        h.dir === 'right' ? 0 : h.dir === 'left' ? Math.PI : h.dir === 'down' ? Math.PI / 2 : -Math.PI / 2;
      ctx.rotate(ang);
      ctx.fillStyle = `rgba(56, 217, 255, ${0.75 * pulse})`;
      ctx.beginPath();
      ctx.moveTo(26, 0);
      ctx.lineTo(15, -7);
      ctx.lineTo(15, 7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  private drawFloorHintLabels(ctx: CanvasRenderingContext2D, state: SimState): void {
    const hints = state.level.floorHints;
    if (!hints || hints.length === 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '500 10.5px "Noto Sans SC", sans-serif';

    for (const h of hints) {
      if (!h.label) continue;
      const c = tileCenter(h.gx, h.gy);
      const pulse = 0.72 + Math.sin(this.time * 3.5) * 0.2;
      const tw = ctx.measureText(h.label).width;
      const halfW = tw * 0.5 + 7;
      // Keep pill neatly inside board horizontal bounds
      const cx = Math.max(halfW + 6, Math.min(state.widthPx - halfW - 6, c.x));
      const py = c.y + 34;

      ctx.fillStyle = 'rgba(10, 15, 26, 0.88)';
      this.roundRect(ctx, cx - halfW, py - 9.5, halfW * 2, 19, 9.5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 195, 240, 0.34)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = `rgba(228, 242, 255, ${Math.min(1, pulse + 0.2)})`;
      ctx.fillText(h.label, cx, py + 0.5);
    }
    ctx.restore();
  }

  private drawGratesAndWalls(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (let gy = 0; gy < state.heightTiles; gy++) {
      for (let gx = 0; gx < state.widthTiles; gx++) {
        const kind = getTileKind(state.level, gx, gy);
        const x = gx * TILE_SIZE;
        const y = gy * TILE_SIZE;

        if (kind === 'grate') {
          ctx.save();
          // Glassy blue slotted divider: blocks bodies, lets lasers pass!
          ctx.fillStyle = 'rgba(72, 138, 200, 0.14)';
          ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
          ctx.strokeStyle = 'rgba(110, 182, 245, 0.42)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);
          ctx.strokeStyle = 'rgba(130, 198, 255, 0.35)';
          ctx.lineWidth = 2;
          for (let i = 12; i < TILE_SIZE; i += 14) {
            ctx.beginPath();
            ctx.moveTo(x + i, y + 6);
            ctx.lineTo(x + i, y + TILE_SIZE - 6);
            ctx.stroke();
          }
          ctx.restore();
          continue;
        }

        if (kind !== 'wall') continue;

        // Raised architectural wall tile
        ctx.fillStyle = '#1B2436';
        ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);

        // Inner bevel cap
        ctx.fillStyle = '#232F46';
        ctx.fillRect(x + 3, y + 3, TILE_SIZE - 6, TILE_SIZE - 8);

        // Top highlight edge where exposed to floor above
        if (getTileKind(state.level, gx, gy - 1) !== 'wall') {
          ctx.fillStyle = 'rgba(155, 198, 255, 0.18)';
          ctx.fillRect(x, y, TILE_SIZE, 2.5);
        }
        // Bottom bevel lip where exposed to floor below
        if (getTileKind(state.level, gx, gy + 1) !== 'wall') {
          ctx.fillStyle = '#111826';
          ctx.fillRect(x, y + TILE_SIZE - 6, TILE_SIZE, 6);
          ctx.fillStyle = 'rgba(155, 198, 255, 0.08)';
          ctx.fillRect(x, y + TILE_SIZE - 6, TILE_SIZE, 1);
        }
        // Subtle seam lines
        ctx.strokeStyle = 'rgba(8, 12, 22, 0.55)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, TILE_SIZE - 1, TILE_SIZE - 1);
      }
    }
  }

  private drawDoors(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (const door of state.doors) {
      const x = door.def.gx * TILE_SIZE;
      const y = door.def.gy * TILE_SIZE;
      const c = tileCenter(door.def.gx, door.def.gy);
      const slide = door.openBlend; // 0 = shut, 1 = open
      const primaryColor =
        door.def.sealAtSec !== undefined
          ? door.timeRemaining !== undefined && door.timeRemaining <= 1.8 && door.isOpen
            ? '#FF4D6D'
            : '#F59E0B'
          : door.def.channels.length === 1
            ? CHANNEL_COLORS[door.def.channels[0]]
            : '#D8E6F8';

      ctx.save();
      // Frame pocket
      ctx.strokeStyle = 'rgba(148, 184, 224, 0.24)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 2, y + 2, TILE_SIZE - 4, TILE_SIZE - 4);

      const drawLeaf = (lx: number, ly: number, lw: number, lh: number) => {
        ctx.fillStyle = '#1C263B';
        ctx.fillRect(lx, ly, lw, lh);
        ctx.strokeStyle = primaryColor;
        ctx.globalAlpha = door.isOpen ? 0.35 : 0.9;
        ctx.lineWidth = 1.6;
        ctx.strokeRect(lx + 0.5, ly + 0.5, lw - 1, lh - 1);
        ctx.globalAlpha = 1;
      };

      const closedAlpha = 1 - slide;
      if (closedAlpha > 0.02) {
        if (door.def.orientation === 'v') {
          const halfH = (TILE_SIZE * 0.5 - 3) * closedAlpha;
          drawLeaf(x + 12, y + 2, TILE_SIZE - 24, halfH);
          drawLeaf(x + 12, y + TILE_SIZE - 2 - halfH, TILE_SIZE - 24, halfH);
        } else {
          const halfW = (TILE_SIZE * 0.5 - 3) * closedAlpha;
          drawLeaf(x + 2, y + 12, halfW, TILE_SIZE - 24);
          drawLeaf(x + TILE_SIZE - 2 - halfW, y + 12, halfW, TILE_SIZE - 24);
        }
      }

      // Status LED pills for each channel (AND logic clearly readable!)
      if (door.def.channels.length > 0) {
        const n = door.def.channels.length;
        door.def.channels.forEach((ch, idx) => {
          const px = c.x + (idx - (n - 1) * 0.5) * 15;
          const py = c.y;
          const chActive = state.channels[ch];
          ctx.fillStyle = chActive ? CHANNEL_COLORS[ch] : '#0C1220';
          ctx.strokeStyle = CHANNEL_COLORS[ch];
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(px, py, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        });

        if (door.def.inverted) {
          ctx.fillStyle = '#090D16';
          ctx.strokeStyle = '#FF5C8A';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(c.x, c.y - 20, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FF8FA8';
          ctx.font = '700 10px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('!', c.x, c.y - 19.5);
        } else if (door.def.channels.length >= 2) {
          ctx.fillStyle = '#090D16';
          ctx.strokeStyle = 'rgba(216,230,248,0.6)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(c.x, c.y - 20, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#E6F1FF';
          ctx.font = '700 10px "IBM Plex Mono", monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('&', c.x, c.y - 19.5);
        }
      }

      // Chronal Seal Door countdown badge
      if (door.def.sealAtSec !== undefined && door.timeRemaining !== undefined) {
        const ratio = Math.max(0, Math.min(1, door.timeRemaining / door.def.sealAtSec));
        const urgent = door.timeRemaining <= 1.8 && door.isOpen;
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.fillStyle = 'rgba(8, 12, 22, 0.86)';
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 15, 0, Math.PI * 2);
        ctx.stroke();
        if (door.isOpen) {
          ctx.strokeStyle = urgent ? '#FF4D6D' : '#F5B041';
          ctx.beginPath();
          ctx.arc(0, 0, 15, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * ratio);
          ctx.stroke();
        }
        ctx.fillStyle = door.isOpen ? (urgent ? '#FF758F' : '#FFD166') : '#64748B';
        ctx.font = '600 9.5px "IBM Plex Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(door.isOpen ? door.timeRemaining.toFixed(1) : 'SEAL', 0, 0.5);
        ctx.restore();
      }

      ctx.restore();
    }
  }

  private drawEchoRibbons(ctx: CanvasRenderingContext2D, state: SimState): void {
    const strokePolyline = (pts: Vec2[]) => {
      if (pts.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        // Break ribbon cleanly across portal warps instead of drawing a line through walls
        if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) > TILE_SIZE * 1.45) {
          ctx.moveTo(pts[i].x, pts[i].y);
        } else {
          ctx.lineTo(pts[i].x, pts[i].y);
        }
      }
      ctx.stroke();
    };

    state.echoes.forEach((echo, idx) => {
      const color = ECHO_COLORS[echo.colorIndex % ECHO_COLORS.length];
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Faint dotted preview of future recorded path
      const futurePts = state.lastEchoPositions[idx];
      if (futurePts && futurePts.length > state.tick + 2) {
        const sliced = futurePts.slice(state.tick);
        const sampled: Vec2[] = [];
        for (let i = 0; i < sliced.length; i += 4) sampled.push(sliced[i]);
        sampled.push(sliced[sliced.length - 1]);
        ctx.strokeStyle = `${color}28`;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 7]);
        strokePolyline(sampled);
        ctx.setLineDash([]);
      }

      // Past traveled ribbon
      if (echo.trail.length >= 2) {
        ctx.strokeStyle = `${color}48`;
        ctx.lineWidth = 3;
        strokePolyline(echo.trail);
      }
      ctx.restore();
    });

    // Subtle trail for current player
    if (state.player.trail.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(225, 245, 255, 0.2)';
      ctx.lineWidth = 2.5;
      strokePolyline(state.player.trail);
      ctx.restore();
    }
  }

  private drawLasers(ctx: CanvasRenderingContext2D, state: SimState): void {
    const dirAngle = (dir: Direction) =>
      dir === 'right' ? 0 : dir === 'left' ? Math.PI : dir === 'down' ? Math.PI / 2 : -Math.PI / 2;

    for (const laser of state.lasers) {
      const c = tileCenter(laser.def.gx, laser.def.gy);
      const ang = dirAngle(laser.def.dir);

      // Draw beam first (under turret lip)
      if (laser.state === 'charging') {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 110, 130, ${0.25 + laser.chargeProgress * 0.55})`;
        ctx.lineWidth = 1.4 + laser.chargeProgress * 1.4;
        ctx.setLineDash([6, 6]);
        ctx.lineDashOffset = -this.time * 40;
        ctx.beginPath();
        ctx.moveTo(laser.originX, laser.originY);
        ctx.lineTo(laser.endX, laser.endY);
        ctx.stroke();
        ctx.restore();
      } else if (laser.state === 'on') {
        const flicker = 0.88 + Math.sin(this.time * 48 + laser.originX) * 0.12;
        ctx.save();
        ctx.lineCap = 'round';
        // Outer glow
        ctx.strokeStyle = `rgba(255, 58, 92, ${0.28 * flicker})`;
        ctx.lineWidth = 18;
        ctx.beginPath();
        ctx.moveTo(laser.originX, laser.originY);
        ctx.lineTo(laser.endX, laser.endY);
        ctx.stroke();
        // Mid plasma body
        ctx.strokeStyle = '#FF385C';
        ctx.lineWidth = 6 * flicker;
        ctx.beginPath();
        ctx.moveTo(laser.originX, laser.originY);
        ctx.lineTo(laser.endX, laser.endY);
        ctx.stroke();
        // Hot white core
        ctx.strokeStyle = '#FFF5F7';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(laser.originX, laser.originY);
        ctx.lineTo(laser.endX, laser.endY);
        ctx.stroke();

        // Impact flare dot
        const flareColor = laser.hitKind === 'shield' ? '#38D9FF' : '#FF5C7C';
        const g = ctx.createRadialGradient(laser.endX, laser.endY, 1, laser.endX, laser.endY, laser.hitKind === 'shield' ? 20 : 12);
        g.addColorStop(0, '#FFFFFF');
        g.addColorStop(0.4, flareColor);
        g.addColorStop(1, 'rgba(255, 92, 124, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(laser.endX, laser.endY, laser.hitKind === 'shield' ? 20 : 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Draw emitter housing
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(ang);
      ctx.fillStyle = '#182133';
      this.roundRect(ctx, -20, -20, 40, 40, 8);
      ctx.fill();
      ctx.strokeStyle = laser.state === 'on' ? '#FF4D6D' : laser.def.channel ? CHANNEL_COLORS[laser.def.channel] : '#64748B';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Nozzle barrel
      ctx.fillStyle = '#0B101C';
      ctx.fillRect(10, -8, 16, 16);
      ctx.fillStyle = laser.state === 'on' ? '#FF5C7C' : laser.state === 'charging' ? '#FFB703' : '#334155';
      ctx.fillRect(21, -5, 6, 10);

      // Pulse charge ring on turret core
      if (laser.state === 'charging') {
        ctx.strokeStyle = '#FF758F';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(0, 0, 11 * (1.2 - laser.chargeProgress * 0.4), 0, Math.PI * 2);
        ctx.stroke();
      }

      // Core lamp
      ctx.fillStyle = laser.state === 'on' ? '#FFF0F3' : laser.state === 'charging' ? '#FFD166' : '#475569';
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawActor(ctx: CanvasRenderingContext2D, actor: ActorState, state: SimState): void {
    const color = actor.isEcho ? ECHO_COLORS[actor.colorIndex % ECHO_COLORS.length] : '#F1F7FF';
    const facingAng = Math.atan2(actor.facingY, actor.facingX);

    ctx.save();
    ctx.translate(actor.x, actor.y);

    // Ground contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 6, 14, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // If Echo is anchored past endTick, draw subtle HOLD ring
    if (actor.isEcho && !actor.active) {
      ctx.strokeStyle = `${color}55`;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 20 + Math.sin(this.time * 4) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Outer rotating chronal halo
    ctx.save();
    ctx.rotate(this.time * (actor.isEcho ? -1.4 : 1.1));
    ctx.strokeStyle = actor.isEcho ? `${color}95` : 'rgba(56, 217, 255, 0.7)';
    ctx.lineWidth = actor.isEcho ? 1.6 : 1.9;
    ctx.setLineDash(actor.isEcho ? [7, 6] : [14, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Body silhouette with tiny squash
    ctx.save();
    ctx.rotate(facingAng);
    const sx = 1 + actor.squash;
    const sy = 1 - actor.squash * 0.7;
    ctx.scale(sx, sy);

    if (actor.isEcho) {
      ctx.fillStyle = `${color}36`;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner ghostly core
      ctx.fillStyle = `${color}D8`;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.shadowColor = 'rgba(56, 217, 255, 0.45)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#F4F9FF';
      ctx.strokeStyle = '#0B1320';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Crisp inner cyan ring
      ctx.strokeStyle = '#38D9FF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Directional visor indicator
    ctx.fillStyle = actor.isEcho ? '#FFFFFF' : '#0B1320';
    ctx.beginPath();
    ctx.moveTo(PLAYER_RADIUS + 1.5, 0);
    ctx.lineTo(PLAYER_RADIUS - 5.5, -4.2);
    ctx.lineTo(PLAYER_RADIUS - 5.5, 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Echo index tag (#1, #2...)
    if (actor.isEcho) {
      const label = `#${actor.echoIndex + 1}`;
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      const w = ctx.measureText(label).width + 8;
      ctx.fillStyle = 'rgba(8, 12, 22, 0.85)';
      this.roundRect(ctx, -w * 0.5, -31, w, 14, 7);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, -23.5);
    }

    ctx.restore();

    // Forward Chronal Shield Dome (world space)
    if (actor.shieldBlend > 0.04) {
      const sc = getShieldCenter(actor);
      const r = SHIELD_DOME_RADIUS * (0.45 + actor.shieldBlend * 0.55);
      const shieldColor = actor.blockingLaser ? '#FFFFFF' : actor.isEcho ? color : '#38D9FF';
      ctx.save();
      ctx.translate(sc.x, sc.y);
      ctx.globalAlpha = actor.shieldBlend;

      const sg = ctx.createRadialGradient(0, 0, 2, 0, 0, r + 4);
      sg.addColorStop(0, actor.blockingLaser ? 'rgba(255,255,255,0.42)' : `${color}45`);
      sg.addColorStop(0.75, `${color}30`);
      sg.addColorStop(1, `${color}08`);
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      // Solid energy rim
      ctx.shadowColor = actor.isEcho ? color : '#38D9FF';
      ctx.shadowBlur = actor.blockingLaser ? 18 : 10;
      ctx.strokeStyle = shieldColor;
      ctx.lineWidth = actor.blockingLaser ? 3.2 : 2.3;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Inner rotating hex lattice hint
      ctx.rotate(this.time * 2.2);
      ctx.strokeStyle = `${color}88`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const px = Math.cos(a) * (r * 0.62);
        const py = Math.sin(a) * (r * 0.62);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Highlight paradox target if this echo just caused a paradox
    if (actor.isEcho && state.paradox && state.paradox.echoIndex === actor.echoIndex) {
      ctx.save();
      ctx.strokeStyle = '#FF4D6D';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(actor.x, actor.y, 26 + Math.sin(this.time * 18) * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawDivergenceTethers(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (const echo of state.echoes) {
      if (echo.divergenceTimer <= 0.02 || !echo.divergenceTarget) continue;
      const ratio = Math.min(1, echo.divergenceTimer / 0.55);
      const t = echo.divergenceTarget;
      ctx.save();
      ctx.strokeStyle = '#FF4D6D';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(echo.x, echo.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Ghost destiny silhouette
      ctx.strokeStyle = `rgba(255, 77, 109, ${0.4 + ratio * 0.5})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 12, 0, Math.PI * 2);
      ctx.stroke();

      // Circular paradox buildup meter around blocked echo
      ctx.strokeStyle = '#FF4D6D';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(echo.x, echo.y, 24, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * ratio);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawCores(ctx: CanvasRenderingContext2D, state: SimState): void {
    for (const core of state.cores) {
      const bob = core.holderId ? Math.sin(this.time * 5.2) * 2.5 : Math.sin(core.pulsePhase) * 4;
      const x = core.x;
      const y = core.y + bob;

      ctx.save();
      // If held by an actor, draw subtle linking line to holder
      if (core.holderId) {
        const holder =
          core.holderId === 'player'
            ? state.player
            : state.echoes.find((e) => e.id === core.holderId);
        if (holder) {
          ctx.strokeStyle = 'rgba(255, 209, 102, 0.5)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(holder.x, holder.y - 8);
          ctx.lineTo(x, y);
          ctx.stroke();
        }
      } else {
        // Ground aura shadow
        ctx.fillStyle = 'rgba(255, 209, 102, 0.14)';
        ctx.beginPath();
        ctx.ellipse(core.x, core.y + 16, 13, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.translate(x, y);
      const r = core.holderId ? 10 : 14;

      // Orbit ring
      ctx.save();
      ctx.rotate(this.time * 1.9);
      ctx.strokeStyle = 'rgba(56, 217, 255, 0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.45, r * 0.65, 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Golden octahedron crystal
      ctx.shadowColor = '#FFD166';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#FFD166';
      ctx.strokeStyle = '#FFF8DC';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.78, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.78, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Inner bright core highlight
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.45);
      ctx.lineTo(r * 0.35, 0);
      ctx.lineTo(0, r * 0.45);
      ctx.lineTo(-r * 0.35, 0);
      ctx.closePath();
      ctx.fill();

      // Relay hint halo when held by an Echo!
      if (core.holderId && core.holderId !== 'player') {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = `rgba(255, 209, 102, ${0.4 + Math.sin(this.time * 7) * 0.35})`;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, 20, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawArcsAndParticles(ctx: CanvasRenderingContext2D): void {
    for (const arc of this.arcs) {
      const alpha = arc.life / arc.maxLife;
      ctx.save();
      ctx.strokeStyle = arc.color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 3 * alpha;
      ctx.shadowColor = arc.color;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(arc.ax, arc.ay);
      const midX = (arc.ax + arc.bx) * 0.5 + (Math.random() - 0.5) * 18;
      const midY = (arc.ay + arc.by) * 0.5 + (Math.random() - 0.5) * 18;
      ctx.lineTo(midX, midY);
      ctx.lineTo(arc.bx, arc.by);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'ring') {
        const progress = 1 - alpha;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, 3.5 * alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8 + progress * p.size, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'shard') {
        ctx.translate(p.x, p.y);
        ctx.rotate(Math.atan2(p.vy, p.vx));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.size, 0);
        ctx.lineTo(-p.size * 0.7, -p.size * 0.55);
        ctx.lineTo(-p.size * 0.7, p.size * 0.55);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'spark') {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * FIXED_DT * 2.2, p.y - p.vy * FIXED_DT * 2.2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}

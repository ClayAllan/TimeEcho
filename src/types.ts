export const TILE_SIZE = 64;
export const FIXED_DT = 1 / 60;
export const PLAYER_RADIUS = 13;
export const PLAYER_SPEED = 224; // px/s (~3.5 tiles/sec)
export const SHIELD_DISTANCE = 22;
export const SHIELD_HALF_WIDTH = 28;
export const SHIELD_DROP_COOLDOWN = 0.1; // seconds grace? No: delay before re-raising after drop

export type ChannelId = 'A' | 'B' | 'C';

export type Direction = 'right' | 'left' | 'up' | 'down';

export type TileKind = 'floor' | 'wall' | 'grate';

export interface Vec2 {
  x: number;
  y: number;
}

export interface GridPos {
  gx: number;
  gy: number;
}

export interface InputFrame {
  ix: -1 | 0 | 1;
  iy: -1 | 0 | 1;
  shield: boolean;
}

export interface PlateDef {
  id: string;
  gx: number;
  gy: number;
  channel: ChannelId;
  kind: 'hold' | 'latch';
}

export interface DoorDef {
  id: string;
  gx: number;
  gy: number;
  channels: ChannelId[]; // AND logic across all listed channels
  inverted?: boolean; // If true, open when condition is FALSE
  sealAtSec?: number; // Optional chronal seal: stays open until sealAtSec, then shuts permanently (unless inverted/channel? keep simple: overrides closed after time)
  orientation: 'h' | 'v'; // visual slat direction
}

export interface LaserDef {
  id: string;
  gx: number;
  gy: number;
  dir: Direction;
  channel?: ChannelId; // Optional control channel
  invertControl?: boolean; // Default: active when channel is FALSE (or always active if no channel). If invertControl=false & channel given -> active when channel is FALSE (plate disables laser); if invertControl=true -> active when channel is TRUE.
  pulse?: {
    offSec: number;
    onSec: number;
    phaseOffsetSec?: number;
  };
}

export type PortalPairId = 'blue' | 'orange' | 'violet';

export interface PortalDef {
  id: string;
  pair: PortalPairId;
  gx: number;
  gy: number;
  channel?: ChannelId; // Optional: only active when channel is ON
}

export interface CoreDef {
  id: string;
  gx: number;
  gy: number;
}

export interface FloorHintDef {
  gx: number;
  gy: number;
  label: string;
  icon?: 'plate' | 'shield' | 'exit' | 'relay';
  dir?: Direction;
}

export interface LevelDef {
  id: string;
  index: number;
  title: string;
  subtitle: string;
  hint: string;
  tags: string[];
  maxDurationSec: number;
  maxEchoes: number;
  parEchoes: number;
  /**
   * ASCII grid rows:
   * '#' = solid wall
   * '=' = glass grate (blocks movement, lets lasers pass)
   * '.' = walkable floor
   */
  grid: string[];
  spawn: GridPos;
  exit: GridPos;
  plates: PlateDef[];
  doors: DoorDef[];
  lasers: LaserDef[];
  portals?: PortalDef[];
  cores: CoreDef[];
  floorHints?: FloorHintDef[];
}

export interface EchoSpan {
  kind: 'plate' | 'shield' | 'core';
  startTick: number;
  endTick: number;
  channel?: ChannelId;
}

export interface EchoMarker {
  kind: 'latch' | 'core' | 'relay' | 'portal';
  tick: number;
  channel?: ChannelId;
}

export interface EchoRecord {
  id: number;
  colorIndex: number;
  inputs: InputFrame[];
  endTick: number; // Last active tick recorded (inclusive length = inputs.length)
  recordedPositions: Vec2[]; // Simulated position at each tick when recorded
  recordedShields: boolean[];
  recordedAlive: boolean; // True unless somehow died (we never commit dead loops normally)
  spans: EchoSpan[];
  markers: EchoMarker[];
}

export interface ActorState {
  id: string; // 'player' or 'echo-N'
  isEcho: boolean;
  echoIndex: number; // -1 for player, 0..N-1 for echoes
  colorIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingX: number;
  facingY: number;
  shieldActive: boolean;
  shieldBlend: number; // 0..1 smooth animation
  alive: boolean;
  heldCoreIds: string[];
  active: boolean; // False if echo reached past its endTick and froze/faded? Actually echoes hold final pose softly or remain active? Wait: let's keep echoes active holding final state!
  divergenceTimer: number; // Seconds out of sync with recorded position
  divergenceTarget: Vec2 | null;
  blockingLaser: boolean;
  squash: number; // visual bounce
  trail: Vec2[];
}

export interface DoorRuntime {
  def: DoorDef;
  isOpen: boolean;
  openBlend: number; // 0..1
  timeRemaining?: number;
}

export interface PlateRuntime {
  def: PlateDef;
  pressed: boolean;
  latchOn: boolean;
  pressCooldown: number;
  justToggled: boolean;
  glow: number;
}

export interface LaserRuntime {
  def: LaserDef;
  state: 'off' | 'charging' | 'on';
  chargeProgress: number; // 0..1
  originX: number;
  originY: number;
  endX: number;
  endY: number;
  hitKind: 'wall' | 'door' | 'shield' | 'player' | 'echo' | 'none';
  hitActorId: string | null;
  hitNormalX: number;
  hitNormalY: number;
}

export interface CoreRuntime {
  def: CoreDef;
  x: number;
  y: number;
  holderId: string | null; // null if on ground
  collected: boolean; // True once picked up by player or echo
  pulsePhase: number;
}

export type GameEventType =
  | 'plate_down'
  | 'plate_up'
  | 'latch_toggle'
  | 'door_open'
  | 'door_close'
  | 'shield_up'
  | 'shield_block'
  | 'core_pickup'
  | 'core_relay'
  | 'portal_warp'
  | 'player_killed'
  | 'paradox'
  | 'win'
  | 'time_up'
  | 'laser_charge';

export interface SimEvent {
  type: GameEventType;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  color?: string;
  channel?: ChannelId;
  actorId?: string;
  message?: string;
  tag?: string;
}

export interface ParadoxInfo {
  echoIndex: number;
  tick: number;
  reason: 'laser' | 'crush' | 'blocked';
  x: number;
  y: number;
  targetX?: number;
  targetY?: number;
  message: string;
}

export interface SimState {
  level: LevelDef;
  widthTiles: number;
  heightTiles: number;
  widthPx: number;
  heightPx: number;
  tick: number;
  maxTicks: number;
  channels: Record<ChannelId, boolean>;
  player: ActorState;
  echoes: ActorState[];
  echoRecords: EchoRecord[];
  doors: DoorRuntime[];
  plates: PlateRuntime[];
  lasers: LaserRuntime[];
  cores: CoreRuntime[];
  currentRecording: InputFrame[];
  currentPositions: Vec2[];
  currentShields: boolean[];
  currentMarkers: EchoMarker[];
  exitOpen: boolean;
  status: 'playing' | 'won' | 'killed' | 'paradox' | 'timeout';
  paradox: ParadoxInfo | null;
  killReason: string | null;
  events: SimEvent[];
  prevPlatePressed: Record<string, boolean>;
  prevDoorOpen: Record<string, boolean>;
  prevLaserState: Record<string, 'off' | 'charging' | 'on'>;
  prevShield: Record<string, boolean>;
  relayCooldown: number;
  portalCooldowns: Record<string, number>;
  portalLockIds: Record<string, string | null>;
  lastEchoPositions: Vec2[][]; // Full trails for drawing subtle future previews
  exitPulse: number;
}

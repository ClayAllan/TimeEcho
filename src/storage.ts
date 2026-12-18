export interface LevelProgress {
  completed: boolean;
  bestEchoes: number;
  bestTimeSec: number;
}

export interface SaveData {
  levels: Record<string, LevelProgress>;
  muted: boolean;
  showHint: boolean;
  lastLevelIndex: number;
}

const STORAGE_KEY = 'timeecho_save_v1';

function defaultSave(): SaveData {
  return {
    levels: {},
    muted: false,
    showHint: true,
    lastLevelIndex: 0,
  };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSave();
    const parsed = JSON.parse(raw) as Partial<SaveData>;
    return {
      levels: parsed.levels && typeof parsed.levels === 'object' ? parsed.levels : {},
      muted: Boolean(parsed.muted),
      showHint: parsed.showHint !== undefined ? Boolean(parsed.showHint) : true,
      lastLevelIndex: typeof parsed.lastLevelIndex === 'number' ? parsed.lastLevelIndex : 0,
    };
  } catch {
    return defaultSave();
  }
}

export function persistSave(data: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

export function recordLevelWin(
  data: SaveData,
  levelId: string,
  echoCount: number,
  timeSec: number,
): SaveData {
  const prev = data.levels[levelId];
  const next: LevelProgress = {
    completed: true,
    bestEchoes: prev ? Math.min(prev.bestEchoes, echoCount) : echoCount,
    bestTimeSec: prev ? Math.min(prev.bestTimeSec, timeSec) : timeSec,
  };
  return {
    ...data,
    levels: {
      ...data.levels,
      [levelId]: next,
    },
  };
}

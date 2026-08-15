/**
 * ui-state.mjs — 双模式本地状态管理（纯数据层，无任何 DOM 操作）
 *
 * 本地存储键命名规范：
 *   guess-ra2-unit:preview:v1:selected-mode
 *   guess-ra2-unit:preview:v1:state:ra2
 *   guess-ra2-unit:preview:v1:state:yr
 */

export const VALID_MODES = /** @type {readonly string[]} */ (["ra2", "yr"]);

const KEY_SELECTED_MODE = "guess-ra2-unit:preview:v1:selected-mode";
const KEY_STATE_PREFIX = "guess-ra2-unit:preview:v1:state:";

// 旧版本中可能存在的无模式状态键，检测到后安全忽略
const LEGACY_STATE_KEY = "guess-ra2-unit:preview:v1:state";

/**
 * 判断字符串是否是合法的模式键。
 * @param {unknown} value
 * @returns {value is "ra2" | "yr"}
 */
export function isValidMode(value) {
  return typeof value === "string" && VALID_MODES.includes(value);
}

/**
 * 返回一个初始化的空模式状态对象。
 * @returns {ModeState}
 */
export function getInitialModeState() {
  return {
    contentVersion: null,
    guessHistory: [],
    attempts: 0,
    incorrectGuessCount: 0,
    solved: false,
    unlockedHint: null,
    completedAt: null,
  };
}

function isSafeHistoryEntry(entry) {
  return Boolean(entry)
    && typeof entry === "object"
    && !Array.isArray(entry)
    && Boolean(entry.guess)
    && typeof entry.guess === "object"
    && !Array.isArray(entry.guess)
    && Array.isArray(entry.feedback)
    && entry.feedback.every((item) => item && typeof item === "object" && !Array.isArray(item));
}

/**
 * 判断已保存状态是否与当前内容版本兼容（内容版本变化则需要重置）。
 * @param {ModeState | null} state
 * @param {string | null} currentContentVersion
 * @returns {boolean}
 */
export function isModeStateCompatible(state, currentContentVersion) {
  if (!state || typeof state !== "object") return false;
  if (currentContentVersion == null) return true; // 无版本信息时不强制重置
  return state.contentVersion === currentContentVersion;
}

/**
 * 从 localStorage 读取当前选中的模式键。
 * 若值非法或读取失败，返回 null。
 * @param {Storage} storage
 * @returns {"ra2" | "yr" | null}
 */
export function loadSelectedMode(storage) {
  try {
    const value = storage.getItem(KEY_SELECTED_MODE);
    return isValidMode(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * 将选中的模式键写入 localStorage。
 * @param {Storage} storage
 * @param {"ra2" | "yr"} mode
 */
export function saveSelectedMode(storage, mode) {
  try {
    storage.setItem(KEY_SELECTED_MODE, mode);
  } catch {
    // 写入失败时静默忽略（隐私模式等场景）
  }
}

/**
 * 清除 localStorage 中保存的模式选择。
 * @param {Storage} storage
 */
export function clearSelectedMode(storage) {
  try {
    storage.removeItem(KEY_SELECTED_MODE);
  } catch {
    // 忽略
  }
}

/**
 * 从 localStorage 读取指定模式的游戏状态。
 * JSON 损坏、字段缺失或旧版本结构时返回 null。
 * @param {Storage} storage
 * @param {"ra2" | "yr"} mode
 * @returns {ModeState | null}
 */
export function loadModeState(storage, mode) {
  try {
    // 清理旧版本无模式键（如果存在，安全忽略）
    cleanupLegacyKey(storage);
    const raw = storage.getItem(KEY_STATE_PREFIX + mode);
    if (raw == null) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    // 构造安全的状态对象，缺失字段用默认值填充
    const initial = getInitialModeState();
    return {
      contentVersion: typeof parsed.contentVersion === "string" ? parsed.contentVersion : initial.contentVersion,
      guessHistory: Array.isArray(parsed.guessHistory)
        ? parsed.guessHistory.filter(isSafeHistoryEntry)
        : initial.guessHistory,
      attempts: Number.isInteger(parsed.attempts) && parsed.attempts >= 0 ? parsed.attempts : initial.attempts,
      incorrectGuessCount: Number.isInteger(parsed.incorrectGuessCount) && parsed.incorrectGuessCount >= 0
        ? parsed.incorrectGuessCount
        : initial.incorrectGuessCount,
      solved: typeof parsed.solved === "boolean" ? parsed.solved : initial.solved,
      unlockedHint: parsed.unlockedHint && typeof parsed.unlockedHint === "object" ? parsed.unlockedHint : initial.unlockedHint,
      completedAt: typeof parsed.completedAt === "string" ? parsed.completedAt : initial.completedAt,
    };
  } catch {
    return null;
  }
}

/**
 * 将指定模式的游戏状态写入 localStorage。
 * @param {Storage} storage
 * @param {"ra2" | "yr"} mode
 * @param {ModeState} state
 */
export function saveModeState(storage, mode, state) {
  try {
    storage.setItem(KEY_STATE_PREFIX + mode, JSON.stringify(state));
  } catch {
    // 忽略
  }
}

/**
 * 清除指定模式的游戏状态。
 * @param {Storage} storage
 * @param {"ra2" | "yr"} mode
 */
export function clearModeState(storage, mode) {
  try {
    storage.removeItem(KEY_STATE_PREFIX + mode);
  } catch {
    // 忽略
  }
}

/**
 * 清除旧版本遗留的无模式状态键（只运行一次即可）。
 * @param {Storage} storage
 */
function cleanupLegacyKey(storage) {
  try {
    if (storage.getItem(LEGACY_STATE_KEY) !== null) {
      storage.removeItem(LEGACY_STATE_KEY);
    }
  } catch {
    // 忽略
  }
}

/**
 * @typedef {Object} ModeState
 * @property {string | null} contentVersion
 * @property {Array<object>} guessHistory
 * @property {number} attempts
 * @property {number} incorrectGuessCount
 * @property {boolean} solved
 * @property {object | null} unlockedHint
 * @property {string | null} completedAt
 */

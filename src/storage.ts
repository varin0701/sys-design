/**
 * Remembers lesson progress and the canvas between visits, in the browser's
 * localStorage. Everything here fails soft: if storage is unavailable or holds
 * something unexpected, the app starts fresh.
 */

const PREFIX = 'system-design-visualizer:v1:';

export function load(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

export function save(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Private browsing or a full disk: carry on without saving.
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

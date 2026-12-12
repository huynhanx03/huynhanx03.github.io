type ProgressStorage = Pick<Storage, 'getItem' | 'setItem'>;

type SavedProgress = { completed?: unknown };

function keyFor(slug: string): string {
  return `notes-topic-progress:${slug}`;
}

function readCompleted(storage: ProgressStorage, slug: string): string[] {
  try {
    const value: unknown = JSON.parse(storage.getItem(keyFor(slug)) ?? 'null');
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return [];
    const completed = (value as SavedProgress).completed;
    return Array.isArray(completed) ? completed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export function loadTopicGuideProgress(storage: ProgressStorage, slug: string): Set<string> {
  return new Set(readCompleted(storage, slug));
}

export function saveTopicGuideProgress(storage: ProgressStorage, slug: string, completed: Iterable<string>): void {
  try {
    storage.setItem(keyFor(slug), JSON.stringify({ completed: [...new Set(completed)] }));
  } catch {
    // Keep the current session usable when persistence is unavailable.
  }
}

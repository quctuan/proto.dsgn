const storagePrefix = 'proto.dsgn:recent-projects:';

export function readProjectRecents(userId: string): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storagePrefix + userId) ?? '[]');
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function recordProjectVisit(userId: string, projectId: string) {
  try {
    const previous = readProjectRecents(userId).filter(id => id !== projectId);
    window.localStorage.setItem(storagePrefix + userId, JSON.stringify([projectId, ...previous].slice(0, 50)));
  } catch {
    // Project access still works when browser storage is unavailable.
  }
}

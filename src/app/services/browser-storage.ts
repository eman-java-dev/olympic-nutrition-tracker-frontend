export function readLocalPreference(key: string): string | null {
  try {
    return localStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

export function writeLocalPreference(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A previous session must not be restored after a failed replacement.
    removeLocalPreference(key);
  }
}

export function removeLocalPreference(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // If only removal is denied, overwrite the old value when possible.
    try {
      localStorage.setItem(key, '');
    } catch {
      // The browser may deny all access. In-memory state remains authoritative.
    }
  }
}

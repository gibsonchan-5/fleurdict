/**
 * FleurDict - Utility Functions
 */

/**
 * Generate a unique ID
 */
export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Get current timestamp in milliseconds
 */
export function now(): number {
  return Date.now();
}

/**
 * Format timestamp to readable date string
 */
export function formatDate(timestamp: number, locale: string = 'zh-CN'): string {
  return new Date(timestamp).toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Check if a string is a valid word (only letters, hyphens, apostrophes)
 */
export function isValidWord(text: string): boolean {
  return /^[a-zA-Z'-]+$/.test(text.trim());
}

/**
 * Check if text is likely a phrase (contains spaces)
 */
export function isPhrase(text: string): boolean {
  return text.trim().includes(' ');
}

/**
 * Normalize word for lookup (lowercase, trim)
 */
export function normalizeWord(word: string): string {
  return word.toLowerCase().trim();
}

/**
 * Debounce function
 */
export function debounce<T extends (...args: any[]) => any>(
  func: T,
  wait: number
): (...args: Parameters<T>) => void {
  let timeout: ReturnType<typeof setTimeout> | null = null;

  return function (this: any, ...args: Parameters<T>) {
    if (timeout) {
      window.clearTimeout(timeout);
    }
    timeout = setTimeout(() => {
      func.apply(this, args);
    }, wait);
  };
}

/**
 * Throttle function
 */
export function throttle<T extends (...args: any[]) => any>(
  func: T,
  limit: number
): (...args: Parameters<T>) => void {
  let inThrottle = false;

  return function (this: any, ...args: Parameters<T>) {
    if (!inThrottle) {
      func.apply(this, args);
      inThrottle = true;
      setTimeout(() => {
        inThrottle = false;
      }, limit);
    }
  };
}

/**
 * Escape HTML entities
 */
export function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;',
  };
  return text.replace(/[&<>"']/g, (m) => map[m]);
}

/**
 * Render a single line of untrusted text as inline Markdown.
 *
 * The text is HTML-escaped first, so model output (or prompt-injected note
 * content) can never become tags. Only the markup we generate here survives.
 * Links are restricted to http(s) and always carry rel="noopener noreferrer".
 */
export function renderInlineMarkdown(text: string): string {
  const escaped = escapeHtml(text);

  return escaped
    .replace(/`([^`]+)`/g, '<code class="fleurdict-ai-code">$1</code>')
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
      const decodedUrl = url.replace(/&amp;/g, '&');
      if (!/^https?:\/\//i.test(decodedUrl)) {
        return label;
      }
      return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="fleurdict-ai-link">${label}</a>`;
    });
}

/**
 * Truncate text with ellipsis
 */
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.substring(0, maxLength - 3) + '...';
}

/**
 * Parse keyboard shortcut string to key combination
 */
export function parseShortcut(shortcut: string): { key: string; modifiers: string[] } {
  const parts = shortcut.split('+').map((s) => s.trim());
  const key = parts.pop() || '';
  return { key, modifiers: parts };
}

/**
 * Check if keyboard event matches shortcut
 */
export function matchesShortcut(event: KeyboardEvent, shortcut: string): boolean {
  const { key, modifiers } = parseShortcut(shortcut);

  const eventKey = event.key.toLowerCase();
  const targetKey = key.toLowerCase();

  if (eventKey !== targetKey) return false;

  const requiredModifiers = new Set(modifiers.map((m) => m.toLowerCase()));

  if (requiredModifiers.has('ctrl') && !event.ctrlKey) return false;
  if (requiredModifiers.has('shift') && !event.shiftKey) return false;
  if (requiredModifiers.has('alt') && !event.altKey) return false;
  if (requiredModifiers.has('meta') && !event.metaKey) return false;

  // Check no extra modifiers
  const actualModifiers = new Set<string>();
  if (event.ctrlKey) actualModifiers.add('ctrl');
  if (event.shiftKey) actualModifiers.add('shift');
  if (event.altKey) actualModifiers.add('alt');
  if (event.metaKey) actualModifiers.add('meta');

  if (requiredModifiers.size !== actualModifiers.size) return false;

  return true;
}

/**
 * Sleep utility
 */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Safe JSON parse
 */
export function safeJsonParse<T>(json: string, fallback: T): T {
  try {
    return JSON.parse(json);
  } catch {
    return fallback;
  }
}

/**
 * Deep clone object
 */
export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Group array by key
 */
export function groupBy<T>(array: T[], key: keyof T): Record<string, T[]> {
  return array.reduce((result, item) => {
    const groupKey = String(item[key]);
    if (!result[groupKey]) {
      result[groupKey] = [];
    }
    result[groupKey].push(item);
    return result;
  }, {} as Record<string, T[]>);
}

/**
 * Sort array by multiple keys
 */
export function sortBy<T>(array: T[], ...keys: (keyof T)[]): T[] {
  return [...array].sort((a, b) => {
    for (const key of keys) {
      const aVal = a[key];
      const bVal = b[key];
      if (aVal < bVal) return -1;
      if (aVal > bVal) return 1;
    }
    return 0;
  });
}

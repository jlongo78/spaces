// OSC 52 clipboard support for xterm.js.
//
// TUI programs (Claude Code's fullscreen mode, tmux, vim, ...) copy by sending
// `ESC ] 52 ; <targets> ; <base64 text> BEL`. xterm.js ignores the sequence
// unless a handler is registered, so copying from those programs silently
// fails in the browser terminal.
//
// Only writes are supported. A query (`?` as payload) would let any program
// in the terminal read the user's clipboard, so it is refused.

/** Largest base64 payload accepted (about 750 KB of text). */
export const OSC52_MAX_PAYLOAD = 1_000_000;

/**
 * Parse the data of an OSC 52 sequence (everything after `52;`) and return
 * the text to put on the clipboard, or null if nothing should be written
 * (clipboard query, empty or oversized payload, invalid base64).
 */
export function parseOsc52(data: string): string | null {
  const sep = data.indexOf(';');
  if (sep === -1) return null;
  const payload = data.slice(sep + 1);
  if (payload === '' || payload === '?') return null;
  if (payload.length > OSC52_MAX_PAYLOAD) return null;
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(payload)) return null;
  try {
    const binary = atob(payload);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

interface OscTerminal {
  parser: {
    registerOscHandler(ident: number, callback: (data: string) => boolean): { dispose(): void };
  };
}

/**
 * Register an OSC 52 handler on an xterm.js terminal that writes copied text
 * to the browser clipboard. Returns the disposable from xterm.
 */
export function registerOsc52Clipboard(
  term: OscTerminal,
  writeText: (text: string) => Promise<void> = (text) =>
    navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('Clipboard API unavailable')),
): { dispose(): void } {
  return term.parser.registerOscHandler(52, (data) => {
    const text = parseOsc52(data);
    if (text !== null) {
      // Fails outside a secure context (plain http on a non-localhost host)
      // or when the page is not focused; there is nothing useful to do then.
      writeText(text).catch(() => {});
    }
    return true;
  });
}

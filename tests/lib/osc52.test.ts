import { describe, it, expect, vi } from 'vitest';
import { parseOsc52, registerOsc52Clipboard, OSC52_MAX_PAYLOAD } from '../../src/lib/terminal/osc52';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

describe('parseOsc52', () => {
  it('decodes a clipboard write', () => {
    expect(parseOsc52(`c;${b64('hello world')}`)).toBe('hello world');
  });

  it('accepts an empty target list', () => {
    expect(parseOsc52(`;${b64('x')}`)).toBe('x');
  });

  it('decodes UTF-8 text', () => {
    expect(parseOsc52(`c;${b64('Grüße ✓ 日本')}`)).toBe('Grüße ✓ 日本');
  });

  it('refuses a clipboard query', () => {
    expect(parseOsc52('c;?')).toBeNull();
  });

  it('ignores empty, malformed and oversized payloads', () => {
    expect(parseOsc52('c;')).toBeNull();
    expect(parseOsc52('no-separator')).toBeNull();
    expect(parseOsc52('c;not base64!')).toBeNull();
    expect(parseOsc52(`c;${'A'.repeat(OSC52_MAX_PAYLOAD + 4)}`)).toBeNull();
  });

  it('ignores payloads that are not valid UTF-8', () => {
    expect(parseOsc52(`c;${Buffer.from([0xff, 0xfe]).toString('base64')}`)).toBeNull();
  });
});

describe('registerOsc52Clipboard', () => {
  function fakeTerm() {
    let handler: ((data: string) => boolean) | undefined;
    const term = {
      parser: {
        registerOscHandler: vi.fn((ident: number, cb: (data: string) => boolean) => {
          handler = cb;
          return { dispose: vi.fn() };
        }),
      },
    };
    return { term, send: (data: string) => handler!(data) };
  }

  it('registers on OSC 52 and writes decoded text', () => {
    const { term, send } = fakeTerm();
    const writeText = vi.fn().mockResolvedValue(undefined);
    registerOsc52Clipboard(term, writeText);

    expect(term.parser.registerOscHandler).toHaveBeenCalledWith(52, expect.any(Function));
    expect(send(`c;${b64('copied')}`)).toBe(true);
    expect(writeText).toHaveBeenCalledWith('copied');
  });

  it('consumes a query without touching the clipboard', () => {
    const { term, send } = fakeTerm();
    const writeText = vi.fn().mockResolvedValue(undefined);
    registerOsc52Clipboard(term, writeText);

    expect(send('c;?')).toBe(true);
    expect(writeText).not.toHaveBeenCalled();
  });

  it('swallows clipboard errors', async () => {
    const { term, send } = fakeTerm();
    const writeText = vi.fn().mockRejectedValue(new Error('denied'));
    registerOsc52Clipboard(term, writeText);

    expect(() => send(`c;${b64('x')}`)).not.toThrow();
    await Promise.resolve();
  });
});

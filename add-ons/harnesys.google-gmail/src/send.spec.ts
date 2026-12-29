import { describe, expect, test } from 'bun:test';
import { encodeHeaderValue, rfc822Of } from './send.ts';

function decodedSubject(raw: string): string {
  const header = raw
    .split('\r\n\r\n')[0]
    ?.split('\r\n')
    .filter((line) => line.startsWith('Subject:') || line.startsWith(' '))
    .join('')
    .replace(/^Subject:\s*/, '');
  if (header === undefined || !header.includes('=?UTF-8?B?')) {
    return header ?? '';
  }
  const words = header.split(/\s+/);
  return words
    .map((word) => {
      const match = /^=\?UTF-8\?B\?([A-Za-z0-9+/=]+)\?=$/.exec(word);
      if (match?.[1] === undefined) {
        return word;
      }
      return Buffer.from(match[1], 'base64').toString('utf8');
    })
    .join('');
}

describe('encodeHeaderValue', () => {
  test('leaves an ASCII subject unchanged', () => {
    expect(encodeHeaderValue('Weekly status')).toBe('Weekly status');
  });

  test('encodes an em dash so it is not read as Windows-1252', () => {
    const encoded = encodeHeaderValue('Проверка — тема');
    expect(encoded.startsWith('=?UTF-8?B?')).toBe(true);
    expect(encoded).not.toContain('—');
    expect(decodedSubject(`Subject: ${encoded}`)).toBe('Проверка — тема');
  });

  test('strips header breaks', () => {
    expect(encodeHeaderValue('Hello\r\nBcc: eve@example.com')).toBe('Hello Bcc: eve@example.com');
  });

  test('folds a long non-ASCII subject into encoded-words of at most 75 characters', () => {
    const subject = 'Кириллица '.repeat(20).trim();
    const encoded = encodeHeaderValue(subject);
    for (const word of encoded.split('\r\n ')) {
      expect(word.length).toBeLessThanOrEqual(75);
      expect(word.startsWith('=?UTF-8?B?')).toBe(true);
    }
    expect(decodedSubject(`Subject: ${encoded}`)).toBe(subject);
  });
});

describe('rfc822Of', () => {
  test('puts the encoded subject in the header and keeps a UTF-8 body', () => {
    const raw = rfc822Of({
      to: 'mikestotik@gmail.com',
      subject: 'Проверка — тема',
      body: 'Тело письма',
    });
    expect(raw).toContain('To: mikestotik@gmail.com\r\n');
    expect(raw).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(decodedSubject(raw)).toBe('Проверка — тема');
    expect(raw.endsWith('\r\n\r\nТело письма\r\n')).toBe(true);
  });
});

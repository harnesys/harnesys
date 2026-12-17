export function joinTranscript(chunks: string[], interim: string): string {
  const parts = [...chunks];
  const tail = interim.trim();
  if (tail) {
    parts.push(tail);
  }
  return parts
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .reduce((text, part) => {
      if (text === '') {
        return part;
      }
      if (
        part.startsWith('.') ||
        part.startsWith(',') ||
        part.startsWith('!') ||
        part.startsWith('?')
      ) {
        return `${text}${part}`;
      }
      return `${text} ${part}`;
    }, '');
}

export function microphoneError(error: unknown): string {
  if (
    error instanceof DOMException &&
    (error.name === 'NotAllowedError' || error.name === 'SecurityError')
  ) {
    return 'Microphone access denied';
  }
  if (error instanceof Error && error.message.toLowerCase().includes('denied')) {
    return 'Microphone access denied';
  }
  return 'Microphone is not available';
}

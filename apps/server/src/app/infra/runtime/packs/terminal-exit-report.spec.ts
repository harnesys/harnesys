import { expect, test } from 'bun:test';
import type { ProcessJobRecord } from 'harnesys';
import { exitReportText } from './terminal-exit-report.ts';

const record: ProcessJobRecord = {
  id: 'job-1',
  cwd: '/tmp',
  mode: 'pipes',
  title: 'sleep 2',
  command: 'sleep 2',
  status: 'exited',
  exitCode: 0,
  createdAt: '2026-12-22T00:00:00.000Z',
};

test('exit report includes an output tail without instructing other tools', () => {
  const text = exitReportText(record, 'line1\nline2\n');
  expect(text).toContain('exited with exit code 0');
  expect(text).toContain('Output tail:\nline1\nline2');
  expect(text).not.toContain('terminal_read');
  expect(text).not.toContain('read_file');
  const withFile = exitReportText({ ...record, outputFile: '/tmp/job-1.log' }, 'line1\n');
  expect(withFile).toContain('Output file: /tmp/job-1.log.');
});

test('exit report clips long output and omits the tail when there is no output', () => {
  const long = 'x'.repeat(2500);
  const clipped = exitReportText(record, long);
  expect(clipped).toContain('500 earlier chars omitted');
  expect(clipped.length).toBeLessThan(2400);
  expect(exitReportText(record)).not.toContain('Output tail');
});

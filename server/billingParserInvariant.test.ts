import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const worker = readFileSync(new URL('../extensions/totvs/background.js', import.meta.url), 'utf8');
// Hashes of the supplied, approved v5.9.12 ZIP. Do not regenerate from implementation changes.
const immutableBlocks = [
  ['XLSX/ZIP, SpreadsheetML, mapping and net factor', '// ========== XLSX (OOXML) Parser — v5.9.12 ==========', null,
    '3138a9abb4c98514087b45b1a42d398c44edecbf9677e3c56e4abf9ddc451bbc'],
  ['HTTP500 Cliente não localizado / getCurrent validation', '      // v5.9.12: parse the body BEFORE', '      if (!sessionRes.ok)',
    'fabe2fb9a756a529002ae96b4baa0a3eb797a8f517f79969878a1de97c3e12be'],
  ['byte-first XLSX and old XML branches', '      // v5.9.12: current portal format', '      // v5.9.12: when there is no report',
    '4f06e6afb25523c94a5cc636976316d664038034314c74efa8976621326227e8'],
] as const;

describe('Approved v5.9.12 financial/parser invariants', () => {
  it.each(immutableBlocks)('keeps %s byte-identical', (_name, start, end, hash) => {
    const startIndex = worker.indexOf(start);
    expect(startIndex).toBeGreaterThanOrEqual(0);
    const endIndex = end ? worker.indexOf(end, startIndex) : worker.length;
    expect(endIndex).toBeGreaterThan(startIndex);
    expect(createHash('sha256').update(worker.slice(startIndex, endIndex)).digest('hex')).toBe(hash);
  });
  it('v5.9.14 supplied package makes no-report permanent immediately without the revoked retry', () => {
    const start = worker.indexOf('      // v5.9.12: when there is no report');
    const end = worker.indexOf('      if (dlRes.status === 429', start);
    const block = worker.slice(start, end);
    expect(block).toContain("retryable: false, errorKind: 'permanent'");
    expect(block).not.toContain('billingSleep');
    expect(block).not.toContain('continue');
  });
});

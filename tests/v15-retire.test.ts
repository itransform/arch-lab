// Author: lutao
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
describe('v15 retire variant-503-2', () => {
  it('only approved, preserves rejected/manual', () => {
    const s = readFileSync('src/db/migrations.ts', 'utf8');
    expect(s).toContain("review_status = 'approved' AND content_key = 'variant-503-2'");
    expect(s).toContain('manually_edited = 0');
  });
});

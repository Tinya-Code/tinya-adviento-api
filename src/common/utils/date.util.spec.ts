import { describe, expect, it } from 'vitest';
import { campaignEndISO } from './date.util.js';

describe('campaignEndISO', () => {
  it('returns the last campaign day: day 12 starting at 2026-12-13 is 2026-12-24', () => {
    expect(campaignEndISO({ fechaInicio: '2026-12-13', totalDias: 12 })).toBe('2026-12-24');
  });

  it('totalDias 1 returns fechaInicio unchanged', () => {
    expect(campaignEndISO({ fechaInicio: '2026-12-13', totalDias: 1 })).toBe('2026-12-13');
  });

  it('clamps totalDias 0 to 1 and returns fechaInicio', () => {
    expect(campaignEndISO({ fechaInicio: '2026-12-13', totalDias: 0 })).toBe('2026-12-13');
  });
});

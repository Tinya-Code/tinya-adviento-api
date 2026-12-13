import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateDayDto, UpdateDayDto } from './day-content.dto.js';

describe('S4 probe: rejected/invalid updates keep data intact under whitelist', () => {
  it('UpdateDayDto keeps provider/videoUrl and strips undeclared props', async () => {
    const dto = plainToInstance(UpdateDayDto, {
      day: 6,
      tipo: 'video',
      provider: 'tiktok',
      videoUrl: 'https://www.tiktok.com/@cafe/video/7123456789012345678',
      undeclared: 'must-be-stripped',
    });
    const errors = await validate(dto, { whitelist: true });
    expect(errors).toHaveLength(0);
    expect(dto.provider).toBe('tiktok');
    expect(dto.videoUrl).toBe('https://www.tiktok.com/@cafe/video/7123456789012345678');
    expect((dto as unknown as Record<string, unknown>)['undeclared']).toBeUndefined();
  });

  it('invalid provider type is rejected and the input object is byte-identical afterwards', async () => {
    const input = { day: 6, tipo: 'video', provider: 123 as unknown as string, videoUrl: 'https://youtu.be/aqz-KE-bpKQ' };
    const before = JSON.stringify(input);
    const dto = plainToInstance(UpdateDayDto, input);
    const errors = await validate(dto, { whitelist: true });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.property === 'provider')).toBe(true);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('CreateDayDto rejects a non-string videoUrl', async () => {
    const input = { day: 6, tipo: 'video', provider: 'youtube', videoUrl: 42 as unknown as string };
    const before = JSON.stringify(input);
    const dto = plainToInstance(CreateDayDto, input);
    const errors = await validate(dto, { whitelist: true });
    expect(errors.some((e) => e.property === 'videoUrl')).toBe(true);
    expect(JSON.stringify(input)).toBe(before);
  });
});

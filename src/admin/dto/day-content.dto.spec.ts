import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { CreateDayDto, UpdateDayDto } from './day-content.dto.js';

/**
 * `main.ts` runs `ValidationPipe({ whitelist: true })`: any property that is
 * not declared on the DTO is stripped before the service sees it. A `video`
 * day (S4) carries `provider` + `videoUrl`, so both DTOs must declare them —
 * otherwise the admin form saves successfully and the video silently vanishes.
 */
describe('day DTOs keep the video fields under whitelist validation (S4)', () => {
  it('CreateDayDto declares provider and videoUrl and still strips unknown props', async () => {
    const dto = plainToInstance(CreateDayDto, {
      day: 6,
      tipo: 'video',
      titulo: 'Nuestro reel',
      provider: 'youtube',
      videoUrl: 'https://youtu.be/aqz-KE-bpKQ',
      unknownProp: 'stripped',
    });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.provider).toBe('youtube');
    expect(dto.videoUrl).toBe('https://youtu.be/aqz-KE-bpKQ');
    expect((dto as unknown as Record<string, unknown>)['unknownProp']).toBeUndefined();
  });

  it('UpdateDayDto declares provider and videoUrl', async () => {
    const dto = plainToInstance(UpdateDayDto, {
      day: 6,
      tipo: 'video',
      provider: 'tiktok',
      videoUrl: 'https://www.tiktok.com/@cafe/video/7123456789012345678',
    });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.provider).toBe('tiktok');
    expect(dto.videoUrl).toBe('https://www.tiktok.com/@cafe/video/7123456789012345678');
  });
});

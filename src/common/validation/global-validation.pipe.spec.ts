import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { UpdateAdminUserDto } from '../../admin/dto/update-admin-user.dto.js';
import { globalValidationPipe } from './global-validation.pipe.js';

/**
 * S11c: the global pipe is built with `forbidNonWhitelisted: true`, so an
 * unknown property is a 400 contract error instead of being silently
 * stripped (`whitelist: true` alone hides client contract drift).
 */
describe('globalValidationPipe (S11c)', () => {
  it('accepts declared properties', async () => {
    const out = await globalValidationPipe.transform(
      { name: 'Ana', phone: '924932128' },
      { type: 'body', metatype: UpdateAdminUserDto },
    );

    expect(out).toMatchObject({ name: 'Ana', phone: '924932128' });
  });

  it('rejects unknown properties with 400 instead of stripping them', async () => {
    await expect(
      globalValidationPipe.transform(
        { name: 'Ana', evil: 1 },
        { type: 'body', metatype: UpdateAdminUserDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('keeps whitelist stripping semantics for optional fields', async () => {
    const out = await globalValidationPipe.transform(
      { phone: '924932128' },
      { type: 'body', metatype: UpdateAdminUserDto },
    );

    expect(out).toMatchObject({ phone: '924932128' });
    // The undeclared value is stripped: no value leaks onto the DTO.
    expect(out.name).toBeUndefined();
  });
});

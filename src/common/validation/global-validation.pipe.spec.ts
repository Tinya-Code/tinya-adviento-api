import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { UpdateAdminUserDto } from '../../admin/dto/update-admin-user.dto.js';
import { UpdateSuperAdminDto } from '../../super/dto/super-admin.dto.js';
import { UpdateTenantDto } from '../../super/dto/tenant.dto.js';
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

  /**
   * S3: identity travels in the `:key` path param, never in the body. The
   * admin forms no longer re-send `uid`/`id` (hidden in every mode, so
   * buildPayload skips them) and the DTOs no longer whitelist them — a
   * body that still carries the key is a 400 like any other contract
   * error (identity-key.rejected probe pins the DTO side).
   */
  it('rejects the redundant record key on super-admin updates (S3)', async () => {
    await expect(
      globalValidationPipe.transform(
        { email: 'ana@example.com', role: 'admin', uid: 'user_1' },
        { type: 'body', metatype: UpdateSuperAdminDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects the redundant record key on tenant updates (S3)', async () => {
    await expect(
      globalValidationPipe.transform(
        { name: 'Café Norte', id: 't_1' },
        { type: 'body', metatype: UpdateTenantDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('still rejects genuinely unknown properties on those DTOs', async () => {
    await expect(
      globalValidationPipe.transform(
        { name: 'Café Norte', evil: 1 },
        { type: 'body', metatype: UpdateTenantDto },
      ),
    ).rejects.toThrow(BadRequestException);
    await expect(
      globalValidationPipe.transform(
        { email: 'ana@example.com', evil: 1 },
        { type: 'body', metatype: UpdateSuperAdminDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});

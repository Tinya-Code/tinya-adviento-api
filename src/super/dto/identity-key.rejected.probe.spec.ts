import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { UpdateSuperAdminDto } from './super-admin.dto.js';
import { UpdateTenantDto } from './tenant.dto.js';

/**
 * S3 probe: the record identity travels in the `:key` path param, never in
 * the body. With the global `whitelist + forbidNonWhitelisted` pipe these
 * undeclared keys are a 400 — declaring them again would silently re-open
 * the redundant-identity hack these tests reject.
 */
describe('S3 probe: update DTOs reject the redundant record key', () => {
  const pipe = { whitelist: true, forbidNonWhitelisted: true };

  it('UpdateSuperAdminDto rejects `uid` while still accepting its real fields', async () => {
    const dto = plainToInstance(UpdateSuperAdminDto, {
      uid: 'u1',
      name: 'Ana',
    });

    const errors = await validate(dto, pipe);

    expect(errors.some((e) => e.property === 'uid')).toBe(true);
    expect(errors.filter((e) => e.property !== 'uid')).toHaveLength(0);
    expect(dto.name).toBe('Ana');
  });

  it('UpdateTenantDto rejects `id` while still accepting its real fields', async () => {
    const dto = plainToInstance(UpdateTenantDto, {
      id: 'k1',
      name: 'Kiosco',
    });

    const errors = await validate(dto, pipe);

    expect(errors.some((e) => e.property === 'id')).toBe(true);
    expect(errors.filter((e) => e.property !== 'id')).toHaveLength(0);
    expect(dto.name).toBe('Kiosco');
  });
});

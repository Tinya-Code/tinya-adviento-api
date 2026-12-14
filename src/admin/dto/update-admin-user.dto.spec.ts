import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { UpdateAdminUserDto } from './update-admin-user.dto.js';

describe('UpdateAdminUserDto (partial client-account update)', () => {
  it('accepts a partial update with only name', async () => {
    const dto = plainToInstance(UpdateAdminUserDto, { name: 'Ana Updated' });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.name).toBe('Ana Updated');
    expect(dto.phone).toBeUndefined();
  });

  it('accepts a partial update with only phone', async () => {
    const dto = plainToInstance(UpdateAdminUserDto, { phone: '+54 9 11 2345678' });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.phone).toBe('+54 9 11 2345678');
    expect(dto.name).toBeUndefined();
  });

  it('rejects non-string name and phone', async () => {
    const dto = plainToInstance(UpdateAdminUserDto, { name: 123, phone: true });

    const errors = await validate(dto, { whitelist: true });

    expect(errors.length).toBeGreaterThan(0);
  });

  it('strips unknown props under the ValidationPipe whitelist', async () => {
    const dto = plainToInstance(UpdateAdminUserDto, {
      name: 'Ana Updated',
      unknownProp: 'stripped',
    });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect((dto as unknown as Record<string, unknown>)['unknownProp']).toBeUndefined();
  });
});

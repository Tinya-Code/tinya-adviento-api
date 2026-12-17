import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';

import { UpdateSuperAdminDto } from './super-admin.dto.js';
import { globalValidationPipe } from '../../common/validation/global-validation.pipe.js';

describe('UpdateSuperAdminDto (S8: status replaces active)', () => {
  it('accepts status active', async () => {
    const dto = plainToInstance(UpdateSuperAdminDto, { status: 'active' });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.status).toBe('active');
  });

  it('accepts status suspended', async () => {
    const dto = plainToInstance(UpdateSuperAdminDto, { status: 'suspended' });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.status).toBe('suspended');
  });

  it('rejects any other status with validation errors (400 through the pipe)', async () => {
    const dto = plainToInstance(UpdateSuperAdminDto, { status: 'archived' });

    const errors = await validate(dto, { whitelist: true });

    expect(errors.length).toBeGreaterThan(0);
    const messages = errors.flatMap((e) => Object.values(e.constraints ?? {}));
    expect(messages.join(' ')).toMatch(/active.*suspended|suspended.*active/);
  });

  it('omits status when not sent', async () => {
    const dto = plainToInstance(UpdateSuperAdminDto, { name: 'Ana' });

    const errors = await validate(dto, { whitelist: true });

    expect(errors).toHaveLength(0);
    expect(dto.status).toBeUndefined();
  });

  it('the removed `active` field is rejected by the global pipe (forbidNonWhitelisted)', async () => {
    await expect(
      globalValidationPipe.transform(
        { email: 'ana@example.com', active: true },
        { type: 'body', metatype: UpdateSuperAdminDto },
      ),
    ).rejects.toThrow(BadRequestException);
  });
});

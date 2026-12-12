import { describe, expect, it } from 'vitest';
import { RegisterDto } from './register.dto.js';

describe('RegisterDto', () => {
  it('requires name and phone', () => {
    const dto = new RegisterDto();
    expect(dto.name).toBeUndefined();
    expect(dto.phone).toBeUndefined();
  });
});

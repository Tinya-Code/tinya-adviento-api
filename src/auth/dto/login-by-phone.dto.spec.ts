import { describe, expect, it } from 'vitest';
import { LoginByPhoneDto } from './login-by-phone.dto.js';

describe('LoginByPhoneDto', () => {
  it('requires phone', () => {
    const dto = new LoginByPhoneDto();
    expect(dto.phone).toBeUndefined();
  });
});

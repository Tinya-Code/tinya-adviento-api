import { describe, expect, it } from 'vitest';
import {
  benefitLabel,
  generateCouponCode,
  isValidCouponCodeFormat,
  toPublicCoupon,
} from './coupon-code.util.js';

describe('coupon-code.util', () => {
  it('generates codes matching {prefix}-{day:02d}-{4}-{5}', () => {
    const code = generateCouponCode('en-cafe!', 6);
    expect(code).toMatch(/^ENCAFE-06-[A-Z0-9]{4}-[A-Z0-9]{5}$/);
    expect(isValidCouponCodeFormat(code)).toBe(true);
  });

  it('rejects malformed codes', () => {
    expect(isValidCouponCodeFormat('bad-code')).toBe(false);
    expect(isValidCouponCodeFormat('EN-6-ABCD-12345')).toBe(false);
  });

  it('derives benefitLabel from discount and falls back to text', () => {
    expect(benefitLabel({ type: 'percentage', value: 20 }, 'ignored')).toBe(
      '20% de descuento',
    );
    expect(benefitLabel({ type: 'percent', value: 15 }, 'ignored')).toBe(
      '15% de descuento',
    );
    expect(benefitLabel({ type: 'fixed', value: 15, currency: 'S/' })).toBe(
      'S/ 15 de descuento',
    );
    expect(benefitLabel(undefined, 'Café gratis')).toBe('Café gratis');
  });

  it('derives expired status at read time without mutating stored status', () => {
    const coupon = toPublicCoupon({
      code: 'EN-01-ABCD-12345',
      campaignId: 'c_1',
      day: 1,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2020-01-01',
      validUntil: '2020-01-31',
      titulo: 'Promo',
      beneficio: '10% off',
      issuedAt: '2020-01-01T00:00:00Z',
    });

    expect(coupon.status).toBe('expired');
  });
});

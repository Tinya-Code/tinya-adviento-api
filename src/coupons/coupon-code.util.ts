import { randomInt } from 'node:crypto';
import {
  CouponDocument,
  DiscountSpec,
  PublicCoupon,
} from '../common/types/campaign.types.js';
import { isExpiredInLima } from '../common/utils/date.util.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const COUPON_CODE_REGEX = /^[A-Z0-9]+-\d{2}-[A-Z0-9]{4}-[A-Z0-9]{5}$/;

function randomSegment(length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return out;
}

export function sanitizePrefix(rawPrefix?: string): string {
  const cleaned = (rawPrefix ?? 'AV')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
  return cleaned || 'AV';
}

export function generateCouponCode(rawPrefix: string | undefined, day: number): string {
  const prefix = sanitizePrefix(rawPrefix);
  const dayPadded = String(day).padStart(2, '0');
  return `${prefix}-${dayPadded}-${randomSegment(4)}-${randomSegment(5)}`;
}

export function isValidCouponCodeFormat(code: string): boolean {
  return COUPON_CODE_REGEX.test(code);
}

export function benefitLabel(
  discount?: DiscountSpec,
  fallback?: string,
): string {
  if (discount && typeof discount.value === 'number') {
    if (discount.type === 'percent' || discount.type === 'percentage') {
      return `${discount.value}% de descuento`;
    }
    if (discount.type === 'fixed') {
      const currency = discount.currency ?? 'S/';
      return `${currency} ${discount.value} de descuento`;
    }
  }
  return fallback ?? '';
}

export function toPublicCoupon(doc: CouponDocument): PublicCoupon {
  const derivedStatus =
    doc.status === 'issued' && isExpiredInLima(doc.validUntil)
      ? 'expired'
      : doc.status;

  return {
    code: doc.code,
    campaignId: doc.campaignId,
    day: doc.day,
    status: derivedStatus,
    validFrom: doc.validFrom,
    ...(doc.validUntil ? { validUntil: doc.validUntil } : {}),
    titulo: doc.titulo,
    beneficio: doc.beneficio,
    ...(doc.condiciones ? { condiciones: doc.condiciones } : {}),
    ...(doc.redeemedAt ? { redeemedAt: doc.redeemedAt } : {}),
  };
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { FirebaseService } from '../firebase/firebase.service.js';
import { CouponsService } from './coupons.service.js';

function createMockFirebase(docData?: Record<string, unknown>) {
  const txUpdate = vi.fn();
  const docRef = {
    id: 'EN-08-K3F9-7QX2M',
    get: async () => snapshot,
  };
  const snapshot = {
    exists: Boolean(docData),
    data: () => docData,
  };

  const firestore = {
    collection: () => ({
      doc: () => docRef,
    }),
    runTransaction: async (fn: (tx: any) => Promise<any>) => {
      const tx = {
        get: async () => snapshot,
        update: txUpdate,
      };
      return fn(tx);
    },
  };

  return {
    firebaseService: { firestore } as unknown as FirebaseService,
    txUpdate,
  };
}

describe('CouponsService', () => {
  it('throws 400 for malformed coupon code', async () => {
    const { firebaseService } = createMockFirebase();
    const service = new CouponsService(firebaseService);
    await expect(service.redeemCoupon('invalid', 'cashier_1')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('throws 404 when coupon does not exist', async () => {
    const { firebaseService } = createMockFirebase(undefined);
    const service = new CouponsService(firebaseService);
    await expect(
      service.redeemCoupon('EN-08-K3F9-7QX2M', 'cashier_1'),
    ).rejects.toThrow(NotFoundException);
  });

  it('throws 409 with redeemedAt even if coupon is also expired (order matters)', async () => {
    const { firebaseService } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'redeemed',
      clientId: 'u_1',
      validFrom: '2020-12-08',
      validUntil: '2020-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2020-12-08T10:00:00Z',
      redeemedAt: '2020-12-09T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    await expect(
      service.redeemCoupon('EN-08-K3F9-7QX2M', 'u_1'),
    ).rejects.toThrow(ConflictException);
  });

  it('throws 410 with validUntil when issued coupon is expired', async () => {
    const { firebaseService } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2020-12-08',
      validUntil: '2020-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2020-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    await expect(
      service.redeemCoupon('EN-08-K3F9-7QX2M', 'u_1'),
    ).rejects.toThrow(GoneException);
  });

  it('redeems an active issued coupon and records redeemedAt + redeemedBy', async () => {
    const { firebaseService, txUpdate } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    const result = await service.redeemCoupon('EN-08-K3F9-7QX2M', 'u_1');
    expect(result.status).toBe('redeemed');
    expect(result.redeemedAt).toBeDefined();
    expect(txUpdate).toHaveBeenCalledOnce();
  });

  it('throws 403 when another client tries to redeem a coupon they do not own (S3)', async () => {
    const { firebaseService, txUpdate } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    await expect(
      service.redeemCoupon('EN-08-K3F9-7QX2M', 'u_intruso'),
    ).rejects.toThrow(ForbiddenException);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('allows admin redemption with skipOwnerCheck when campaign matches', async () => {
    const { firebaseService, txUpdate } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_client',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    const result = await service.redeemCoupon('EN-08-K3F9-7QX2M', 'u_admin', {
      skipOwnerCheck: true,
      expectedCampaignId: 'c_1',
    });
    expect(result.status).toBe('redeemed');
    expect(txUpdate).toHaveBeenCalledOnce();
    expect(txUpdate.mock.calls[0][1].redeemedBy).toBe('u_admin');
  });

  it('throws 404 with expectedCampaignId when coupon belongs to another campaign', async () => {
    const { firebaseService, txUpdate } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_other',
      day: 8,
      status: 'issued',
      clientId: 'u_client',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    await expect(
      service.redeemCoupon('EN-08-K3F9-7QX2M', 'u_admin', {
        skipOwnerCheck: true,
        expectedCampaignId: 'c_1',
      }),
    ).rejects.toThrow(NotFoundException);
    expect(txUpdate).not.toHaveBeenCalled();
  });

  it('reads a coupon by code for its owner', async () => {
    const { firebaseService } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    const result = await service.getCouponByCode('EN-08-K3F9-7QX2M', 'u_1');

    expect(result.code).toBe('EN-08-K3F9-7QX2M');
  });

  it('throws 403 when another client reads a coupon by code (S3)', async () => {
    const { firebaseService } = createMockFirebase({
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    });
    const service = new CouponsService(firebaseService);

    await expect(
      service.getCouponByCode('EN-08-K3F9-7QX2M', 'u_intruso'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('attaches businessName and campaignSlug on getCouponByCode when matching campaign exists', async () => {
    const couponDoc = {
      code: 'EN-08-K3F9-7QX2M',
      campaignId: 'c_1',
      day: 8,
      status: 'issued',
      clientId: 'u_1',
      validFrom: '2026-12-08',
      validUntil: '2099-12-31',
      titulo: 'Café',
      beneficio: 'Gratis',
      issuedAt: '2026-12-08T10:00:00Z',
    };
    const firestore = {
      collection: vi.fn((name: string) => {
        if (name === 'coupons') {
          return {
            doc: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({
                exists: true,
                data: () => couponDoc,
              }),
            }),
          };
        }
        return {
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              get: vi.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    data: () => ({
                      id: 'c_1',
                      slug: 'cafe-sol',
                      config: { negocio: { nombre: 'Café Sol' } },
                    }),
                  },
                ],
              }),
            }),
          }),
        };
      }),
    };
    const service = new CouponsService(
      { firestore } as unknown as FirebaseService,
    );

    const result = await service.getCouponByCode('EN-08-K3F9-7QX2M', 'u_1');

    expect(result.businessName).toBe('Café Sol');
    expect(result.campaignSlug).toBe('cafe-sol');
  });
});

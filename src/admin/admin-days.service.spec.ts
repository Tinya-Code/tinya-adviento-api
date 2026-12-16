import { plainToInstance } from 'class-transformer';
import { describe, expect, it, vi } from 'vitest';

import type { FirebaseService } from '../firebase/firebase.service.js';
import { AdminDaysService } from './admin-days.service.js';
import { CreateDayDto, UpdateDayDto } from './dto/day-content.dto.js';

// `resolveTenantCampaign` is a module function, not injectable: stub it so the
// service under test gets a campaign without touching Firestore lookups.
vi.mock('./admin-campaign.helper.js', () => ({
  resolveTenantCampaign: vi.fn(async () => ({
    slug: 'aviento',
    tenantId: 't_aviento',
    config: {},
  })),
}));

const sessionUser = { id: 'u_admin', tenantId: 't_aviento' } as any;

function createMockFirebase(existingDay?: Record<string, unknown>) {
  const setMock = vi.fn();
  const updateMock = vi.fn();
  const commitMock = vi.fn(async () => undefined);

  const daySnap = {
    exists: existingDay !== undefined,
    data: () => existingDay,
  };
  const dayRef = { get: vi.fn(async () => daySnap) };
  const campaignRef = {
    collection: vi.fn(() => ({ doc: vi.fn(() => dayRef) })),
  };
  const firestore = {
    collection: vi.fn(() => ({ doc: vi.fn(() => campaignRef) })),
    batch: vi.fn(() => ({
      set: setMock,
      update: updateMock,
      commit: commitMock,
    })),
  };

  return {
    firebaseService: { firestore } as unknown as FirebaseService,
    setMock,
    updateMock,
    commitMock,
  };
}

function createService(existingDay?: Record<string, unknown>) {
  const mocks = createMockFirebase(existingDay);
  const service = new AdminDaysService(mocks.firebaseService);
  return { service, ...mocks };
}

/** Deep check: no `undefined` value anywhere in the written object. */
function hasUndefined(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some(hasUndefined);
  }
  if (value !== null && typeof value === 'object') {
    return Object.values(value).some(hasUndefined);
  }
  return false;
}

/**
 * Regression: Firestore rejects `undefined` values
 * ("Cannot use \"undefined\" as a Firestore value"). With target ES2023,
 * `useDefineForClassFields` makes every DTO field declaration an own
 * property, so unset optionals are own keys with `undefined`; `Object.assign`
 * copies them straight into `batch.set`. These tests reproduce the payload
 * the HTTP layer builds (`plainToInstance`) and pin that no `undefined`
 * reaches the write.
 */
describe('AdminDaysService.createDay', () => {
  it('writes no undefined values when optional DTO fields are left unset', async () => {
    const { service, setMock, commitMock } = createService();
    const dto = plainToInstance(CreateDayDto, {
      day: 6,
      tipo: 'cupon',
      titulo: 'Café',
    });

    await service.createDay(sessionUser, dto);

    expect(commitMock).toHaveBeenCalledTimes(1);
    const written = setMock.mock.calls[0][1] as Record<string, unknown>;
    expect(written).toEqual({ day: 6, tipo: 'cupon', titulo: 'Café' });
    expect('beneficio' in written).toBe(false);
    expect(hasUndefined(written)).toBe(false);
  });

  it('strips undefined values nested inside discount', async () => {
    const { service, setMock } = createService();
    const dto = plainToInstance(CreateDayDto, {
      day: 8,
      tipo: 'cupon',
      discount: { type: 'percent', value: undefined as unknown as number },
    });

    await service.createDay(sessionUser, dto);

    const written = setMock.mock.calls[0][1] as Record<string, unknown>;
    expect(written).toEqual({ day: 8, tipo: 'cupon', discount: { type: 'percent' } });
    expect(hasUndefined(written)).toBe(false);
  });
});

describe('AdminDaysService.updateDay', () => {
  it('preserves existing values when the update DTO leaves optional fields unset', async () => {
    const existing = {
      day: 6,
      tipo: 'cupon',
      titulo: 'Viejo',
      beneficio: '20% OFF',
    };
    const { service, setMock } = createService(existing);
    const dto = plainToInstance(UpdateDayDto, {
      day: 6,
      tipo: 'cupon',
      titulo: 'Nuevo',
    });

    await service.updateDay(sessionUser, '6', dto);

    const written = setMock.mock.calls[0][1] as Record<string, unknown>;
    expect(written).toEqual({
      day: 6,
      tipo: 'cupon',
      titulo: 'Nuevo',
      beneficio: '20% OFF',
    });
    expect(hasUndefined(written)).toBe(false);
  });
});

import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { AdminDaysController } from './admin-days.controller.js';
import type { AdminDaysService } from './admin-days.service.js';

function createController() {
  const daysService = {
    listDays: vi.fn(),
    getDay: vi.fn(),
    createDay: vi.fn(),
    updateDay: vi.fn(),
    deleteDay: vi.fn(),
  } as unknown as AdminDaysService;
  const controller = new AdminDaysController(daysService);
  return { controller, daysService };
}

const user = { id: 'a1', email: '', name: 'Admin', role: 'admin' as const, tenantId: 't1' };

describe('AdminDaysController', () => {
  it('maps PATCH :key to the same path as PUT :key (S1)', () => {
    const patchMeta = Reflect.getMetadata(
      METHOD_METADATA,
      AdminDaysController.prototype.patchDay,
    );
    const patchPath = Reflect.getMetadata(
      PATH_METADATA,
      AdminDaysController.prototype.patchDay,
    );
    const putPath = Reflect.getMetadata(
      PATH_METADATA,
      AdminDaysController.prototype.updateDay,
    );

    expect(patchMeta).toBe(RequestMethod.PATCH);
    expect(patchPath).toBe(putPath);
  });

  it('PATCH delegates to updateDay like PUT', async () => {
    const { controller, daysService } = createController();
    const dto = { titulo: 'Día 3' } as any;
    const expected = { day: 3, titulo: 'Día 3' };
    daysService.updateDay.mockResolvedValue(expected);

    const result = await controller.patchDay(user, '3', dto, 't1');

    expect(daysService.updateDay).toHaveBeenCalledOnce();
    expect(daysService.updateDay).toHaveBeenCalledWith(user, '3', dto, 't1');
    expect(result).toEqual({ data: expected });
  });
});

import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { CouponsModule } from './coupons.module.js';
import { CouponsService } from './coupons.service.js';

/** `GLOBAL_MODULE_METADATA` from `@nestjs/common` (literal: the named export
 *  does not survive vitest's CJS interop). */
const GLOBAL_MODULE_METADATA = '__module:global__';

/**
 * Module wiring regression: AdminCouponsService injects CouponsService, but
 * AdminModule does not import CouponsModule. The injection therefore relies on
 * CouponsModule being global AND exporting CouponsService — the same shape as
 * FirebaseModule. A missing `exports` only explodes at Nest bootstrap
 * (`UnknownDependenciesException`), which unit specs that construct services
 * directly never exercise.
 */
describe('CouponsModule wiring', () => {
  it('exports CouponsService so other modules can inject it', () => {
    const exports: unknown[] = Reflect.getMetadata('exports', CouponsModule) ?? [];
    expect(exports).toContain(CouponsService);
  });

  it('is a global module, matching the FirebaseModule precedent', () => {
    expect(Reflect.getMetadata(GLOBAL_MODULE_METADATA, CouponsModule)).toBe(true);
  });
});

import { describe, expect, it, vi } from 'vitest';

import type { CampaignConfig } from '../common/types/campaign.types.js';
import { mergeCampaignUpdate, resolveTenantCampaign } from './admin-campaign.helper.js';

/**
 * Tenant resolution (S5): a superadmin's explicit `?tenantId=` wins, the
 * session tenant is the deterministic fallback, and with no tenant at all
 * the request fails 400 — never an arbitrary tenant. Admins always resolve
 * to their own session tenant; the query param cannot move them.
 */
describe('resolveTenantCampaign', () => {
  const CAMPAIGN = { id: 'c1', slug: 'aviento', tenantId: 't_session', config: {} };

  function fakeFirebase(hasCampaign: boolean) {
    const get = vi.fn(async () =>
      hasCampaign
        ? { empty: false, docs: [{ data: () => CAMPAIGN }] }
        : { empty: true, docs: [] },
    );
    const limit = vi.fn(() => ({ get }));
    const where = vi.fn(() => ({ limit }));
    const collection = vi.fn(() => ({ where }));
    const firebaseService = { firestore: { collection } } as any;
    return { firebaseService, collection, where };
  }

  const superadmin = { id: 'sa1', role: 'superadmin' as const, tenantId: 't_session' };
  const admin = { id: 'a1', role: 'admin' as const, tenantId: 't_admin' };

  it('superadmin with explicit tenantId queries that tenant', async () => {
    const { firebaseService, where } = fakeFirebase(true);

    const result = await resolveTenantCampaign(firebaseService, superadmin, 't_other');

    expect(where).toHaveBeenCalledWith('tenantId', '==', 't_other');
    expect(result.slug).toBe('aviento');
  });

  it('superadmin without tenantId falls back to the session tenant (deterministic)', async () => {
    const { firebaseService, where } = fakeFirebase(true);

    await resolveTenantCampaign(firebaseService, superadmin, undefined);

    expect(where).toHaveBeenCalledWith('tenantId', '==', 't_session');
  });

  it('fails 400 when no tenant is available at all', async () => {
    const { firebaseService, where } = fakeFirebase(false);
    const orphan = { id: 'sa2', role: 'superadmin' as const };

    await expect(
      resolveTenantCampaign(firebaseService, orphan as any, undefined),
    ).rejects.toThrow('tenantId is required');
    // The ref is taken before the guard, but no query ever runs.
    expect(where).not.toHaveBeenCalled();
  });

  it('admin always resolves to the session tenant — the query param cannot move them', async () => {
    const { firebaseService, where } = fakeFirebase(true);

    await resolveTenantCampaign(firebaseService, admin, 't_attacker');

    expect(where).toHaveBeenCalledWith('tenantId', '==', 't_admin');
  });
});

/**
 * The admin form only renders its own schema fields, so the PUT body never
 * carries everything the stored config holds (e.g. `dias`). Replacing the
 * whole config destroyed those keys — saving Campaign Settings wiped the
 * calendar days. `mergeCampaignUpdate` keeps what the body omits.
 */
describe('mergeCampaignUpdate', () => {
  const stored: CampaignConfig = {
    negocio: { nombre: 'Adviento', prefijo: 'AV' },
    calendario: { totalDias: 24, fechaInicio: '2026-12-01', unlockMode: 'fecha' },
    diseno: {
      tipo: 'clasico',
      icono: '☕',
      columnas: 4,
      separacion: 10,
      radio: 18,
      mezclar: true,
      semilla: 42,
      mosaico: ['2x1', '1x1', '1x1', '2x2', '1x1', '1x2', '1x1', '1x1'],
      tetrisColumnas: 6,
      mapa: ['...AA...', '..BAAC..', '..BBCC..', '.DDEEFF.', '.DGEEHF.', 'IGGJJHHK', 'IIIJJKKK', '...LL...'],
    },
    canje: { metodo: 'ambos', pin: '4321', secreto: 'clave-secreta' },
    dias: { '1': { day: 1, tipo: 'mensaje', titulo: 'Bienvenida' } },
  };

  it('preserves keys the body does not send (dias survives a form save)', () => {
    const body = {
      negocio: { nombre: 'Adviento', prefijo: 'AV' },
      calendario: { totalDias: 24, fechaInicio: '2026-12-01', unlockMode: 'fecha' },
    };
    const merged = mergeCampaignUpdate(stored, body);
    expect(merged.dias).toEqual(stored.dias);
  });

  it('overwrites keys the body does send', () => {
    const merged = mergeCampaignUpdate(stored, {
      calendario: { totalDias: 24, fechaInicio: '2026-12-05', unlockMode: 'todo' },
    });
    expect(merged.calendario.fechaInicio).toBe('2026-12-05');
    expect(merged.calendario.unlockMode).toBe('todo');
    expect(merged.negocio).toEqual(stored.negocio);
  });

  it('keeps canje.pin/secreto the GET never exposes so a save cannot drop them', () => {
    const merged = mergeCampaignUpdate(stored, { canje: { metodo: 'pin' } });
    expect(merged.canje?.metodo).toBe('pin');
    expect(merged.canje?.pin).toBe('4321');
    expect(merged.canje?.secreto).toBe('clave-secreta');
  });

  // adviento-config-cleanup S3: `diseno` sólo conserva `tipo` en el save —
  // icono/columnas/mapa son UI del frontend (DESIGN_DEFAULT en tinya).
  it('slims diseno to tipo on save; the rest of the board is frontend-owned', () => {
    const merged = mergeCampaignUpdate(stored, { diseno: { tipo: 'arbol' } });
    expect(merged.diseno).toEqual({ tipo: 'arbol' });
  });

  it('keeps negocio.prefijo when the body only sends nombre', () => {
    const merged = mergeCampaignUpdate(stored, { negocio: { nombre: 'X' } });
    expect(merged.negocio?.nombre).toBe('X');
    expect(merged.negocio?.prefijo).toBe('AV');
  });

  // `diseno.mosaico` ya no sirve como caso (S3 lo achica a `tipo` en el
  // sanitize): la semántica de "arrays se reemplazan enteros" se pinnea
  // con una clave genérica — mergeObjects no concatena jamás arreglos.
  it('replaces arrays wholesale instead of merging them element-wise', () => {
    const withArray = { ...stored, etiquetas: ['a', 'b', 'c'] } as CampaignConfig;
    const merged = mergeCampaignUpdate(withArray, { etiquetas: ['1x1'] });
    expect(merged.etiquetas).toEqual(['1x1']);
  });

  it('sets tema when the body sends it', () => {
    const merged = mergeCampaignUpdate(stored, { tema: 'polar' });
    expect(merged.tema).toBe('polar');
  });

  it('still strips forbidden fields from the body (fechaSimulada/modo)', () => {
    const merged = mergeCampaignUpdate(stored, {
      fechaSimulada: '2026-12-24',
      modo: 'simulada',
    } as unknown as Record<string, unknown>);
    expect(merged.fechaSimulada).toBeUndefined();
    expect(merged.modo).toBeUndefined();
    expect(merged.dias).toEqual(stored.dias);
  });

  it('strips the removed groups redes/contacto/colores so the write path returns a clean config', () => {
    const merged = mergeCampaignUpdate(stored, {
      redes: { instagram: '@adviento' },
      contacto: { email: 'hola@adviento.local' },
      colores: { primario: '#ff0000' },
    } as unknown as Record<string, unknown>);
    expect(merged.redes).toBeUndefined();
    expect(merged.contacto).toBeUndefined();
    expect(merged.colores).toBeUndefined();
    expect(merged.dias).toEqual(stored.dias);
  });
});

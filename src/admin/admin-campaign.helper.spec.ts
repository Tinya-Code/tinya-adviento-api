import { describe, expect, it } from 'vitest';

import type { CampaignConfig } from '../common/types/campaign.types.js';
import { mergeCampaignUpdate } from './admin-campaign.helper.js';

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

  it('keeps the fixed diseno keys when the body only sends tipo', () => {
    const merged = mergeCampaignUpdate(stored, { diseno: { tipo: 'arbol' } });
    expect(merged.diseno?.tipo).toBe('arbol');
    expect(merged.diseno?.icono).toBe(stored.diseno.icono);
    expect(merged.diseno?.columnas).toBe(stored.diseno.columnas);
    expect(merged.diseno?.mapa).toEqual(stored.diseno.mapa);
  });

  it('keeps negocio.prefijo when the body only sends nombre', () => {
    const merged = mergeCampaignUpdate(stored, { negocio: { nombre: 'X' } });
    expect(merged.negocio?.nombre).toBe('X');
    expect(merged.negocio?.prefijo).toBe('AV');
  });

  it('replaces arrays wholesale instead of merging them element-wise', () => {
    const merged = mergeCampaignUpdate(stored, { diseno: { mosaico: ['1x1'] } });
    expect(merged.diseno?.mosaico).toEqual(['1x1']);
    expect(merged.diseno?.mosaico).toHaveLength(1);
    expect(merged.diseno?.icono).toBe(stored.diseno.icono);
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

import { describe, expect, it } from 'vitest';

import { sanitizeCampaignConfig } from './campaign.types.js';

// adviento-config-cleanup S1-S3: la API no sirve ni setea UI del frontend.
// `nieve` se descarta; `diseno` sólo conserva `tipo`; `intro` sólo
// `animacion`. Los grupos de dominio (pagina, calendario, dias) sobreviven.
describe('sanitizeCampaignConfig · UI-owned groups (S1-S3)', () => {
  const legacyConfig = {
    negocio: { nombre: 'Adviento', prefijo: 'AD' },
    pagina: { titulo: 'Calendario de Adviento' },
    calendario: { totalDias: 12, fechaInicio: '2026-12-13', unlockMode: 'fecha' },
    diseno: {
      tipo: 'arbol',
      icono: '🎁',
      columnas: 6,
      separacion: 12,
      radio: 14,
      mapa: ['...AA...'],
    },
    intro: {
      activa: true,
      animacion: 'santa',
      globo: '¡Jo, jo, jo!',
      duracion: 6,
      frecuencia: 'siempre',
      mensajes: { campana: 'sorpresa' },
    },
    nieve: { activa: true, cantidad: 140, color: '#ffffff' },
    dias: { '1': { day: 1, tipo: 'cupon' } },
  };

  it('drops nieve entirely', () => {
    const sanitized = sanitizeCampaignConfig(legacyConfig);
    expect(sanitized).not.toHaveProperty('nieve');
  });

  it('keeps only diseno.tipo', () => {
    const sanitized = sanitizeCampaignConfig(legacyConfig);
    expect(sanitized.diseno).toEqual({ tipo: 'arbol' });
  });

  it('keeps only intro.animacion', () => {
    const sanitized = sanitizeCampaignConfig(legacyConfig);
    expect(sanitized.intro).toEqual({ animacion: 'santa' });
  });

  it('preserves domain groups untouched', () => {
    const sanitized = sanitizeCampaignConfig(legacyConfig);
    expect(sanitized.pagina).toEqual({ titulo: 'Calendario de Adviento' });
    expect(sanitized.calendario?.totalDias).toBe(12);
    expect(sanitized.dias).toEqual({ '1': { day: 1, tipo: 'cupon' } });
    expect(sanitized.negocio?.nombre).toBe('Adviento');
  });
});

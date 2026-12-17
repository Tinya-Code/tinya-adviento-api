import { describe, expect, it } from 'vitest';
import { buildDefaultCampaign } from './default-campaign.factory.js';

describe('default-campaign.factory', () => {
  it('builds a draft campaign with the fixed 12-day template', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });

    expect(campaign.status).toBe('draft');
    expect(campaign.tenantId).toBe('t_1234');
    expect(campaign.slug).toBe('cafe-sol-1234');
    expect(campaign.config.calendario).toEqual({
      preset: '12-navidad',
      totalDias: 12,
      fechaInicio: '2026-12-13',
      unlockMode: 'fecha',
    });
    expect(campaign.config.tema).toBe('clasico');
    expect(campaign.config.negocio?.prefijo).toBe('CAFE');
  });

  // adviento-config-cleanup S3: `diseno` sólo conserva `tipo` — el resto
  // (icono, columnas, mapa…) es UI del frontend y vive en DESIGN_DEFAULT.
  it('writes only diseno.tipo; the rest of the board is frontend-owned', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(campaign.config.diseno).toEqual({ tipo: 'arbol' });
  });

  // adviento-config-cleanup S1-S2: `nieve` desaparece y `intro` sólo
  // conserva `animacion` (lo único que el API debe escoger).
  it('writes the fixed pagina and the slim intro group, without nieve', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(campaign.config.pagina).toEqual({
      titulo: 'Calendario de Adviento',
      subtitulo: 'Cada día una sorpresa para ti',
      pie: 'Promociones sujetas a las condiciones de cada cupón.',
    });
    expect(campaign.config.intro).toEqual({ animacion: 'santa' });
    expect(campaign.config.nieve).toBeUndefined();
  });

  it('seeds exactly days 1..12 keyed as strings, each carrying its day number', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(Object.keys(campaign.config.dias)).toEqual([
      '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12',
    ]);
    for (const [key, day] of Object.entries(campaign.config.dias)) {
      expect(day.day).toBe(Number(key));
    }
  });

  // adviento-config-cleanup S6: los tipos y la forma del template; el
  // contenido en sí es temática de salón de belleza (ver test siguiente).
  it('marks day 6, 9 and 10 as enlace; day 10 has titulo and boton; day 1 discount is percent', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(campaign.config.dias['6']?.tipo).toBe('enlace');
    expect(campaign.config.dias['9']?.tipo).toBe('enlace');
    expect(campaign.config.dias['10']?.tipo).toBe('enlace');
    expect(campaign.config.dias['10']?.titulo).toBe('Galería de trabajos');
    expect(campaign.config.dias['10']?.boton).toBe('Ver galería');
    expect(campaign.config.dias['1']?.discount?.type).toBe('percent');
  });

  // S6: temática de manicurista/peluquera/salón y descuentos SENSATOS —
  // nada de 2x1, gratis ni 50%: máximo 15% o S/15 de descuento fijo.
  it('seeds salon-themed days with moderate discounts, no giveaways', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    const dias = Object.values(campaign.config.dias);
    const cupones = dias.filter((dia) => dia.tipo === 'cupon');
    expect(cupones).toHaveLength(5);
    for (const cupon of cupones) {
      expect(['percent', 'fixed']).toContain(cupon.discount?.type);
      const value = cupon.discount?.value ?? 0;
      expect(value).toBeLessThanOrEqual(15);
    }
    expect(campaign.config.dias['1']?.titulo).toBe('Manicura gel');
    expect(campaign.config.dias['1']?.beneficio).toBe('10% OFF');
    expect(campaign.config.dias['5']?.titulo).toBe('Corte y peinado');
    expect(campaign.config.dias['12']?.texto).toContain('Gracias');
  });

  it('contains no removed groups: redes, contacto, colores, canje, negocio.direccion', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(campaign.config.redes).toBeUndefined();
    expect(campaign.config.contacto).toBeUndefined();
    expect(campaign.config.colores).toBeUndefined();
    expect(campaign.config.canje).toBeUndefined();
    expect(campaign.config.negocio?.direccion).toBeUndefined();
  });
});

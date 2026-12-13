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
      totalDias: 12,
      fechaInicio: '2026-12-13',
      unlockMode: 'fecha',
    });
    expect(campaign.config.tema).toBe('clasico');
    expect(campaign.config.negocio?.prefijo).toBe('CAFE');
  });

  it('writes the fixed diseno group: tipo arbol and the fixed keys preserved', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    const diseno = campaign.config.diseno;
    expect(diseno?.tipo).toBe('arbol');
    expect(diseno).toEqual({
      tipo: 'arbol',
      icono: '🎁',
      columnas: 6,
      separacion: 12,
      radio: 14,
      mezclar: false,
      semilla: 7,
      mosaico: ['2x2', '1x1', '1x1', '1x2', '2x1', '1x1', '1x1', '1x1'],
      tetrisColumnas: 8,
      mapa: [
        '...AA...',
        '..BAAC..',
        '..BBCC..',
        '.DDEEFF.',
        '.DGEEHF.',
        'IGGJJHHK',
        'IIIJJKKK',
        '...LL...',
      ],
    });
  });

  it('writes the fixed pagina, intro and nieve groups', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(campaign.config.pagina).toEqual({
      titulo: 'Calendario de Adviento',
      subtitulo: 'Cada día una sorpresa para ti',
      pie: 'Promociones sujetas a las condiciones de cada cupón.',
    });
    expect(campaign.config.intro).toEqual({
      activa: true,
      animacion: 'santa',
      globo: '¡Jo, jo, jo!',
      duracion: 6,
      frecuencia: 'siempre',
      mensajes: {
        antes: '{negocio} está preparando tus sorpresas. ¡Empezamos el {inicio}!',
        campana:
          '{negocio} tiene una sorpresa para ti hoy. Faltan {faltan} para Navidad.',
        navidad: '¡Feliz Navidad! De parte de toda la familia de {negocio}.',
        anioNuevo:
          '{negocio} te desea un próspero Año Nuevo. ¡Gracias por acompañarnos!',
        cualquier:
          'En {negocio} siempre es un buen día para consentirte. ¡Qué alegría verte!',
      },
    });
    expect(campaign.config.nieve).toEqual({
      activa: true,
      cantidad: 140,
      velocidad: 1,
      tamano: 2.5,
      viento: 0.3,
      color: '#ffffff',
    });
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

  it('marks day 6 and day 10 as enlace; day 10 has no titulo; day 1 discount is nxm', () => {
    const campaign = buildDefaultCampaign({
      tenantId: 't_1234',
      tenantName: 'Café Sol',
    });
    expect(campaign.config.dias['6']?.tipo).toBe('enlace');
    expect(campaign.config.dias['10']?.tipo).toBe('enlace');
    expect('titulo' in (campaign.config.dias['10'] ?? {})).toBe(false);
    expect(campaign.config.dias['1']?.discount?.type).toBe('nxm');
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

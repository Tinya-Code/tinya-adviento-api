import {
  CampaignDocument,
  CampaignStatus,
  DayContent,
  DiscountSpec,
} from '../common/types/campaign.types.js';
import { nowIsoUtc } from '../common/utils/date.util.js';

export interface BuildDefaultCampaignOptions {
  tenantId: string;
  tenantName: string;
  slug?: string;
  status?: CampaignStatus;
}

export function slugify(input: string): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'campaign';
}

export function buildDefaultCampaign(
  options: BuildDefaultCampaignOptions,
): CampaignDocument {
  const slug = options.slug ?? `${slugify(options.tenantName)}-${options.tenantId.slice(-4)}`;
  const prefix = slugify(options.tenantName).replace(/-/g, '').slice(0, 4).toUpperCase() || 'AV';

  const dias: Record<string, DayContent> = {
    '1': {
      day: 1,
      tipo: 'cupon',
      titulo: 'Café de olla',
      beneficio: '2x1',
      discount: { type: 'nxm', buy: 2, pay: 1 } as DiscountSpec,
      condiciones: 'Solo para llevar.',
    },
    '2': {
      day: 2,
      tipo: 'mensaje',
      icono: '☕',
      texto: 'Remoja el molino 30 segundos antes de servir.',
    },
    '3': {
      day: 3,
      tipo: 'cupon',
      titulo: 'Brownie de la casa',
      beneficio: '20% OFF',
      discount: { type: 'percent', value: 20 },
      condiciones: 'No acumulable con otras promociones.',
    },
    '4': {
      day: 4,
      tipo: 'mensaje',
      icono: '🎄',
      texto: 'Gracias por dejarnos ser parte de tu año.',
    },
    '5': {
      day: 5,
      tipo: 'cupon',
      titulo: 'Baguette gratis',
      beneficio: 'GRATIS',
      discount: { type: 'free' },
      condiciones: 'Complementa cualquier café caliente.',
    },
    '6': {
      day: 6,
      tipo: 'enlace',
      titulo: 'Nuestra tostión',
      url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      texto: 'Reemplázalo por el video de tu negocio.',
    },
    '7': {
      day: 7,
      tipo: 'mensaje',
      icono: '🫘',
      texto: 'Pregunta por el tueste claro de Etiopía.',
    },
    '8': {
      day: 8,
      tipo: 'cupon',
      titulo: 'Segundo café a mitad de precio',
      beneficio: '50% OFF',
      discount: { type: 'percent', value: 50 },
      condiciones: 'Válido con la compra de otro café caliente.',
    },
    '9': {
      day: 9,
      tipo: 'enlace',
      titulo: 'Pide por WhatsApp',
      texto: 'Diciembre se llena rápido.',
      url: 'https://wa.me/',
      boton: 'Escribir por WhatsApp',
    },
    '10': {
      day: 10,
      tipo: 'enlace',
      url: 'https://picsum.photos/seed/cafe/600/400',
      texto: 'Foto de ejemplo: coloca tus trabajos o productos.',
    },
    '11': {
      day: 11,
      tipo: 'cupon',
      titulo: 'Galleta de jengibre',
      beneficio: 'GRATIS',
      discount: { type: 'free' },
      condiciones: 'Por compra de cualquier bebida caliente.',
    },
    '12': {
      day: 12,
      tipo: 'mensaje',
      icono: '📅',
      texto: '¡Llevas 12 días de sorpresas. ¡Seguimos!',
    },
  };

  return {
    id: `c_${slug}`,
    slug,
    status: options.status ?? 'draft',
    tenantId: options.tenantId,
    createdAt: nowIsoUtc(),
    config: {
      negocio: {
        nombre: options.tenantName,
        logo: '🎄',
        prefijo: prefix,
      },
      tema: 'clasico',
      calendario: {
        totalDias: 12,
        fechaInicio: '2026-12-13',
        unlockMode: 'fecha',
      },
      diseno: {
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
      },
      pagina: {
        titulo: 'Calendario de Adviento',
        subtitulo: 'Cada día una sorpresa para ti',
        pie: 'Promociones sujetas a las condiciones de cada cupón.',
      },
      intro: {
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
      },
      nieve: {
        activa: true,
        cantidad: 140,
        velocidad: 1,
        tamano: 2.5,
        viento: 0.3,
        color: '#ffffff',
      },
      dias,
    },
  };
}

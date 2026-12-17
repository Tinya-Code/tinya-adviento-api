import {
  CampaignDocument,
  CampaignStatus,
  DayContent,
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

  // adviento-config-cleanup S6: temática de salón de belleza
  // (manicurista/peluquera) con descuentos sensatos — máximo 15% o
  // S/15 fijo, sin regalar servicios. Los textos de UI del tablero
  // (diseno/intro/nieve) ya no viven acá (S1-S3).
  const dias: Record<string, DayContent> = {
    '1': {
      day: 1,
      tipo: 'cupon',
      titulo: 'Manicura gel',
      beneficio: '10% OFF',
      discount: { type: 'percent', value: 10 },
      condiciones: 'Válido en tu próxima cita. No acumulable con otras promociones.',
    },
    '2': {
      day: 2,
      tipo: 'mensaje',
      icono: '💅',
      texto: 'Diciembre se llena rápido: reserva tu cita con anticipación.',
    },
    '3': {
      day: 3,
      tipo: 'cupon',
      titulo: 'Pedicura clásica',
      beneficio: '15% OFF',
      discount: { type: 'percent', value: 15 },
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
      titulo: 'Corte y peinado',
      beneficio: 'S/10 OFF',
      discount: { type: 'fixed', value: 10 },
      condiciones: 'Aplica en servicios de peluquería.',
    },
    '6': {
      day: 6,
      tipo: 'enlace',
      titulo: 'Reserva por WhatsApp',
      texto: 'Agenda tu cita: diciembre se llena rápido.',
      url: 'https://wa.me/',
      boton: 'Escribir por WhatsApp',
    },
    '7': {
      day: 7,
      tipo: 'mensaje',
      icono: '💡',
      texto: 'Tip: hidrata tu cabello una vez por semana para un brillo natural.',
    },
    '8': {
      day: 8,
      tipo: 'cupon',
      titulo: 'Facial hidratante',
      beneficio: '15% OFF',
      discount: { type: 'percent', value: 15 },
      condiciones: 'No acumulable con otras promociones.',
    },
    '9': {
      day: 9,
      tipo: 'enlace',
      titulo: 'Síguenos en Instagram',
      texto: 'Promociones y trabajos de la semana.',
      url: 'https://www.instagram.com/',
      boton: 'Seguir',
    },
    '10': {
      day: 10,
      tipo: 'enlace',
      titulo: 'Galería de trabajos',
      url: 'https://picsum.photos/seed/salon/600/400',
      texto: 'Foto de ejemplo: coloca tus trabajos o productos.',
      boton: 'Ver galería',
    },
    '11': {
      day: 11,
      tipo: 'cupon',
      titulo: 'Decoración de uñas',
      beneficio: '10% OFF',
      discount: { type: 'percent', value: 10 },
      condiciones: 'Válido en diseños de uñas.',
    },
    '12': {
      day: 12,
      tipo: 'mensaje',
      icono: '📅',
      texto: '¡Llevas 12 días de sorpresas! Gracias por acompañarnos este diciembre. 🎄',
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
        preset: '12-navidad',
        totalDias: 12,
        fechaInicio: '2026-12-13',
        unlockMode: 'fecha',
      },
      // adviento-config-cleanup S3: sólo `tipo` es decisión del API;
      // el tablero completo (icono, columnas, mapa…) es UI del frontend.
      diseno: {
        tipo: 'arbol',
      },
      pagina: {
        titulo: 'Calendario de Adviento',
        subtitulo: 'Cada día una sorpresa para ti',
        pie: 'Promociones sujetas a las condiciones de cada cupón.',
      },
      // adviento-config-cleanup S2: sólo `animacion` es decisión del API;
      // copy, timing y frecuencia los maneja el frontend (INTRO_DEFAULT).
      intro: {
        animacion: 'santa',
      },
      dias,
    },
  };
}

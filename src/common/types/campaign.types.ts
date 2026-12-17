export type CampaignStatus = 'draft' | 'live' | 'paused';

export type CalendarPresetId = '7-navidad' | '12-navidad' | '14-reyes' | '20-reyes';

export const CALENDAR_PRESETS: Record<
  CalendarPresetId,
  { totalDias: number; fechaInicio: string }
> = {
  '7-navidad': { totalDias: 7, fechaInicio: '2026-12-18' },
  '12-navidad': { totalDias: 12, fechaInicio: '2026-12-13' },
  '14-reyes': { totalDias: 14, fechaInicio: '2026-12-24' },
  '20-reyes': { totalDias: 20, fechaInicio: '2026-12-18' },
};

/** Infers the active duration preset from stored `preset` or `(totalDias, fechaInicio)`. */
export function inferCalendarPreset(calendario?: {
  preset?: string;
  totalDias?: number;
  fechaInicio?: string;
}): CalendarPresetId {
  if (calendario?.preset && calendario.preset in CALENDAR_PRESETS) {
    return calendario.preset as CalendarPresetId;
  }
  for (const [id, spec] of Object.entries(CALENDAR_PRESETS)) {
    if (
      calendario?.totalDias === spec.totalDias &&
      calendario?.fechaInicio === spec.fechaInicio
    ) {
      return id as CalendarPresetId;
    }
  }
  return '12-navidad';
}

export type DayType = 'cupon' | 'mensaje' | 'enlace' | 'video' | (string & {});

/** Embed provider for a `tipo: 'video'` day (S4). */
export type VideoProvider = 'youtube' | 'tiktok' | 'facebook';

export interface DiscountSpec {
  type?: 'percent' | 'fixed' | 'nxm' | 'free' | (string & {});
  value?: number;
  currency?: string;
}

export interface DayContent {
  day: number;
  tipo: DayType;
  titulo?: string;
  icono?: string;
  texto?: string;
  beneficio?: string;
  discount?: DiscountSpec;
  condiciones?: string;
  vence?: string;
  url?: string;
  boton?: string;
  /** `tipo: 'video'` (S4): which player to embed and the video URL or ID. */
  provider?: VideoProvider;
  videoUrl?: string;
}

export interface CampaignConfig {
  negocio?: {
    prefijo?: string;
    [key: string]: unknown;
  };
  /** Single palette/theme choice (was the removed `colores` group). Optional: legacy documents do not have it. */
  tema?: string;
  /**
   * Optional at the document level (S11d): raw Firestore documents may lack
   * `calendario` (fixtures and legacy docs use `config: {}`), and every read
   * path already defends with `?.` — the type must not claim otherwise.
   */
  calendario?: {
    totalDias: number;
    fechaInicio: string;
    preset?: CalendarPresetId | string;
    /** 'fecha' unlocks by real date, 'todo' unlocks everything (admin L6). */
    unlockMode?: 'fecha' | 'todo';
    [key: string]: unknown;
  };
  /**
   * `canje` is a legacy read-path guard only: the template no longer writes it
   * and it is no longer editable. It is kept so `sanitizeCampaignConfig` keeps
   * stripping `canje.pin`/`canje.secreto` from pre-existing documents and
   * `mergeCampaignUpdate` keeps re-applying them on save.
   */
  canje?: {
    vence?: string;
    metodo?: 'pin' | 'caja' | 'ambos';
    pin?: unknown;
    secreto?: unknown;
    [key: string]: unknown;
  };
  /** Board layout defaults come from doc/calendario-adviento-v2.html. */
  diseno?: {
    tipo?: string;
    [key: string]: unknown;
  };
  /**
   * Loading-screen animation choice — the ONLY `intro` key the API owns
   * (adviento-config-cleanup S2): copy, timing and frequency are frontend
   * UI (`INTRO_DEFAULT` in tinya-adviento).
   */
  intro?: {
    animacion?: string;
    [key: string]: unknown;
  };
  /** Page texts shown around the calendar. */
  pagina?: {
    titulo?: string;
    subtitulo?: string;
    pie?: string;
    [key: string]: unknown;
  };
  fechaSimulada?: unknown;
  modo?: unknown;
  /** Optional (S11d): legacy documents may ship a partial `config`. */
  dias?: Record<string, DayContent>;
  [key: string]: unknown;
}

export interface CampaignDocument {
  id: string;
  slug: string;
  status: CampaignStatus;
  /** Optional (S11d): legacy campaigns predate tenancy; reads defend with `?.`. */
  tenantId?: string;
  /** Optional (S11d): raw documents may lack `config`; reads defend with `?.`. */
  config?: CampaignConfig;
  createdAt?: string;
}

export interface PublicCampaignSummary {
  slug: string;
  nombre: string;
  logo: string;
}

export interface PublicCampaignResponse {
  id: string;
  slug: string;
  status: CampaignStatus;
  /**
   * Tenant binding of the campaign (present when the document has one).
   * adviento-config-cleanup S8: lets the public guard match the session
   * tenant against the campaign of the URL (same both-present rule as S11a).
   */
  tenantId?: string;
  config: CampaignConfig;
  openedDays: number[];
}

export type CouponStatus = 'issued' | 'redeemed' | 'expired';

export interface CouponDocument {
  code: string;
  campaignId: string;
  tenantId?: string;
  day: number;
  status: 'issued' | 'redeemed';
  clientId: string;
  validFrom: string;
  validUntil?: string;
  titulo: string;
  beneficio: string;
  condiciones?: string;
  issuedAt: string;
  redeemedAt?: string;
  redeemedBy?: string;
}

export interface PublicCoupon {
  code: string;
  campaignId: string;
  businessName?: string;
  campaignSlug?: string;
  day: number;
  status: CouponStatus;
  validFrom: string;
  validUntil?: string;
  titulo: string;
  beneficio: string;
  condiciones?: string;
  redeemedAt?: string;
}

/**
 * Keeps only the UI-owned keys the API still owns (adviento-config-cleanup
 * S1-S3): `nieve` is dropped entirely, `diseno` keeps only `tipo` and
 * `intro` only `animacion`. Domain groups (pagina, calendario, negocio,
 * dias…) pass through untouched. Used by the public read
 * (`sanitizeCampaignConfig`) and the admin write path, so a legacy
 * document is cleaned on its first save.
 */
export function stripUiOwnedGroups(config: CampaignConfig): CampaignConfig {
  const { nieve: _nieve, diseno, intro, ...rest } = config;
  return {
    ...rest,
    ...(diseno !== undefined ? { diseno: { tipo: diseno.tipo } } : {}),
    ...(intro !== undefined ? { intro: { animacion: intro.animacion } } : {}),
  };
}

/**
 * Strips write-only/internal fields from a campaign config for public reads.
 * S11d: a missing config (legacy document) normalizes to a safe empty shape —
 * `calendario`/`dias` always present so consumers never see `undefined`.
 * Also strips the frontend-owned UI groups (S1-S3, see stripUiOwnedGroups).
 */
export function sanitizeCampaignConfig(config?: CampaignConfig): CampaignConfig {
  const {
    fechaSimulada: _fs,
    modo: _m,
    redes: _redes,
    contacto: _contacto,
    colores: _colores,
    canje,
    ...rest
  } = config ?? ({} as CampaignConfig);
  const sanitizedCanje = canje
    ? (() => {
        const { pin: _pin, secreto: _sec, ...canjeRest } = canje;
        return canjeRest;
      })()
    : undefined;

  return {
    calendario: { totalDias: 0, fechaInicio: '' },
    dias: {},
    ...stripUiOwnedGroups(rest),
    ...(sanitizedCanje ? { canje: sanitizedCanje } : {}),
  } as CampaignConfig;
}

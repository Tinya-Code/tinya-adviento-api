export type CampaignStatus = 'draft' | 'live' | 'paused';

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

export interface PublicCampaignResponse {
  id: string;
  slug: string;
  status: CampaignStatus;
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
 * Strips write-only/internal fields from a campaign config for public reads.
 * S11d: a missing config (legacy document) normalizes to a safe empty shape —
 * `calendario`/`dias` always present so consumers never see `undefined`.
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
    ...rest,
    ...(sanitizedCanje ? { canje: sanitizedCanje } : {}),
  } as CampaignConfig;
}

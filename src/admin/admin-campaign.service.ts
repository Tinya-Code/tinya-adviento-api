import { HttpStatus, Injectable } from '@nestjs/common';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser } from '../common/types/auth.types.js';
import {
  CALENDAR_PRESETS,
  CalendarPresetId,
  CampaignConfig,
  CampaignDocument,
  CampaignStatus,
  DayContent,
  inferCalendarPreset,
  sanitizeCampaignConfig,
} from '../common/types/campaign.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { campaignEndISO } from '../common/utils/date.util.js';
import {
  mergeCampaignUpdate,
  resolveTenantCampaign,
} from './admin-campaign.helper.js';

export interface UpdateCurrentCampaignBody {
  status?: CampaignStatus;
  config?: CampaignConfig;
  [key: string]: unknown;
}

@Injectable()
export class AdminCampaignService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async getCurrentCampaign(
    user: SessionUser,
    requestedTenantId?: string,
  ): Promise<CampaignDocument> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );
    const sanitized = sanitizeCampaignConfig(campaign.config);
    return {
      ...campaign,
      config: {
        ...sanitized,
        calendario: {
          totalDias: sanitized.calendario?.totalDias ?? 0,
          fechaInicio: sanitized.calendario?.fechaInicio ?? '',
          ...sanitized.calendario,
          preset: inferCalendarPreset(sanitized.calendario),
        },
        status: campaign.status,
      },
    };
  }

  async updateCurrentCampaign(
    user: SessionUser,
    body: UpdateCurrentCampaignBody,
    requestedTenantId?: string,
  ): Promise<CampaignDocument> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    // Support either { config: { ... }, status? } or a direct CampaignConfig body
    const rawCandidate = (body.config ?? body) as Record<string, unknown>;
    this.assertNoForbiddenFields(rawCandidate);

    const { status: bodyConfigStatus, ...candidateConfig } = rawCandidate;
    const rawStatus = body.status ?? bodyConfigStatus;
    if (
      rawStatus !== undefined &&
      rawStatus !== 'draft' &&
      rawStatus !== 'live' &&
      rawStatus !== 'paused'
    ) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Invalid campaign status. Expected draft, live, or paused.',
      });
    }

    const nextConfig = mergeCampaignUpdate(campaign.config, candidateConfig);
    const incomingCalendario = candidateConfig['calendario'] as
      | { preset?: string }
      | undefined;
    if (incomingCalendario?.preset !== undefined) {
      const presetKey = incomingCalendario.preset;
      if (!(presetKey in CALENDAR_PRESETS)) {
        throw new AdminHttpException({
          status: HttpStatus.BAD_REQUEST,
          message: 'Invalid calendar preset.',
        });
      }
      const presetSpec = CALENDAR_PRESETS[presetKey as CalendarPresetId];
      nextConfig.calendario = {
        ...nextConfig.calendario,
        totalDias: presetSpec.totalDias,
        fechaInicio: presetSpec.fechaInicio,
        preset: presetKey,
      };
    }

    const totalDias = nextConfig.calendario?.totalDias ?? 0;
    const diasMap: Record<string, DayContent> = { ...(nextConfig.dias ?? {}) };
    const missingDays: DayContent[] = [];
    for (let day = 1; day <= totalDias; day += 1) {
      const key = String(day);
      if (!diasMap[key]) {
        const placeholder: DayContent = {
          day,
          tipo: 'mensaje',
          icono: '🎁',
          titulo: `Sorpresa del día ${day}`,
          texto: 'Configura la sorpresa de este día desde el panel.',
        };
        diasMap[key] = placeholder;
        missingDays.push(placeholder);
      }
    }
    if (missingDays.length > 0) {
      nextConfig.dias = diasMap;
    }

    const nextStatus: CampaignStatus = rawStatus ?? campaign.status;

    const updated: CampaignDocument = {
      ...campaign,
      status: nextStatus,
      config: {
        ...nextConfig,
        calendario: {
          totalDias: nextConfig.calendario?.totalDias ?? 0,
          fechaInicio: nextConfig.calendario?.fechaInicio ?? '',
          ...nextConfig.calendario,
          preset: inferCalendarPreset(nextConfig.calendario),
        },
        status: nextStatus,
      },
    };

    const campaignRef = this.firebaseService.firestore
      .collection('campaigns')
      .doc(campaign.slug);
    await campaignRef.update({
      status: nextStatus,
      config: nextConfig,
    });

    if (missingDays.length > 0) {
      const daysRef = campaignRef.collection('days');
      const existingSnap = await daysRef.get();
      if (!existingSnap.empty) {
        const existingIds = new Set(existingSnap.docs.map((d) => d.id));
        const batch = this.firebaseService.firestore.batch();
        let added = 0;
        for (const day of missingDays) {
          if (!existingIds.has(String(day.day))) {
            batch.set(daysRef.doc(String(day.day)), day);
            added += 1;
          }
        }
        if (added > 0) {
          await batch.commit();
        }
      }
    }

    return updated;
  }

  async applyDeadline(
    user: SessionUser,
    requestedTenantId?: string,
  ): Promise<{ updated: number }> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const calendario = campaign.config?.calendario;
    const fechaInicio =
      typeof calendario?.fechaInicio === 'string' &&
      calendario.fechaInicio.trim() !== ''
        ? calendario.fechaInicio
        : undefined;
    if (!calendario || !fechaInicio) {
      return { updated: 0 };
    }

    const defaultDeadline = campaignEndISO(calendario);
    if (typeof defaultDeadline !== 'string' || !defaultDeadline.trim()) {
      return { updated: 0 };
    }

    const db = this.firebaseService.firestore;
    const campaignRef = db.collection('campaigns').doc(campaign.slug);
    const daysRef = campaignRef.collection('days');
    const daysSnap = await daysRef.get();

    const diasMap: Record<string, DayContent> = {
      ...campaign.config?.dias,
    };
    let updatedCount = 0;
    const batch = db.batch();

    if (!daysSnap.empty) {
      for (const doc of daysSnap.docs) {
        const day = doc.data() as DayContent;
        if (day.tipo === 'cupon' && day.vence !== defaultDeadline) {
          updatedCount += 1;
          batch.update(doc.ref, { vence: defaultDeadline });
          diasMap[String(day.day)] = { ...day, vence: defaultDeadline };
        }
      }
    } else {
      for (const [key, day] of Object.entries(diasMap)) {
        if (day.tipo === 'cupon' && day.vence !== defaultDeadline) {
          updatedCount += 1;
          diasMap[key] = { ...day, vence: defaultDeadline };
        }
      }
    }

    if (updatedCount > 0) {
      batch.update(campaignRef, { 'config.dias': diasMap });
      await batch.commit();
    }

    return { updated: updatedCount };
  }

  private assertNoForbiddenFields(config: Record<string, unknown>): void {
    const canje = config.canje as Record<string, unknown> | undefined;
    if (
      'fechaSimulada' in config ||
      'modo' in config ||
      (canje && ('pin' in canje || 'secreto' in canje))
    ) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message:
          'Forbidden fields in campaign config: fechaSimulada, modo, canje.pin, canje.secreto are not allowed',
      });
    }
  }
}

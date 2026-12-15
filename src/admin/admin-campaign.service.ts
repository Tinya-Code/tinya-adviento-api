import { HttpStatus, Injectable } from '@nestjs/common';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser } from '../common/types/auth.types.js';
import {
  CampaignConfig,
  CampaignDocument,
  CampaignStatus,
  DayContent,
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
    return {
      ...campaign,
      config: {
        ...sanitizeCampaignConfig(campaign.config),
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
    const nextStatus: CampaignStatus = rawStatus ?? campaign.status;

    const updated: CampaignDocument = {
      ...campaign,
      status: nextStatus,
      config: {
        ...nextConfig,
        status: nextStatus,
      },
    };

    await this.firebaseService.firestore
      .collection('campaigns')
      .doc(campaign.slug)
      .update({
        status: nextStatus,
        config: nextConfig,
      });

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

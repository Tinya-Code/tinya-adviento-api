import { HttpStatus, Injectable } from '@nestjs/common';
import { FieldValue } from 'firebase-admin/firestore';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser } from '../common/types/auth.types.js';
import { DayContent } from '../common/types/campaign.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { resolveTenantCampaign } from './admin-campaign.helper.js';
import { paginate, type EnvelopeList } from '../common/envelope/envelope.js';
import { CreateDayDto, UpdateDayDto } from './dto/day-content.dto.js';

/**
 * Firestore rechaza `undefined` («Cannot use "undefined" as a Firestore
 * value»). Con target ES2023, `useDefineForClassFields` convierte cada
 * campo declarado del DTO en clave propia con `undefined` cuando no viene
 * en el payload, y `Object.assign` los copia tal cual al documento.
 * Este helper limpia esos valores antes de escribir.
 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as T;
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, stripUndefined(v)]),
    ) as T;
  }
  return value;
}

@Injectable()
export class AdminDaysService {
  constructor(private readonly firebaseService: FirebaseService) {}

  async listDays(
    user: SessionUser,
    requestedTenantId?: string,
    params?: { limit?: number; cursor?: string },
  ): Promise<EnvelopeList<DayContent>> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const days = Object.values(campaign.config?.dias ?? {});
    const totalDias = campaign.config?.calendario?.totalDias ?? 0;
    const visible = totalDias > 0 ? days.filter((d) => d.day <= totalDias) : days;
    const sorted = visible.sort((a, b) => a.day - b.day);

    return paginate(sorted, params, (d) => String(d.day));
  }

  async getDay(
    user: SessionUser,
    key: string,
    requestedTenantId?: string,
  ): Promise<DayContent> {
    const dayNum = this.parseDayKey(key);
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const fromConfig = campaign.config?.dias?.[String(dayNum)];
    if (fromConfig) {
      return fromConfig;
    }

    const doc = await this.firebaseService.firestore
      .collection('campaigns')
      .doc(campaign.slug)
      .collection('days')
      .doc(String(dayNum))
      .get();

    if (doc.exists) {
      return doc.data() as DayContent;
    }

    throw new AdminHttpException({
      status: HttpStatus.NOT_FOUND,
      message: `Day ${dayNum} not found`,
    });
  }

  async createDay(
    user: SessionUser,
    dto: CreateDayDto,
    requestedTenantId?: string,
  ): Promise<DayContent> {
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const db = this.firebaseService.firestore;
    const campaignRef = db.collection('campaigns').doc(campaign.slug);
    const dayRef = campaignRef.collection('days').doc(String(dto.day));

    if (campaign.config?.dias?.[String(dto.day)]) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: `Day ${dto.day} already exists`,
      });
    }

    const dayContent = stripUndefined(dto) as DayContent;
    const batch = db.batch();
    batch.update(campaignRef, {
      [`config.dias.${dto.day}`]: dayContent,
    });
    batch.delete(dayRef);
    await batch.commit();

    return dayContent;
  }

  async updateDay(
    user: SessionUser,
    key: string,
    dto: UpdateDayDto,
    requestedTenantId?: string,
  ): Promise<DayContent> {
    const dayNum = this.parseDayKey(key);
    if (dto.day !== undefined && dto.day !== dayNum) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Day number cannot be changed on update',
      });
    }

    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const db = this.firebaseService.firestore;
    const campaignRef = db.collection('campaigns').doc(campaign.slug);
    const dayRef = campaignRef.collection('days').doc(String(dayNum));
    let existing = campaign.config?.dias?.[String(dayNum)];
    if (!existing) {
      const existingSnap = await dayRef.get();
      if (existingSnap.exists) {
        existing = existingSnap.data() as DayContent;
      }
    }

    if (!existing) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: `Day ${dayNum} not found`,
      });
    }

    // Strip `undefined` from the DTO BEFORE merging: its unset optional
    // fields would otherwise overwrite the stored values with `undefined`.
    const updated: DayContent = Object.assign({}, existing, stripUndefined(dto), {
      day: dayNum,
    }) as DayContent;

    const batch = db.batch();
    batch.update(campaignRef, {
      [`config.dias.${dayNum}`]: updated,
    });
    batch.delete(dayRef);
    await batch.commit();

    return updated;
  }

  async deleteDay(
    user: SessionUser,
    key: string,
    requestedTenantId?: string,
  ): Promise<void> {
    const dayNum = this.parseDayKey(key);
    const campaign = await resolveTenantCampaign(
      this.firebaseService,
      user,
      requestedTenantId,
    );

    const db = this.firebaseService.firestore;
    const campaignRef = db.collection('campaigns').doc(campaign.slug);
    const dayRef = campaignRef.collection('days').doc(String(dayNum));

    if (!campaign.config?.dias?.[String(dayNum)]) {
      const legacySnap = await dayRef.get();
      if (!legacySnap.exists) {
        throw new AdminHttpException({
          status: HttpStatus.NOT_FOUND,
          message: `Day ${dayNum} not found`,
        });
      }
    }

    const batch = db.batch();
    batch.delete(dayRef);
    batch.update(campaignRef, {
      [`config.dias.${dayNum}`]: FieldValue.delete(),
    });
    await batch.commit();
  }

  private parseDayKey(key: string): number {
    const num = Number(key);
    if (!Number.isInteger(num) || num < 1 || num > 31) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: 'Day key must be an integer between 1 and 31',
      });
    }
    return num;
  }
}

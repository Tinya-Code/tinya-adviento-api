import { HttpStatus } from '@nestjs/common';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser } from '../common/types/auth.types.js';
import {
  CampaignConfig,
  CampaignDocument,
  sanitizeCampaignConfig,
} from '../common/types/campaign.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';

export async function resolveTenantCampaign(
  firebaseService: FirebaseService,
  user: SessionUser,
  requestedTenantId?: string,
): Promise<CampaignDocument> {
  const targetTenantId =
    user.role === 'superadmin'
      ? (requestedTenantId ?? user.tenantId)
      : user.tenantId;

  const campaignsRef = firebaseService.firestore.collection('campaigns');

  if (!targetTenantId) {
    if (user.role === 'superadmin') {
      const snap = await campaignsRef.limit(1).get();
      if (!snap.empty) {
        return snap.docs[0].data() as CampaignDocument;
      }
    }
    throw new AdminHttpException({
      status: HttpStatus.NOT_FOUND,
      message: 'No campaign found for tenant',
    });
  }

  const snap = await campaignsRef
    .where('tenantId', '==', targetTenantId)
    .limit(1)
    .get();

  if (snap.empty) {
    throw new AdminHttpException({
      status: HttpStatus.NOT_FOUND,
      message: 'No campaign found for tenant',
    });
  }

  return snap.docs[0].data() as CampaignDocument;
}

/**
 * True only for plain objects (`{}` / `new Object()`). Arrays, class
 * instances and `null` are not plain objects: they are treated as leaf
 * values and replaced wholesale by the body.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * Deep-merge two plain objects. Body leaves win, omitted keys survive,
 * nested plain objects merge recursively, arrays are replaced wholesale
 * (never concatenated), and `null` is a value, not a delete.
 */
function mergeObjects(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = merged[key];
    if (isPlainObject(current) && isPlainObject(value)) {
      merged[key] = mergeObjects(current, value);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

/**
 * Merge a PUT body over the stored config.
 *
 * The admin form renders only its own schema fields, so the body never
 * carries everything the stored config holds (notably `dias`, and the
 * `canje.pin`/`canje.secreto` values the GET sanitizes away). Replacing
 * the whole config destroyed those keys — saving Campaign Settings wiped
 * the calendar days. Keys the body sends win; omitted keys survive.
 * Nested groups (`diseno`, `negocio`, ...) are deep-merged so saving a
 * slim form cannot wipe the fixed keys the API template writes.
 */
export function mergeCampaignUpdate(
  stored: CampaignConfig | undefined,
  body: Record<string, unknown>,
): CampaignConfig {
  const merged = mergeObjects(
    (stored ?? {}) as unknown as Record<string, unknown>,
    body,
  ) as unknown as CampaignConfig;
  const nextConfig = sanitizeCampaignConfig(merged);

  // The GET strips canje.pin/secreto, so the form can never echo them
  // back: re-apply the stored secrets AFTER the sanitize (it would drop
  // them again) instead of losing them on every save.
  const storedCanje = stored?.canje;
  if (storedCanje && (storedCanje.pin !== undefined || storedCanje.secreto !== undefined)) {
    nextConfig.canje = {
      ...(nextConfig.canje ?? {}),
      ...(storedCanje.pin !== undefined ? { pin: storedCanje.pin } : {}),
      ...(storedCanje.secreto !== undefined ? { secreto: storedCanje.secreto } : {}),
    };
  }

  return nextConfig;
}

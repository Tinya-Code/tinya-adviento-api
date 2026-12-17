import { Injectable } from '@nestjs/common';
import { buildDefaultCampaign } from '../campaigns/default-campaign.factory.js';
import { UserRole } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import { UserDocument } from './identity-resolution.service.js';
import { hashPassword } from './password.util.js';

export interface ProvisionAdminInput {
  email: string;
  name: string;
  role: UserRole;
  tenantId: string;
  password: string;
}

export interface ProvisionedAdmin {
  uid: string;
  /** True when this call created the Auth user (it owns the rollback). */
  createdAuthUser: boolean;
  /** True when this call wrote the `users/{uid}` document. */
  documentWritten: boolean;
  /** The document as stored after this call. */
  userDoc: UserDocument;
}

/**
 * Single owner of "an admin exists in Auth + claims + `users/{uid}` + has a
 * default campaign". The super admin API and the seed used to each reimplement
 * these steps with different guarantees (the seed skipped the tenant check, the
 * default campaign and the rollback), so the two paths drifted apart. Both now
 * call this service and share one set of invariants:
 *
 * - custom claims are always refreshed, so role/tenant drift heals;
 * - an existing `users/{uid}` document is never overwritten by the seed;
 * - the Auth user is deleted again only when this call created it.
 */
@Injectable()
export class AdminProvisioningService {
  constructor(private readonly firebaseService: FirebaseService) {}

  /**
   * Strict create used by the API: fails when the email already exists.
   */
  async createAdmin(input: ProvisionAdminInput): Promise<ProvisionedAdmin> {
    return this.provision(input, 'create');
  }

  /**
   * Idempotent create used by the seed: reuses an existing Auth user, keeps an
   * existing document, and always refreshes the claims.
   */
  async ensureAdmin(input: ProvisionAdminInput): Promise<ProvisionedAdmin> {
    return this.provision(input, 'ensure');
  }

  private async provision(
    input: ProvisionAdminInput,
    mode: 'create' | 'ensure',
  ): Promise<ProvisionedAdmin> {
    const db = this.firebaseService.firestore;
    const displayName = input.name.trim() || input.email.split('@')[0];

    let uid: string;
    let createdAuthUser = false;

    if (mode === 'ensure') {
      try {
        const existing = await this.firebaseService.auth.getUserByEmail(
          input.email,
        );
        uid = existing.uid;
      } catch {
        const created = await this.firebaseService.auth.createUser({
          email: input.email,
          password: input.password,
          displayName,
        });
        uid = created.uid;
        createdAuthUser = true;
      }
    } else {
      // `createUser` rejects with `auth/email-already-exists`: the API contract.
      const created = await this.firebaseService.auth.createUser({
        email: input.email,
        password: input.password,
        displayName,
      });
      uid = created.uid;
      createdAuthUser = true;
    }

    try {
      await this.firebaseService.auth.setCustomUserClaims(uid, {
        role: input.role,
        tenantId: input.tenantId,
      });

      const userRef = db.collection('users').doc(uid);
      const userSnap = await userRef.get();
      const existingDoc = userSnap.exists
        ? (userSnap.data() as UserDocument)
        : null;

      const userDoc: UserDocument = {
        email: input.email,
        name: displayName,
        role: input.role,
        tenantId: input.tenantId,
        status: 'active',
        passwordHash: hashPassword(input.password),
      };

      // A brand-new uid cannot have a document, so the strict path can always
      // write; the seed path must not clobber an existing one.
      const documentWritten = mode === 'create' || existingDoc === null;
      if (documentWritten) {
        await userRef.set(userDoc);
      }

      await this.ensureDefaultCampaign(input.tenantId);

      return {
        uid,
        createdAuthUser,
        documentWritten,
        userDoc: documentWritten ? userDoc : (existingDoc as UserDocument),
      };
    } catch (error) {
      // Compensating rollback: only undo the Auth user this call created.
      if (createdAuthUser) {
        await this.firebaseService.auth.deleteUser(uid).catch(() => undefined);
      }
      throw error;
    }
  }

  /** Creates the tenant's first (draft) campaign when it has none yet. */
  private async ensureDefaultCampaign(tenantId: string): Promise<void> {
    const db = this.firebaseService.firestore;

    const existing = await db
      .collection('campaigns')
      .where('tenantId', '==', tenantId)
      .limit(1)
      .get();
    if (!existing.empty) return;

    const tenantSnap = await db.collection('tenants').doc(tenantId).get();
    const tenantName = tenantSnap.exists
      ? ((tenantSnap.data() as { name?: string } | undefined)?.name ?? tenantId)
      : tenantId;

    const defaultCampaign = buildDefaultCampaign({
      tenantId,
      tenantName,
      status: 'draft',
    });
    await db
      .collection('campaigns')
      .doc(defaultCampaign.slug)
      .set(defaultCampaign);
  }
}

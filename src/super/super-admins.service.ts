import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { UserDocument } from '../auth/identity-resolution.service.js';
import { hashPassword } from '../auth/password.util.js';
import { buildDefaultCampaign } from '../campaigns/default-campaign.factory.js';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { UserRole } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import {
  CreateSuperAdminDto,
  UpdateSuperAdminDto,
} from './dto/super-admin.dto.js';

export interface AdminUserResponse {
  uid: string;
  email: string;
  name?: string;
  role: UserRole;
  tenantId?: string;
  active: boolean;
  /**
   * Present only on create, and only when the password was auto-generated:
   * the single opportunity to hand the credential to the caller. Never stored
   * on the document and never returned by list/get/update.
   */
  temporaryPassword?: string;
}

@Injectable()
export class SuperAdminsService {
  constructor(private readonly firebaseService: FirebaseService) {}

  private get usersCollection() {
    return this.firebaseService.firestore.collection('users');
  }

  private get tenantsCollection() {
    return this.firebaseService.firestore.collection('tenants');
  }

  async listAdmins(): Promise<AdminUserResponse[]> {
    const snap = await this.usersCollection
      .where('role', 'in', ['admin', 'superadmin'])
      .get();

    return snap.docs.map((doc) =>
      this.toAdminUserResponse(doc.id, doc.data() as UserDocument),
    );
  }

  async getAdmin(uid: string): Promise<AdminUserResponse> {
    const doc = await this.usersCollection.doc(uid).get();
    if (!doc.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }
    return this.toAdminUserResponse(doc.id, doc.data() as UserDocument);
  }

  async createAdmin(dto: CreateSuperAdminDto): Promise<AdminUserResponse> {
    const tenantSnap = await this.tenantsCollection.doc(dto.tenantId).get();
    if (!tenantSnap.exists) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: `Tenant ${dto.tenantId} does not exist`,
      });
    }

    const role: UserRole = dto.role ?? 'admin';
    const displayName = dto.name?.trim() || dto.email.split('@')[0];
    const generatedPassword = dto.password === undefined;
    const rawPassword = dto.password ?? randomBytes(16).toString('hex');

    const authUser = await this.firebaseService.auth.createUser({
      email: dto.email,
      password: rawPassword,
      displayName,
    });

    try {
      await this.firebaseService.auth.setCustomUserClaims(authUser.uid, {
        role,
        tenantId: dto.tenantId,
      });

      const userDoc: UserDocument = {
        email: dto.email,
        name: displayName,
        role,
        tenantId: dto.tenantId,
        active: true,
        passwordHash: hashPassword(rawPassword),
      };

      await this.usersCollection.doc(authUser.uid).set(userDoc);

      // Ensure the tenant has a default campaign if none exists yet
      const db = this.firebaseService.firestore;
      const existingCampaign = await db
        .collection('campaigns')
        .where('tenantId', '==', dto.tenantId)
        .limit(1)
        .get();

      if (existingCampaign.empty) {
        const tenantData = tenantSnap.data() as { name?: string } | undefined;
        const defaultCampaign = buildDefaultCampaign({
          tenantId: dto.tenantId,
          tenantName: tenantData?.name ?? dto.tenantId,
          status: 'draft',
        });
        await db
          .collection('campaigns')
          .doc(defaultCampaign.slug)
          .set(defaultCampaign);
      }

      return {
        ...this.toAdminUserResponse(authUser.uid, userDoc),
        ...(generatedPassword ? { temporaryPassword: rawPassword } : {}),
      };
    } catch (error) {
      // Compensating rollback: remove the Firebase Auth user if claims or Firestore write fails
      await this.firebaseService.auth
        .deleteUser(authUser.uid)
        .catch(() => undefined);
      throw error;
    }
  }

  async updateAdmin(
    uid: string,
    dto: UpdateSuperAdminDto,
  ): Promise<AdminUserResponse> {
    const docRef = this.usersCollection.doc(uid);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }

    if (dto.tenantId) {
      const tenantSnap = await this.tenantsCollection.doc(dto.tenantId).get();
      if (!tenantSnap.exists) {
        throw new AdminHttpException({
          status: HttpStatus.BAD_REQUEST,
          message: `Tenant ${dto.tenantId} does not exist`,
        });
      }
    }

    const current = existing.data() as UserDocument;
    // Password rotation: hash is persisted first, Auth is updated after; if the
    // Auth call fails the document is rolled back so hash and Auth never diverge.
    const passwordHash = dto.password
      ? hashPassword(dto.password)
      : undefined;
    const updated: UserDocument = {
      ...current,
      ...(dto.email !== undefined ? { email: dto.email } : {}),
      ...(dto.name !== undefined ? { name: dto.name } : {}),
      ...(dto.role !== undefined ? { role: dto.role } : {}),
      ...(dto.tenantId !== undefined ? { tenantId: dto.tenantId } : {}),
      ...(dto.active !== undefined ? { active: dto.active } : {}),
      ...(passwordHash !== undefined ? { passwordHash } : {}),
    };

    if (dto.role !== undefined || dto.tenantId !== undefined) {
      await this.firebaseService.auth.setCustomUserClaims(uid, {
        role: updated.role,
        tenantId: updated.tenantId,
      });
    }

    await docRef.set(updated);

    if (dto.password) {
      try {
        await this.firebaseService.auth.updateUser(uid, {
          password: dto.password,
        });
      } catch (error) {
        // Compensating rollback: restore the previous document (old hash).
        await docRef.set(current).catch(() => undefined);
        throw error;
      }
    }

    return this.toAdminUserResponse(uid, updated);
  }

  async deactivateAdmin(uid: string): Promise<void> {
    const docRef = this.usersCollection.doc(uid);
    const existing = await docRef.get();
    if (!existing.exists) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Admin user not found',
      });
    }

    await docRef.update({ active: false });
    await this.firebaseService.auth.revokeRefreshTokens(uid);
  }

  private toAdminUserResponse(
    uid: string,
    doc: UserDocument,
  ): AdminUserResponse {
    return {
      uid,
      email: doc.email,
      ...(doc.name ? { name: doc.name } : {}),
      role: doc.role,
      ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
      active: doc.active,
    };
  }
}

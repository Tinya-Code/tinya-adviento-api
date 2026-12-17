import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { AdminHttpException } from '../common/exceptions/admin-http.exception.js';
import { SessionUser, UserRole } from '../common/types/auth.types.js';
import { FirebaseService } from '../firebase/firebase.service.js';
import {
  IdentityResolutionService,
  UserDocument,
} from './identity-resolution.service.js';
import { verifyPassword } from './password.util.js';
import { SessionService } from './session.service.js';

export interface AuthSessionResponse {
  token: string;
  user: SessionUser;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly firebaseService: FirebaseService,
    private readonly identityResolutionService: IdentityResolutionService,
    private readonly sessionService: SessionService,
    private readonly configService: ConfigService,
  ) {}

  async loginWithPassword(
    email: string,
    password: string,
  ): Promise<AuthSessionResponse> {
    const webApiKey = this.configService.get<string>('FIREBASE_WEB_API_KEY');

    const snapshot = await this.firebaseService.firestore
      .collection('users')
      .where('email', '==', email)
      .limit(1)
      .get();

    if (!snapshot.empty) {
      const doc = snapshot.docs[0];
      const data = doc.data() as UserDocument;

      if (data.passwordHash) {
        if (!verifyPassword(password, data.passwordHash)) {
          throw new AdminHttpException({
            status: HttpStatus.UNAUTHORIZED,
            message: 'Invalid credentials',
            code: 'AUTH_INVALID',
          });
        }
        const user = await this.identityResolutionService.resolveByUid(doc.id);
        const token = await this.sessionService.createSession(user);
        return { token, user };
      }
    }

    if (webApiKey) {
      const uid = await this.verifyWithFirebaseRest(email, password, webApiKey);
      const user = await this.identityResolutionService.resolveByUid(uid, email);
      const token = await this.sessionService.createSession(user);
      return { token, user };
    }

    throw new AdminHttpException({
      status: HttpStatus.UNAUTHORIZED,
      message: 'Invalid credentials',
      code: 'AUTH_INVALID',
    });
  }

  async exchangeFirebaseToken(idToken: string): Promise<AuthSessionResponse> {
    let decoded: { uid: string; email?: string };
    try {
      decoded = await this.firebaseService.auth.verifyIdToken(idToken);
    } catch {
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Invalid or expired Firebase ID token',
        code: 'AUTH_INVALID',
      });
    }

    const user = await this.identityResolutionService.resolveByUid(
      decoded.uid,
      decoded.email,
    );
    const token = await this.sessionService.createSession(user);
    return { token, user };
  }

  async logout(token?: string): Promise<void> {
    if (token) {
      await this.sessionService.revokeSession(token);
    }
  }

  /**
   * S8 — the scope switcher must show the business NAME, not the raw tenant
   * id: admin sessions get `tenants/{tenantId}.name` attached for auth
   * responses (`login`, `me`). Clients and superadmins pass through with no
   * extra read; a missing tenant doc leaves the user unchanged.
   *
   * multi-tenant-links S8 — admin sessions also carry `campaignSlug`
   * (resolved one-campaign-per-tenant, same shape as `resolveTenantCampaign`)
   * so the client can redirect to its business without reading the
   * environment. Best-effort: a tenant without a campaign simply omits it.
   */
  async enrichSessionUser(user: SessionUser): Promise<SessionUser> {
    if (user.role !== 'admin' || !user.tenantId) return user;
    const snapshot = await this.firebaseService.firestore
      .collection('tenants')
      .doc(user.tenantId)
      .get();
    const name = snapshot.exists
      ? (snapshot.data() as { name?: string }).name
      : undefined;
    const enriched: SessionUser = name ? { ...user, tenantName: name } : user;

    const campaigns = await this.firebaseService.firestore
      .collection('campaigns')
      .where('tenantId', '==', user.tenantId)
      .limit(1)
      .get();
    const slug = campaigns.docs[0]?.data().slug as string | undefined;
    return slug ? { ...enriched, campaignSlug: slug } : enriched;
  }

  /**
   * Normaliza un teléfono a dígitos únicamente, sin prefijo `+` ni
   * formato. Se usa tanto al guardar como al consultar para que el
   * login coincida con registros legacy que aún guardan `+`.
   */
  private normalizePhone(phone: string): string {
    return phone.replace(/\D/g, '');
  }

  /**
   * Registra un usuario (rol `usuario`) creado por el admin.
   * Solo nombre y teléfono: no hay email ni contraseña.
   * El documento se escribe directamente en Firestore `users/{uid}`.
   * `tenantId` nace con el usuario (S1): sale de la sesión del admin que
   * registra, o del `?tenantId=` explícito cuando es superadmin.
   */
  async register(
    name: string,
    phone: string,
    tenantId?: string,
  ): Promise<SessionUser> {
    const normalizedPhone = this.normalizePhone(phone);
    const usersRef = this.firebaseService.firestore.collection('users');

    if (tenantId) {
      const existing = await usersRef
        .where('tenantId', '==', tenantId)
        .where('phone', 'in', [normalizedPhone, `+${normalizedPhone}`])
        .limit(1)
        .get();

      if (!existing.empty) {
        throw new AdminHttpException({
          status: HttpStatus.CONFLICT,
          message: 'Ya existe un usuario con ese teléfono en este negocio',
        });
      }
    }

    const uid = randomBytes(16).toString('hex');

    const userDoc: UserDocument = {
      email: '',
      name,
      phone: normalizedPhone,
      role: 'usuario',
      ...(tenantId ? { tenantId } : {}),
      status: 'active',
    };

    await usersRef.doc(uid).set(userDoc);

    return {
      id: uid,
      email: '',
      name,
      role: 'usuario',
    };
  }

  /**
   * Login del cliente por teléfono.
   * Busca el usuario por `phone` en Firestore (acotado por `tenantId` o
   * `campaignSlug` si se proveen) y, si existe y está activo, crea una sesión
   * y devuelve su token.
   */
  async loginByPhone(
    phone: string,
    scope?: { campaignSlug?: string; tenantId?: string },
  ): Promise<AuthSessionResponse> {
    const digits = this.normalizePhone(phone);
    const db = this.firebaseService.firestore;

    let targetTenantId = scope?.tenantId?.trim() || undefined;
    const slug = scope?.campaignSlug?.trim() || undefined;
    if (!targetTenantId && slug) {
      const campaignsCol = db.collection('campaigns');
      const byDoc = await campaignsCol.doc(slug).get();
      let campaignData = byDoc.exists
        ? (byDoc.data() as { tenantId?: string })
        : undefined;
      if (!campaignData) {
        const bySlug = await campaignsCol.where('slug', '==', slug).limit(1).get();
        campaignData = bySlug.empty
          ? undefined
          : (bySlug.docs[0].data() as { tenantId?: string });
      }
      if (!campaignData) {
        throw new AdminHttpException({
          status: HttpStatus.NOT_FOUND,
          message: 'Campaña no encontrada',
        });
      }
      targetTenantId = campaignData.tenantId;
    }

    // adviento-config-cleanup S7: sin scope no hay forma de elegir negocio —
    // el lookup global con `limit(1)` devolvería el primer match de
    // CUALQUIER tenant. El front siempre manda `campaignSlug` (el QR/link
    // por negocio), y el DTO mantiene ambos campos como "one of required".
    if (!targetTenantId) {
      throw new AdminHttpException({
        status: HttpStatus.BAD_REQUEST,
        message: 'campaignSlug or tenantId is required',
      });
    }

    // Compat con documentos legacy que aún guardan el `+`: se aceptan ambas
    // formas. Firestore `in` soporta hasta 10 valores.
    const usersRef = db.collection('users');
    const scopedQuery = targetTenantId
      ? usersRef.where('tenantId', '==', targetTenantId)
      : usersRef;
    const snapshot = await scopedQuery
      .where('phone', 'in', [digits, `+${digits}`])
      .limit(1)
      .get();

    if (snapshot.empty) {
      throw new AdminHttpException({
        status: HttpStatus.NOT_FOUND,
        message: 'Usuario no registrado con ese teléfono',
        code: 'AUTH_INVALID',
      });
    }

    const doc = snapshot.docs[0];
    const uid = doc.id;
    const user = await this.identityResolutionService.resolveByUid(uid);
    const token = await this.sessionService.createSession(user);

    return { token, user };
  }

  private async verifyWithFirebaseRest(
    email: string,
    password: string,
    apiKey: string,
  ): Promise<string> {
    const response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    );

    if (!response.ok) {
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Invalid credentials',
        code: 'AUTH_INVALID',
      });
    }

    const body = (await response.json()) as { localId?: string };
    if (!body.localId) {
      throw new AdminHttpException({
        status: HttpStatus.UNAUTHORIZED,
        message: 'Invalid credentials',
        code: 'AUTH_INVALID',
      });
    }
    return body.localId;
  }

  async cleanupExpiredSessions(): Promise<{ deleted: number }> {
    const deleted = await this.sessionService.cleanupExpiredSessions();
    return { deleted };
  }
}

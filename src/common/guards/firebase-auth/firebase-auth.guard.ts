import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { FirebaseService } from '../../../firebase/firebase.service.js';
import { FirebaseCaller } from '../../types/auth.types.js';
import { isFirebaseConnectionError } from '../../utils/firebase-error.util.js';

@Injectable()
export class FirebaseAuthGuard implements CanActivate {
  constructor(private readonly firebaseService: FirebaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { firebaseUser?: FirebaseCaller }>();

    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing Firebase ID token');
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedException('Empty Firebase ID token');
    }

    if (this.firebaseService.isAppCheckEnabled) {
      const appCheckToken = request.headers['x-firebase-appcheck'];
      if (!appCheckToken || typeof appCheckToken !== 'string') {
        throw new UnauthorizedException('Missing App Check token');
      }
      try {
        await this.firebaseService.appCheck.verifyToken(appCheckToken);
      } catch {
        throw new UnauthorizedException('Invalid App Check token');
      }
    }

    try {
      const decoded = await this.firebaseService.auth.verifyIdToken(token);
      request.firebaseUser = {
        uid: decoded.uid,
        email: decoded.email,
      };
      return true;
    } catch (error) {
      if (
        error instanceof ServiceUnavailableException ||
        isFirebaseConnectionError(error)
      ) {
        throw new ServiceUnavailableException(
          'Service temporarily unavailable (Firebase connection error)',
        );
      }
      throw new UnauthorizedException('Invalid or expired Firebase ID token');
    }
  }
}

const FIREBASE_CONNECTION_PATTERNS = [
  'Could not load the default credentials',
  'Firebase credentials not configured',
  'Firebase service is not configured',
  'Failed to initialize Firebase Admin',
  'ECONNREFUSED',
  'ENOTFOUND',
  'ETIMEDOUT',
  'DEADLINE_EXCEEDED',
  'UNAVAILABLE',
  'app/no-app',
  'app/network-error',
];

const FIREBASE_GRPC_UNAVAILABLE_CODES = new Set([4, 14, 'UNAVAILABLE', 'DEADLINE_EXCEEDED']);

export function isFirebaseConnectionError(exception: unknown): boolean {
  if (!exception || typeof exception !== 'object') {
    return false;
  }

  const record = exception as { code?: unknown; message?: unknown };
  if (
    record.code !== undefined &&
    FIREBASE_GRPC_UNAVAILABLE_CODES.has(record.code as string | number)
  ) {
    return true;
  }

  if (typeof record.message === 'string') {
    const { message } = record;
    return FIREBASE_CONNECTION_PATTERNS.some((pattern) =>
      message.includes(pattern),
    );
  }

  return false;
}

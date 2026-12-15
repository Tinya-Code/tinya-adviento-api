import type { IncomingMessage, ServerResponse } from 'http';
import { createApp } from '../dist/app.factory.js';

type HttpHandler = (req: IncomingMessage, res: ServerResponse) => void;

let cachedHandler: Promise<HttpHandler> | null = null;

function getHandler(): Promise<HttpHandler> {
  if (!cachedHandler) {
    cachedHandler = createApp().then(async (app) => {
      await app.init();
      return app.getHttpAdapter().getInstance() as HttpHandler;
    });
  }
  return cachedHandler;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const appHandler = await getHandler();
  appHandler(req, res);
}

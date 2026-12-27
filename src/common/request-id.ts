import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare global {
  // Cara resmi menambah properti ke Request milik Express.
  namespace Express {
    interface Request {
      requestId: string;
      user?: { id: string; email: string };
    }
  }
}

export function requestId(req: Request, res: Response, next: NextFunction) {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

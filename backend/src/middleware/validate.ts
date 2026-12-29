import { NextFunction, Request, Response } from 'express';
import { ZodObject, ZodTypeAny } from 'zod';

interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export function validate(schemas: ValidationSchemas | ZodObject) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if ('parse' in schemas) {
        const input = req.body;
        const parsed = schemas.parse(input);
        // Zod partial schemas can materialize defaults and inadvertently clear omitted arrays.
        if (req.method === 'PATCH' && input && typeof parsed === 'object' && parsed) {
          req.body = Object.fromEntries(Object.entries(parsed).filter(([k]) => Object.hasOwn(input, k)));
        } else req.body = parsed;
      } else {
        if (schemas.params) req.params = schemas.params.parse(req.params) as typeof req.params;
        if (schemas.query) req.query = schemas.query.parse(req.query) as typeof req.query;
        if (schemas.body) req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

// Reference metadata only. Never fetch these links or attach credentials to them.
export function publicWebLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password &&
      !url.port && /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(url.hostname) &&
      !/\.(localhost|local|internal|lan|home)$/i.test(url.hostname);
  } catch { return false; }
}

export function literalSearch(value: unknown) {
  return String(value).trim().slice(0, 120).replace(/[.*+?^$()|[\]{}\\]/g, '\\$&');
}

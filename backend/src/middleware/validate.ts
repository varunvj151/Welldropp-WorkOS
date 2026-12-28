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
        req.body = schemas.parse(req.body);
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

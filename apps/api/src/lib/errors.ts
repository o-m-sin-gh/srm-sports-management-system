export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}
export const unauthorized = (m = 'Authentication required') => new HttpError(401, 'UNAUTHORIZED', m);
export const forbidden = (m = 'You do not have access to this resource') => new HttpError(403, 'FORBIDDEN', m);
export const notFound = (m = 'Resource not found') => new HttpError(404, 'NOT_FOUND', m);
export const badRequest = (m: string) => new HttpError(400, 'BAD_REQUEST', m);
export const conflict = (m: string) => new HttpError(409, 'CONFLICT', m);

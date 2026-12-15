import { createReadStream, promises as fs } from 'fs';
import path from 'path';
import { Router } from 'express';
import { notFound, unauthorized } from '../../lib/errors';
import { localPath, storageDriver, verifyFileToken } from '../../lib/storage';
import { asyncHandler } from '../../middleware/auth';

const router = Router();
const TYPES: Record<string, string> = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

/**
 * Serves files for the local storage driver. The signed, short-lived token in the URL is the authorisation
 * (the access check already happened when the link was issued), so no Authorization header is needed.
 */
router.get(
  '/:token',
  asyncHandler(async (req, res) => {
    if (storageDriver !== 'local') throw notFound('Route not found');
    let claims: { key: string; name: string };
    try { claims = verifyFileToken(req.params.token); } catch { throw unauthorized('This download link is invalid or has expired'); }

    let file: string;
    try { file = localPath(claims.key); } catch { throw notFound('File not found'); }
    try { await fs.stat(file); } catch { throw notFound('File not found'); }

    res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `${claims.key.startsWith('gallery/') ? 'inline' : 'attachment'}; filename="${claims.name.replace(/["\r\n]/g, '')}"`);
    res.setHeader('Cache-Control', 'no-store');
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }),
);

export default router;

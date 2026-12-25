import rateLimit from 'express-rate-limit';
import sharp from 'sharp';
import { badRequest } from './errors';

// Mount after authentication and before Multer buffers multipart data.
export const uploadLimit = rateLimit({
  windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => req.user!.id,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many uploads. Retry in a minute.' } },
});

const types = {
  jpeg: { mime: 'image/jpeg', extension: /\.jpe?g$/i },
  png: { mime: 'image/png', extension: /\.png$/i },
  pdf: { mime: 'application/pdf', extension: /\.pdf$/i },
};

type Upload = Pick<Express.Multer.File, 'buffer' | 'originalname' | 'mimetype'>;

// Structural screening only. Keep signed documents byte-for-byte intact.
function pdfEnvelope(buffer: Buffer) {
  const header = buffer.subarray(0, 10).toString('latin1');
  const tail = buffer.subarray(-2048).toString('latin1');
  const trailer = /startxref\s+(\d{1,10})\s+%%EOF\s*$/.exec(tail);
  if (!/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(header) || !trailer) return false;
  const offset = Number(trailer[1]);
  const xref = buffer.subarray(offset, offset + 64).toString('latin1');
  return offset >= 8 && /^(xref\s|\d+\s+\d+\s+obj\s)/.test(xref);
}

export async function validateUpload(file: Upload, allowPdf = false) {
  const { buffer, originalname, mimetype } = file;
  const invalid = () => badRequest('Invalid upload. Check the file contents, size and extension.');
  if (originalname.length > 255 || /[\x00-\x1f\\/]/.test(originalname)) throw invalid();
  let kind: keyof typeof types;
  if (allowPdf && pdfEnvelope(buffer)) {
    kind = 'pdf';
  } else {
    const prefix = buffer.subarray(0, 8).toString('hex');
    if (!prefix.startsWith('ffd8ff') && prefix !== '89504e470d0a1a0a') throw invalid();
    try {
      const image = sharp(buffer, { limitInputPixels: 50_000_000, failOn: 'warning' });
      const info = await image.metadata();
      if (info.format !== 'png' && info.format !== 'jpeg') throw invalid();
      kind = info.format;
      // Decode pixels to catch truncated images without retaining a full-size bitmap.
      await image.resize(64, 64, { fit: 'inside' }).toBuffer();
    } catch {
      throw invalid();
    }
  }
  const type = types[kind];
  if (!type.extension.test(originalname) ||
      (mimetype !== 'application/octet-stream' && mimetype !== type.mime)) throw invalid();
  return type.mime;
}

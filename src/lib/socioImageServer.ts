import 'server-only';
import sharp from 'sharp';
import { MemberError } from './membersServer';

/** Bound the stream even when Content-Length is absent or dishonest. */
export async function readSocioBody(req: Request, max = 900_000): Promise<Record<string, unknown>> {
  if (Number(req.headers.get('content-length')) > max) throw new MemberError('La imagen es demasiado grande.', 413);
  const reader = req.body?.getReader();
  if (!reader) throw new MemberError('Falta la imagen.');
  const chunks: Uint8Array[] = []; let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read(); if (done) break;
      length += value.byteLength;
      if (length > max) { await reader.cancel(); throw new MemberError('La imagen es demasiado grande.', 413); }
      chunks.push(value);
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch (e) { if (e instanceof MemberError) throw e; throw new MemberError('Datos inválidos.'); }
  finally { reader.releaseLock(); }
}

/** Decode, limit pixels, remove metadata and encode a safe raster; never fetch URLs. */
export async function socioImage(value: unknown): Promise<Buffer> {
  if (typeof value !== 'string' || value.length > 850_000) throw new MemberError('Usa una foto o captura del carnet de hasta 600 KB.');
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new MemberError('Usa una imagen JPG, PNG o WebP.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 600_000) throw new MemberError('La imagen es demasiado grande.', 413);
  try {
    const image = sharp(bytes, { limitInputPixels: 16_000_000, failOn: 'warning' });
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format || '') || (meta.pages || 1) !== 1 || !meta.width || !meta.height) throw new Error();
    const clean = await image.rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 82 }).toBuffer();
    if (clean.length > 600_000) throw new Error();
    return clean;
  } catch { throw new MemberError('No pudimos abrir la imagen. Prueba una captura clara del carnet.'); }
}

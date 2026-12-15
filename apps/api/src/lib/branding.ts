import path from 'node:path';

// Resolve from the API package in both src/ and dist/src/.
const assets = path.join(__dirname, '../..', path.basename(path.resolve(__dirname, '../..')) === 'dist' ? '..' : '.', 'assets');

export function drawSeals(doc: PDFKit.PDFDocument, size: number) {
  const { margins, width } = doc.page;
  doc.image(path.join(assets, 'srm-ist.png'), margins.left, margins.top, { width: size });
  doc.image(path.join(assets, 'srm-sports.png'), width - margins.right - size, margins.top, { width: size });
}

import { drawSeals } from '../../lib/branding';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { csvCell } from '../../lib/csv';
import { IST } from '../../lib/time';

export type Format = 'csv' | 'xlsx' | 'pdf';
export type Cell = string | number | null;

export interface Column { key: string; header: string; /** relative width in the PDF; default 1 */ weight?: number; align?: 'left' | 'right' }
export interface ReportDef {
  title: string;
  subtitle: string[];
  summary?: [string, string | number][];
  columns: Column[];
  rows: Record<string, Cell>[];
}
export interface Rendered { buffer: Buffer; contentType: string; ext: string }
interface Meta { generatedBy: string; generatedAt: Date }

const stamp = (d: Date) => d.toLocaleString('en-IN', { timeZone: IST, day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export async function render(def: ReportDef, format: Format, meta: Meta): Promise<Rendered> {
  if (format === 'csv') return renderCsv(def);
  if (format === 'xlsx') return renderXlsx(def, meta);
  return renderPdf(def, meta);
}

function renderCsv(def: ReportDef): Rendered {
  const lines = [def.columns.map((c) => csvCell(c.header)).join(',')];
  for (const r of def.rows) lines.push(def.columns.map((c) => csvCell(r[c.key])).join(','));
  // BOM so Excel reads UTF-8 names correctly
  return { buffer: Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'), contentType: 'text/csv; charset=utf-8', ext: 'csv' };
}

async function renderXlsx(def: ReportDef, meta: Meta): Promise<Rendered> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SRM Sports';
  wb.created = meta.generatedAt;
  const ws = wb.addWorksheet('Report');

  ws.addRow([def.title]).font = { bold: true, size: 14 };
  for (const s of def.subtitle) ws.addRow([s]).font = { color: { argb: 'FF555555' } };
  ws.addRow([`Generated ${stamp(meta.generatedAt)} by ${meta.generatedBy}`]).font = { color: { argb: 'FF555555' } };
  if (def.summary?.length) {
    ws.addRow([]);
    for (const [k, v] of def.summary) { const r = ws.addRow([k, v]); r.getCell(1).font = { bold: true }; r.getCell(2).alignment = { horizontal: 'left' }; }
  }
  ws.addRow([]);

  const headerRow = ws.addRow(def.columns.map((c) => c.header));
  headerRow.font = { bold: true };
  headerRow.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4EFEA' } }; c.border = { bottom: { style: 'thin' } }; });
  for (const r of def.rows) {
    const row = ws.addRow(def.columns.map((c) => r[c.key] ?? ''));
    def.columns.forEach((c, i) => { if (c.align === 'right') row.getCell(i + 1).alignment = { horizontal: 'right' }; });
  }

  // Widths from content (sampled), freeze and filter the table header
  def.columns.forEach((c, i) => {
    const longest = Math.max(c.header.length, ...def.rows.slice(0, 200).map((r) => String(r[c.key] ?? '').length));
    ws.getColumn(i + 1).width = Math.min(50, Math.max(9, longest + 2));
  });
  const h = headerRow.number;
  ws.views = [{ state: 'frozen', ySplit: h }];
  if (def.rows.length) ws.autoFilter = { from: { row: h, column: 1 }, to: { row: h, column: def.columns.length } };

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' };
}

function renderPdf(def: ReportDef, meta: Meta): Promise<Rendered> {
  return new Promise((resolve, reject) => {
    const landscape = def.columns.length > 6;
    const doc = new PDFDocument({ size: 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 40, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), contentType: 'application/pdf', ext: 'pdf' }));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const top = doc.page.margins.top;
    const bottom = doc.page.height - doc.page.margins.bottom - 24;
    const totalWeight = def.columns.reduce((s, c) => s + (c.weight ?? 1), 0);
    const cols = def.columns.map((c) => ({ ...c, w: (width * (c.weight ?? 1)) / totalWeight }));

    drawSeals(doc, 44);
    const heading = { width: width - 104, align: 'center' as const };
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0054A6')
      .text('SRM Institute of Science and Technology', left + 52, top + 7, heading);
    doc.fontSize(10).text('Department of Sports, Kattankulathur', heading);
    doc.x = left;
    doc.y = top + 50;
    doc.moveDown(0.4).font('Helvetica-Bold').fontSize(16).fillColor('#102443').text(def.title);
    doc.font('Helvetica').fontSize(9).fillColor('#555555');
    for (const s of def.subtitle) doc.text(s);
    if (def.summary?.length) {
      doc.moveDown(0.6);
      for (const [k, v] of def.summary) { doc.font('Helvetica-Bold').fillColor('#102443').text(`${k}: `, { continued: true }); doc.font('Helvetica').text(String(v)); }
    }
    doc.moveDown(0.8);

    /** pdfkit does not truncate when line breaks are off, so cut text to the cell width ourselves. */
    const fit = (text: string, w: number) => {
      if (doc.widthOfString(text) <= w) return text;
      let t = text;
      while (t.length > 1 && doc.widthOfString(`${t}...`) > w) t = t.slice(0, -1);
      return `${t}...`;
    };

    const ROW = 17;
    let y = doc.y;
    const header = () => {
      doc.rect(left, y, width, 20).fill('#E6F1FF');
      doc.fillColor('#102443').font('Helvetica-Bold').fontSize(8.5);
      let x = left;
      for (const c of cols) { doc.text(fit(c.header, c.w - 8), x + 4, y + 6, { width: c.w - 8, align: c.align ?? 'left', lineBreak: false }); x += c.w; }
      y += 20;
    };

    if (def.rows.length === 0) {
      doc.font('Helvetica').fontSize(10).fillColor('#555555').text('No records match these filters.', left, y);
    } else {
      header();
      def.rows.forEach((r, i) => {
        if (y + ROW > bottom) { doc.addPage(); y = top; header(); }
        if (i % 2 === 1) doc.rect(left, y, width, ROW).fill('#F5F8FC');
        doc.fillColor('#102443').font('Helvetica').fontSize(8.5);
        let x = left;
        for (const c of cols) { doc.text(fit(String(r[c.key] ?? ''), c.w - 8), x + 4, y + 5, { width: c.w - 8, align: c.align ?? 'left', lineBreak: false }); x += c.w; }
        y += ROW;
      });
    }

    // Footer on every page. The bottom margin is lowered while writing so pdfkit does not start a new page.
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      const keep = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor('#666666').text(`Generated ${stamp(meta.generatedAt)} by ${meta.generatedBy}   |   Page ${i + 1} of ${range.count}`, left, doc.page.height - 30, { width, align: 'center', lineBreak: false });
      doc.page.margins.bottom = keep;
    }
    doc.end();
  });
}

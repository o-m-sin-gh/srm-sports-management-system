import { drawSeals } from './branding';
import PDFDocument from 'pdfkit';

export interface ApprovalPdfData {
  referenceNo: string;
  studentName: string;
  registerNo: string;
  program: string;
  department: string;
  typeLabel: string;
  subject: string;
  fromDate: Date;
  toDate: Date;
  approvedBy: string;
  approvedAt: Date;
  remarks?: string | null;
}

const fmt = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });

export function generateApprovalPdf(d: ApprovalPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    drawSeals(doc, 48);
    doc.font('Helvetica-Bold').fontSize(15).text('SRM Institute of Science and Technology', { align: 'center' });
    doc.font('Helvetica').fontSize(11).text('Kattankulathur Campus', { align: 'center' });
    doc.font('Helvetica-Bold').fontSize(13).text('Department of Sports', { align: 'center' });
    doc.moveDown(1.5);
    doc.fontSize(16).text('APPLICATION APPROVAL', { align: 'center' });
    doc.moveDown(1.5);

    const rows: [string, string][] = [
      ['Reference No.', d.referenceNo],
      ['Student', d.studentName],
      ['Register No.', d.registerNo],
      ['Program', `${d.program}, ${d.department}`],
      ['Application type', d.typeLabel],
      ['Subject', d.subject],
      ['Period', `${fmt(d.fromDate)} to ${fmt(d.toDate)}`],
    ];
    for (const [k, v] of rows) {
      doc.font('Helvetica-Bold').fontSize(11).text(`${k}: `, { continued: true });
      doc.font('Helvetica').text(v);
      doc.moveDown(0.4);
    }

    doc.moveDown(1);
    doc.font('Helvetica').fontSize(11).text(
      'The above application has been reviewed and APPROVED by the Director of Sports.',
    );
    if (d.remarks) {
      doc.moveDown(0.6);
      doc.font('Helvetica-Bold').text('Remarks: ', { continued: true });
      doc.font('Helvetica').text(d.remarks);
    }

    doc.moveDown(3);
    doc.font('Helvetica-Bold').text(d.approvedBy);
    doc.font('Helvetica').text('Director of Sports');
    doc.text(`Approved on ${fmt(d.approvedAt)}`);

    doc.fontSize(8).fillColor('#666666').text(
      `Digitally generated document. Reference ${d.referenceNo}. No signature required.`,
      56, 770, { align: 'center', width: 483 },
    );
    doc.end();
  });
}

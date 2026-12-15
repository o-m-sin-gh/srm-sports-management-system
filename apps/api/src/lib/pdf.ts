import QRCode from 'qrcode';
import { drawSeals } from './branding';
import PDFDocument from 'pdfkit';

export interface ApprovalPdfData {
  verificationUrl: string;
  onDuty: boolean;
  venue?: string | null;
  signature?: string;
  stamp?: string;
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

const fmt = (d: Date) => d.toLocaleDateString('en-GB', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric',
});
const day = (d: Date) => Math.floor((d.getTime() + 330 * 60000) / 86400000);
const navy = '#10295B', blue = '#0054A6', gold = '#C89919', green = '#147B39', black = '#141922';
const serif = 'Times-Bold', sans = 'Helvetica';

export async function generateApprovalPdf(d: ApprovalPdfData): Promise<Buffer> {
  const qr = await QRCode.toBuffer(d.verificationUrl, { width: 600, margin: 4, errorCorrectionLevel: 'M' });
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 24, info: { Title: d.referenceNo + ' approval' } });
    const chunks: Buffer[] = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const w = doc.page.width, mid = w / 2;
    function text(value: string, x: number, y: number, width: number, size: number,
      font = sans, color = black, align: 'center' | 'left' | 'right' = 'left') {
      doc.fillColor(color).font(font).fontSize(size).text(value, x, y, { width, align });
    }
    function center(value: string, y: number, size: number, width = w - 48) {
      text(value, (w-width)/2, y, width, size, serif, navy, 'center');
    }
    function line(y: number, color: string, weight = 1, x = 24, end = w - 24) {
      doc.moveTo(x, y).lineTo(end, y).lineWidth(weight).stroke(color);
    }
    drawSeals(doc, 101);
    center('SRM Institute of Science and Technology', 39, 18, 344);
    center('Kattankulathur Campus', 64, 17, 344);
    center('Department of Sports', 88, 21, 344);
    line(139, blue, 2);
    line(146, gold, 1.6);
    text('Ref. ' + d.referenceNo, 24, 155, 320, 12);
    text(fmt(d.approvedAt), 345, 155, w-369, 12, sans, black, 'right');
    center(d.onDuty ? 'ON-DUTY APPROVAL LETTER' : 'APPLICATION APPROVAL LETTER', 189, 31);
    line(253, gold, 1.4, 45, mid-113);
    line(253, gold, 1.4, mid+113, w-45);
    doc.roundedRect(mid-98, 235, 196, 36, 15).lineWidth(1.7).stroke(green);
    doc.circle(mid-76, 253, 11).fill(green);
    doc.moveTo(mid-82,253).lineTo(mid-78,257).lineTo(mid-70,248).lineWidth(2.4).stroke('white');
    text('APPROVED', mid-57, 244, 148, 22, 'Helvetica-Bold', green, 'center');
    text('To the Head of Department', 26, 297, w-52, 18, serif, navy);
    text(d.onDuty
      ? 'Please grant On-Duty attendance to the student below for the approved activity and dates listed in this letter.'
      : 'The Director of Sports has approved the following student application.',
      26, 326, w-52, 15);

    const days = day(d.toDate) - day(d.fromDate) + 1;
    const rows: [string, string][] = [
      ['Student', d.studentName], ['Register number', d.registerNo],
      ['Programme', [d.program, d.department].filter(Boolean).join(', ')],
      ...(!d.onDuty ? [['Application type', d.typeLabel] as [string,string]] : []),
      [d.onDuty ? 'Event' : 'Subject', d.subject],
      ...(d.onDuty ? [['Venue', d.venue || 'Not specified'] as [string,string]] : []),
      ['Approved dates', days === 1 ? fmt(d.fromDate) : fmt(d.fromDate) + ' to ' + fmt(d.toDate)],
      ['Duration', days + (days === 1 ? ' day' : ' days')],
    ];
    let y = 379;
    const valueWidth = w-239;
    const height = (v: string, size: number) => doc.font(sans).fontSize(size).heightOfString(v, { width: valueWidth });
    let size = 14;
    while (size > 9 && rows.reduce((sum, [,v]) => sum + Math.max(28, height(v,size)+8), 0) > 215) size--;
    for (const [label, value] of rows) {
      const h = Math.max(28, height(value,size)+8);
      line(y, '#639BD4', 0.65, 26, w-26);
      doc.moveTo(195,y).lineTo(195,y+h).stroke('#639BD4');
      text(label, 35, y+7, 156, 15, serif, navy);
      text(value, 209, y+(h-height(value,size))/2+1, valueWidth, size);
      y += h;
    }
    line(y, '#639BD4', 0.65, 26, w-26);
    text('The Director of Sports has approved this request for the dates listed above.', 26, y+18, w-52, 13);
    const remarks = d.remarks?.trim();
    const inline = remarks && doc.font(sans).fontSize(10).heightOfString('Remarks: ' + remarks, {width:w-52}) <= 643-y-39;
    if (inline) text('Remarks: ' + remarks, 26, y+39, w-52, 10);
    if (remarks && !inline) text('See the attached remarks.', 26, y+39, w-52, 10);
    doc.image(qr, 24, 650, { width: 104 });
    doc.link(24,650,104,104,d.verificationUrl);
    text('Scan to verify', 24, 756, 104, 11, sans, navy, 'center');
    const x = d.stamp ? 272 : 350;
    if (d.signature) doc.image(d.signature, x, 651, { fit:[179,53], align:'center', valign:'center' });
    if (d.stamp) doc.image(d.stamp, 469, 657, { fit:[99,99], align:'center', valign:'center' });
    line(708, navy, 1, x, x+179);
    text(d.approvedBy, x, 713, 179, 10, sans, black, 'center');
    text('Director of Sports', x, 738, 179, 15, serif, navy, 'center');
    text('SRM IST, Kattankulathur', x, 757, 179, 11, sans, black, 'center');
    line(784, blue, 2);
    center('Verify this approval using the QR code above.', 796, 12);
    if (remarks && !inline) {
      doc.addPage({ size:'A4', margin:48 });
      text('Director’s remarks', 48, 48, w-96, 20, serif, navy);
      text(d.referenceNo, 48, 79, w-96, 12);
      text(remarks, 48, 111, w-96, 12);
    }
    doc.end();
  });
}

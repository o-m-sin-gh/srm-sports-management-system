// Run after building the API. Requires Poppler's pdftoppm on PATH.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const decode = require('jsqr');
const { generateApprovalPdf } = require('../dist/src/lib/pdf');

test('a printed approval QR links to the issued verification token', async () => {
  const verificationUrl = 'https://sports.example.edu/verify#' + 'a'.repeat(43);
  const pdf = await generateApprovalPdf({
    verificationUrl, onDuty: true, typeLabel: 'On-Duty', referenceNo: 'DEMO-001',
    studentName: 'Sample Student', registerNo: 'DEMO-001', program: 'B.Tech.', department: 'CSE',
    subject: 'Cricket tournament', venue: 'Chennai', approvedBy: 'Sample Director',
    approvedAt: new Date('2026-12-15'), fromDate: new Date('2026-12-18'), toDate: new Date('2026-12-20'),
  });
  const width = 230;
  const ppm = execFileSync('pdftoppm', ['-singlefile', '-r', '144', '-x', '40', '-y', '1290',
    '-W', String(width), '-H', String(width), '-'], { input: pdf });
  const rgb = ppm.subarray(-width * width * 3);
  const pixels = new Uint8ClampedArray(width * width * 4).fill(255);
  for (let i = 0; i < width * width; i++) pixels.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  assert.equal(decode(pixels, width, width)?.data, verificationUrl);
});

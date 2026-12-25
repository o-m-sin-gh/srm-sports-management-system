const { test } = require('node:test');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const PDFDocument = require('pdfkit');
const { validateUpload, uploadLimit } = require('../dist/src/lib/uploads');
const { checkPassword, newPassword } = require('../dist/src/modules/auth/password');

test('new passwords reject short, repetitive and demo credentials', () => {
  assert.throws(() => newPassword.parse('short'));
  for (const weak of ['123456789012', 'ChangeMe@123', 'aaaaaaaaaaaa', 'short         '])
    assert.throws(() => checkPassword(weak));
  checkPassword('a long phrase with spaces');
});

test('PNG and JPEG content, names and declared formats must agree', async () => {
  for (const format of ['png', 'jpeg']) {
    const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'blue' } })
      .toFormat(format).toBuffer();
    const file = { buffer, originalname: 'team.' + format, mimetype: 'image/' + format };
    assert.equal(await validateUpload(file), file.mimetype);
    await assert.rejects(validateUpload({ ...file, buffer: buffer.subarray(0, 12) }));
    await assert.rejects(validateUpload({ ...file, originalname: 'wrong.pdf' }, true));
    await assert.rejects(validateUpload({ ...file, mimetype: 'application/pdf' }));
  }
});

test('PDF screening is limited to supporting documents', async () => {
  const doc = new PDFDocument();
  const chunks = [];
  doc.on('data', b => chunks.push(b));
  const ready = new Promise(resolve => doc.on('end', resolve));
  doc.text('Test attachment').end();
  await ready;
  const file = { buffer: Buffer.concat(chunks), originalname: 'example.pdf', mimetype: 'application/pdf' };
  assert.equal(await validateUpload(file, true), file.mimetype);
  await assert.rejects(validateUpload(file));
  await assert.rejects(validateUpload({ ...file, buffer: Buffer.from('%PDF-1.7\ninvalid') }, true));
});

test('upload limits are per account', async t => {
  const app = require('express')();
  app.post('/', (req, res, next) => { req.user = { id: req.get('actor') }; next(); },
    uploadLimit, (_req, res) => res.sendStatus(204));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise(resolve => server.once('listening', resolve));
  const send = actor => fetch('http://127.0.0.1:' + server.address().port, { method: 'POST', headers: { actor } });
  for (let i = 0; i < 30; i++) assert.equal((await send('one')).status, 204);
  assert.equal((await send('one')).status, 429);
  assert.equal((await send('two')).status, 204);
});

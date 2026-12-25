// Local Compose database only. Never pass a database URL or password on the command line.
const { spawn } = require('node:child_process');
const { createWriteStream, createReadStream } = require('node:fs');
const { mkdir, rename, unlink, stat } = require('node:fs/promises');
const { homedir } = require('node:os');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { randomUUID } = require('node:crypto');

const directory = path.join(homedir(), '.srm-sports', 'backups');
const root = path.resolve(__dirname, '..');

async function postgres(args, file, reading) {
  const child = spawn('docker', ['compose', 'exec', '-T', 'postgres', ...args], {
    cwd: root, windowsHide: true,
    stdio: reading ? ['pipe', 'ignore', 'inherit'] : ['ignore', 'pipe', 'inherit'],
  });
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(Error(args[0] + ' failed')));
  });
  try {
    const stream = reading
      ? pipeline(createReadStream(file), child.stdin)
      : pipeline(child.stdout, createWriteStream(file, { flags: 'wx', mode: 0o600 }));
    await Promise.all([stream, done]);
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function backup() {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(directory, 'srm-' + timestamp + '-' + randomUUID() + '.dump');
  const partial = file + '.partial';
  try {
    await postgres(['pg_dump', '-U', 'srm', '-d', 'srm_sports', '-Fc', '--no-acl'], partial, false);
    if (!(await stat(partial)).size) throw Error('Empty database archive');
    // Decode all archive entries to a sink. No SQL is executed against any database.
    await postgres(['pg_restore', '--exit-on-error', '--file=/dev/null'], partial, true);
    await rename(partial, file);
    console.log('Verified local PostgreSQL archive:', file);
  } catch (error) {
    await unlink(partial).catch(() => {});
    throw error;
  }
}

backup().catch(error => {
  console.error('Backup failed. Check Docker and the local postgres service.', error.message);
  process.exitCode = 1;
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rmdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

test('Windows native host routes credentials, pins the preview destination and handles API errors', { skip: process.platform !== 'win32' }, async () => {
  const folder = await mkdtemp(join(tmpdir(), 'resume-ai-test-'));
  const executable = join(folder, 'NativeTests.exe');
  try {
    const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe');
    execFileSync(compiler, [
      '/nologo', '/codepage:65001', '/main:NativeTests', '/reference:System.Net.Http.dll',
      '/reference:System.Web.Extensions.dll', '/reference:System.Windows.Forms.dll',
      '/out:' + executable, resolve('native/Host.cs'), resolve('native/Setup.cs'), resolve('tests/NativeTests.cs'),
    ], { windowsHide: true, stdio: 'inherit' });
    const result = execFileSync(executable, [], { windowsHide: true, encoding: 'utf8' });
    assert.equal(result.trim(), 'OK');
  } finally {
    await rm(executable, { force: true });
    await rmdir(folder);
  }
});

import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const native = fileURLToPath(new URL('../native/', import.meta.url));
const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe');
await mkdir(join(native, 'bin'), { recursive: true });
execFileSync(compiler, [
  '/nologo', '/target:winexe', '/platform:anycpu', '/optimize+', '/codepage:65001',
  '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll',
  '/reference:System.Windows.Forms.dll', '/out:bin/ResumeAI.exe', 'Host.cs', 'Setup.cs',
], { cwd: native, stdio: 'inherit', windowsHide: true });

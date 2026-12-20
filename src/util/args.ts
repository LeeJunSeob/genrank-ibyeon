// --name=value 와 --flag 형태의 명령줄 인자를 읽는다.
export function parseArgs(argv: string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue;
    const body = arg.slice(2);
    const eq = body.indexOf('=');
    if (eq < 0) out[body] = true;
    else out[body.slice(0, eq)] = body.slice(eq + 1);
  }
  return out;
}

export function argString(args: Record<string, string | true>, name: string, fallback: string): string {
  const v = args[name];
  return typeof v === 'string' && v !== '' ? v : fallback;
}

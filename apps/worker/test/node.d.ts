// The few Node APIs the tests use (they run in Node under Vitest). Declared here rather than
// adding @types/node, which would put Node's globals in scope for the Worker's own code.
declare module 'node:sqlite' {
  type Value = string | number | null;
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: Value[]): unknown;
      get(...params: Value[]): Record<string, unknown> | undefined;
      all(...params: Value[]): Record<string, unknown>[];
    };
  }
}
declare module 'node:child_process' {
  export function spawnSync(
    command: string,
    args: string[],
    options: { cwd: string; encoding: 'utf8' },
  ): { status: number | null; stdout: string; stderr: string };
}
declare module 'node:fs' {
  export function readdirSync(path: URL): string[];
  export function readFileSync(path: URL, encoding: 'utf8'): string;
}
// oxlint-disable-next-line typescript/consistent-type-definitions -- merges into the global ImportMeta; a type alias can't
interface ImportMeta {
  readonly url: string;
}

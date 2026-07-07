declare module "bun" {
  export function serve(options: {
    routes: Record<string, unknown>;
    development?: unknown;
  }): { url: URL };
}

declare namespace Bun {
  class Glob {
    constructor(pattern: string);
    scanSync(): Iterable<string>;
  }

  function build(options: {
    entrypoints: string[];
    outdir: string;
    plugins?: unknown[];
    minify?: boolean;
    target?: string;
    sourcemap?: "linked" | "inline" | "none";
    define?: Record<string, string>;
  }): Promise<{
    outputs: Array<{ path: string; size: number }>;
  }>;
}

interface ImportMeta {
  hot?: {
    data: Record<string, unknown>;
  };
}

// Minimal type declarations for the shared TypeScript check; deployed functions
// run in Supabase's Deno runtime.
declare namespace Deno {
  function serve(handler: (request: Request) => Response | Promise<Response>): void;
  namespace env {
    function get(name: string): string | undefined;
  }
}

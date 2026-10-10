import "server-only";

// App entry point stays server-only. The pure format/emulator implementation is
// also used by the isolated, credential-scoped backup verification CLI.
export * from "./backupCore";

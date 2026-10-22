/** Read the current session at invocation time; never cache the bearer token. */
export type GetAdminToken = () => Promise<string | null>;

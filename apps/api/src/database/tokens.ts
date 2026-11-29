/** Tenant data plane — RLS enforced. Inject this (via TenantDb) in every tenant business module. */
export const APP_DB = Symbol("APP_DB");
/**
 * Control plane — bypasses RLS. Only Identity and Platform modules may inject this.
 * Every query through it MUST carry an explicit tenantId taken from the verified principal.
 */
export const CONTROL_DB = Symbol("CONTROL_DB");

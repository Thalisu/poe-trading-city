export type PublicEnvName = `NEXT_PUBLIC_${string}`;

/** `NEXT_PUBLIC_*` names that may be referenced in tracked sources. They are inlined into the browser bundle, so list a name only once it is known to be safe to publish. */
export const PUBLIC_ENV_ALLOWLIST: readonly PublicEnvName[] = [];

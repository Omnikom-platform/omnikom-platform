// the repo's own key file: the env file when --env-file is not given and the file exists (seo run and seo take share this one function; a test injects ctx.seo.defaultEnvFile).
// Only the file NAME is handled here; no value is read.
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const defaultEnv = ctx => (ctx.seo && ctx.seo.defaultEnvFile) || join(ctx.repo, '.secrets', 'api-keys.env');
export const defaultEnvIfThere = ctx => (existsSync(defaultEnv(ctx)) ? defaultEnv(ctx) : undefined);

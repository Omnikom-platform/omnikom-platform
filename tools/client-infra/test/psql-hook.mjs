// node --import <this>: installs psql-loader.mjs (see psql-env.mjs).
import { register } from 'node:module';
register('./psql-loader.mjs', import.meta.url);

#!/usr/bin/env node
// OmniFrame collector entry: directories/citations (replaces the manual capture-directories step). Reads name/city/domains
// from argv (the in-repo adapter resolves them from business.json + rules/citation-sources.json), runs the curl-based Bing
// presence source through the US exit, writes {pewp}/captures/local/citations.json in the runNap schema. Public data only;
// honest BLOCKED when this exit's SERP is degraded (needs a residential US exit — the shared money gate).
import path from 'node:path';
import { directories } from './sources-extra.mjs';
import { writeReadings } from './reading.mjs';

const [pewp, name, city, domainsJson] = process.argv.slice(2);
if (!pewp || !name || !domainsJson) { console.error('usage: collect-directories <pewp> <name> <city> <domainsJson>'); process.exit(2); }
const domains = JSON.parse(domainsJson);
const socksPort = Number(process.env.OMNIFRAME_SOCKS_PORT) || 1081;
const rows = await directories(name, city || '', domains, { socksPort });
const outFile = path.join(pewp, 'captures', 'local', 'citations.json');
writeReadings(outFile, rows);
const n = s => rows.filter(r => r.status === s).length;
console.log('citations.json: ' + rows.length + ' rows — ' + n('listed') + ' listed, ' + n('not found by web search') + ' not found by web search, ' + n('BLOCKED') + ' blocked -> ' + outFile);

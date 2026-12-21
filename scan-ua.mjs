#!/usr/bin/env node
/**
 * scan-ua.mjs — Scan Djinni / DOU / Jobico feeds (job-watcher logic)
 * and append new matches to data/pipeline.md
 *
 * Usage:
 *   npm run scan:ua
 *   npm run scan:ua -- --dry-run
 */
import { scanUaFeeds } from './lib/ua-feeds.mjs';
import { appendOffers, appendScanHistory } from './lib/pipeline-io.mjs';

const dryRun = process.argv.includes('--dry-run');

const result = await scanUaFeeds();

console.log(`UA feeds — raw ${result.rawCount}, after filter ${result.filteredCount}`);
if (result.errors.length) {
  console.log(`Errors (${result.errors.length}):`);
  for (const e of result.errors) {
    console.log(`  ✗ ${e.source} / ${e.category}: ${e.error}`);
  }
}

if (dryRun) {
  console.log('(dry-run) would add:');
  for (const o of result.offers.slice(0, 30)) {
    console.log(`  + [${o.source}] ${o.company || '—'} | ${o.title}`);
  }
  if (result.offers.length > 30) console.log(`  … +${result.offers.length - 30} more`);
  process.exit(0);
}

const { added, offers } = appendOffers(result.offers);
if (added) {
  // Group history by source
  const bySource = new Map();
  for (const o of offers) {
    if (!bySource.has(o.source)) bySource.set(o.source, []);
    bySource.get(o.source).push(o);
  }
  for (const [src, list] of bySource) {
    appendScanHistory(list, `ua-${src}`);
  }
}

console.log(`New offers added: ${added}`);
console.log('→ Open Admin: npm run admin');
console.log('→ Or evaluate: npm run recruiter -- pipeline');

import { fileURLToPath } from 'node:url';
import { validateDatabaseEditorial } from './lib/database-editorial.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const complete = process.argv.includes('--complete');
const result = validateDatabaseEditorial(root, { complete });
for (const warning of result.warnings) console.warn(`Warning: ${warning}`);
if (result.errors.length) {
  console.error(`Editorial ${complete ? 'completion audit' : 'validation'} failed: ${result.errors.length} issue(s); ${result.verified}/${result.articles} articles verified.`);
  for (const error of result.errors.slice(0, 12)) console.error(`- ${error}`);
  if (result.errors.length > 12) console.error(`- ${result.errors.length - 12} additional issue(s).`);
  process.exitCode = 1;
} else {
  console.log(`Editorial ${complete ? 'completion audit' : 'records'} valid: ${result.verified}/${result.articles} articles verified. Semantic and prose review still require actual reading.`);
}

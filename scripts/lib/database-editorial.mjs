import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const listOfText = (value) => Array.isArray(value) && value.length > 0 && value.every(nonempty);
const asList = (value) => Array.isArray(value) ? value : [];
const headings = (text) => new Set([...text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)].map((match) => match[1]));

export function validateDatabaseEditorial(root, { complete = false } = {}) {
  const errors = [];
  const warnings = [];
  const read = (path) => readFileSync(resolve(root, path), 'utf8');
  let curriculum, progress, sourceMap, manifest;
  try {
    curriculum = JSON.parse(read('editorial/database/curriculum.json'));
    progress = JSON.parse(read('editorial/database/progress.json'));
    sourceMap = JSON.parse(read('editorial/database/source-map.json'));
    manifest = JSON.parse(read('editorial/database/sources.json'));
  } catch (error) {
    return { errors: [`Cannot read editorial records: ${error.message}`], warnings, articles: 0, verified: 0 };
  }
  if (![curriculum.items, progress.articles, sourceMap.rows, manifest.sources].every(Array.isArray)) {
    return { errors: ['Editorial records require items/articles/rows/sources arrays.'], warnings, articles: 0, verified: 0 };
  }
  if (![curriculum.items, progress.articles, sourceMap.rows, manifest.sources].every((list) => list.every((item) => item && typeof item === 'object' && !Array.isArray(item)))) {
    return { errors: ['Editorial arrays must contain record objects.'], warnings, articles: 0, verified: 0 };
  }
  const contracts = new Map(curriculum.items.map((item) => [item.noteKey, item]));
  const records = new Map(progress.articles.map((item) => [item.noteKey, item]));
  const sources = new Map(manifest.sources.map((item) => [item.id, item]));
  const sourceAvailable = new Map();
  const numbers = new Set(curriculum.items.map((item) => item.number));
  const require = (condition, message) => { if (!condition) errors.push(message); };
  require(progress.schemaVersion === 1, 'Unsupported progress schema version.');
  require(Array.isArray(progress.completedArticles), 'Completed list must be an array.');
  require(Array.isArray(progress.checks), 'Checks must be an array.');
  require(contracts.size === curriculum.items.length, 'Curriculum has duplicate note keys.');
  require(numbers.size === curriculum.items.length, 'Curriculum has duplicate article numbers.');
  require(curriculum.total === curriculum.items.length, 'Curriculum total differs from its items.');
  require(records.size === progress.articles.length && records.size === contracts.size, 'Progress must contain one record per curriculum key.');
  require(sources.size === manifest.sources.length, 'Source manifest has duplicate IDs.');
  require(sources.has(sourceMap.sourceId), 'Source map needs a known primary source ID.');

  for (const source of manifest.sources) {
    if (source.type === 'web') {
      require(nonempty(source.url) && /^https:\/\//.test(source.url), `${source.id}: web source needs an HTTPS URL.`);
      sourceAvailable.set(source.id, true);
    } else if (source.type === 'pdf') {
      require(nonempty(source.relativePath) && /^[a-f0-9]{64}$/.test(source.sha256 ?? ''), `${source.id}: PDF path/fingerprint required.`);
      require(Number.isInteger(source.pdfPages) && source.pdfPages > 0, `${source.id}: invalid PDF page count.`);
      const path = nonempty(source.relativePath) ? resolve(root, source.relativePath) : '';
      const available = Boolean(path && existsSync(path));
      sourceAvailable.set(source.id, available);
      if (!available) warnings.push(`${source.id}: source PDF unavailable; source-backed writing is blocked until located.`);
      else require(sha256(readFileSync(path)) === source.sha256, `${source.id}: source fingerprint changed; recheck edition and evidence.`);
      if (complete && source.requiredForScope) require(available, `${source.id}: required PDF is unavailable.`);
    } else errors.push(`${source.id}: unknown source type.`);
  }
  const validPages = (pages, sourceId) => {
    const source = sources.get(sourceId);
    return source?.type === 'pdf' && Array.isArray(pages) && pages.length > 0
      && pages.every((page) => Number.isInteger(page) && page >= 1 && page <= source.pdfPages);
  };
  const validReview = (review) => review?.result === 'pass' && ['self', 'independent'].includes(review.method)
    && nonempty(review.by) && nonempty(review.checkedAt) && Number.isFinite(Date.parse(review.checkedAt)) && listOfText(review.evidence);
  const verified = [];
  for (const item of curriculum.items) {
    require(Number.isInteger(item.number) && item.number > 0, `${item.noteKey}: invalid article number.`);
    require(/^database\/[a-z0-9-]+$/.test(item.noteKey), `Invalid note key: ${item.noteKey}`);
    require(Array.isArray(item.prerequisites) && item.prerequisites.every((n) => numbers.has(n) && n < item.number), `${item.noteKey}: invalid prerequisite order.`);
    require(listOfText(item.mustExplain), `${item.noteKey}: required concepts missing.`);
    const record = records.get(item.noteKey);
    if (!record) { errors.push(`${item.noteKey}: progress record missing.`); continue; }
    require(record.number === item.number, `${item.noteKey}: progress number mismatch.`);
    require(Array.isArray(record.sourceLocators), `${item.noteKey}: sourceLocators must be an array.`);
    require(Array.isArray(record.coveredConcepts), `${item.noteKey}: coveredConcepts must be an array.`);
    require(['planned', 'source_reading', 'drafting', 'reviewing', 'verified', 'blocked'].includes(record.status), `${item.noteKey}: invalid status.`);
    if (record.status === 'blocked') require(nonempty(record.blocker), `${item.noteKey}: blocker reason required.`);
    if (complete) require(record.status === 'verified', `${item.noteKey}: not verified (${record.status}).`);
    if (record.status !== 'verified') continue;
    verified.push(item.number);
    require(Array.isArray(record.coveredConcepts) && item.mustExplain.every((concept) => record.coveredConcepts.includes(concept)), `${item.noteKey}: required concepts not all reviewed.`);
    require(Array.isArray(record.sourceLocators) && record.sourceLocators.length > 0, `${item.noteKey}: source reading evidence missing.`);
    for (const locator of asList(record.sourceLocators)) {
      if (!locator || typeof locator !== 'object') { errors.push(`${item.noteKey}: invalid source locator record.`); continue; }
      require(sources.has(locator.sourceId), `${item.noteKey}: unknown source ID ${locator.sourceId}.`);
      require(sourceAvailable.get(locator.sourceId), `${item.noteKey}: cited source unavailable.`);
      require(listOfText(locator.concepts) && nonempty(locator.readingNotes), `${item.noteKey}: locator needs concepts and actual reading notes.`);
      if (sources.get(locator.sourceId)?.type === 'pdf') require(validPages(locator.pdfPages, locator.sourceId), `${item.noteKey}: invalid source page locator.`);
    }
    for (const locale of ['vi', 'en']) {
      const path = `src/content/notes/${item.noteKey}_${locale.toUpperCase()}.md`;
      const state = record.notes?.[locale];
      require(state?.status === 'reviewed', `${item.noteKey}: ${locale} not reviewed.`);
      if (!existsSync(resolve(root, path))) errors.push(`${item.noteKey}: ${locale} file missing.`);
      else require(state?.sha256 === sha256(readFileSync(resolve(root, path))), `${item.noteKey}: ${locale} hash is missing or stale after review.`);
    }
    for (const kind of ['technical', 'editorial', 'parity']) require(validReview(record.reviews?.[kind]), `${item.noteKey}: ${kind} review evidence incomplete.`);
  }
  for (const record of progress.articles) require(contracts.has(record.noteKey), `Unknown progress key: ${record.noteKey}`);
  require(JSON.stringify([...asList(progress.completedArticles)].sort((a, b) => a - b)) === JSON.stringify(verified.sort((a, b) => a - b)), 'Completed list does not match verified records.');
  for (const field of ['currentArticle', 'nextRecommendedArticle']) require(progress[field] == null || numbers.has(progress[field]), `${field}: unknown article number.`);

  for (const row of sourceMap.rows) {
    require(['database', 'mixed', 'excluded'].includes(row.scope), `Source row ${row.title}: invalid scope.`);
    require(['needs-body-and-note-audit', 'drafted', 'covered', 'excluded-by-scope'].includes(row.status), `Source row ${row.title}: invalid audit status.`);
    require(Array.isArray(row.targets), `Source row ${row.title}: targets must be an array.`);
    for (const target of asList(row.targets)) require(target && contracts.has(target.noteKey), `Source row ${row.title}: unknown target ${target?.noteKey}.`);
    if (row.scope === 'excluded') {
      require(row.status === 'excluded-by-scope' && row.targets?.length === 0 && nonempty(row.reason), `Source row ${row.title}: exclusion needs reason, matching status and no targets.`);
      continue;
    }
    require(row.status !== 'excluded-by-scope', `Source row ${row.title}: in-scope row cannot use excluded status.`);
    require(row.targets?.length > 0, `Source row ${row.title}: in-scope target missing.`);
    if (complete) require(row.status === 'covered', `Source row ${row.title}: coverage unfinished.`);
    if (row.status !== 'covered') continue;
    if (row.scope === 'mixed') require(listOfText(row.includedTopics) && listOfText(row.omittedTopics), `Source row ${row.title}: mixed boundary evidence missing.`);
    for (const target of asList(row.targets)) {
      if (!target?.noteKey) continue;
      const evidence = asList(row.evidence).find((entry) => entry?.noteKey === target.noteKey);
      require(Boolean(evidence), `Source row ${row.title}: target evidence missing for ${target.noteKey}.`);
      require(records.get(target.noteKey)?.status === 'verified', `Source row ${row.title}: target article is not verified.`);
      if (!evidence) continue;
      require(listOfText(evidence.verifiedTopics) && validPages(evidence.sourcePdfPages, row.sourceId ?? sourceMap.sourceId), `Source row ${row.title}: topic/page evidence incomplete.`);
      for (const locale of ['vi', 'en']) {
        const path = `src/content/notes/${target.noteKey}_${locale.toUpperCase()}.md`;
        const heading = evidence[`${locale}Heading`];
        require(existsSync(resolve(root, path)) && nonempty(heading) && headings(read(path)).has(heading), `Source row ${row.title}: ${locale} evidence heading absent from actual note.`);
      }
    }
  }
  if (complete) {
    for (const command of ['pnpm content:validate', 'pnpm typecheck', 'pnpm build', 'pnpm verify:build', 'git diff --check']) {
      require(asList(progress.checks).some((check) => check?.command?.replace('pnpm run ', 'pnpm ') === command && check.result === 'pass' && Number.isFinite(Date.parse(check.checkedAt))), `Completion check not recorded: ${command}`);
    }
  }
  return { errors, warnings, articles: curriculum.items.length, verified: verified.length };
}

import { slug } from './engine.mjs';
import { RankRentError } from './model';

export type ResearchScope = {
  country: string;
  province: string;
  district: string;
  locality: string;
  category: string;
};

/** Normalized editorial evidence inside Rank & Rent, independent of provider transport. */
export type EditorialEvidence = { source: string; notes: string };

export function validateEditorialEvidence(source: string, notes: string): EditorialEvidence | null {
  if (!source && !notes) return null;
  let url: URL | undefined;
  try { url = new URL(source); } catch {}
  if (!url || url.protocol !== 'https:' || url.username || url.password ||
      source.length > 2000 || !notes.trim() || notes.length > 1200) {
    throw new RankRentError('Para guardar hallazgos, incluye una referencia HTTPS y un resumen.');
  }
  return { source: url.href, notes: notes.trim() };
}

/**
 * Bind only when a verified AS SEARCH client can translate to editorial evidence.
 * The caller owns caching, authorization and the provider request budget.
 */
export function asSearchEditorialAdapter(
  lookup: (scope: ResearchScope, signal: AbortSignal) => Promise<EditorialEvidence | null>,
) {
  return {
    key(scope: ResearchScope) {
      return JSON.stringify([scope.country, ...[scope.province, scope.district, scope.locality, scope.category].map(slug)]);
    },
    async research(scope: ResearchScope, signal: AbortSignal) {
      const evidence = await lookup(scope, signal);
      return evidence && validateEditorialEvidence(evidence.source, evidence.notes);
    },
  };
}

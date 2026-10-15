/**
 * Meta description for a research publication page. Published content is immutable and
 * checksummed, so its summary is never edited or sliced to fit; when it is longer than the
 * 160-character limit Bing flags (docs/seo/STRUCTURED_DATA_AND_METADATA_POLICY.md), the page uses
 * a composed description that states only what every publication contains (dataset,
 * methodology, denominators, limitations — see /research/).
 */
export const META_DESCRIPTION_MAX = 160;

export function researchMetaDescription(summary: string, title: string): string {
  if (summary.length <= META_DESCRIPTION_MAX) return summary;
  const composed = `CrawlPact research: ${title}, with its dataset, methodology, exact denominators and limitations.`;
  return composed.length <= META_DESCRIPTION_MAX
    ? composed
    : "CrawlPact research publication, with its dataset, methodology, exact denominators and limitations.";
}

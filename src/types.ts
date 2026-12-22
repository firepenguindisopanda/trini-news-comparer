/** How much of an article the app was able to read. */
export type TextBasis = "article" | "excerpt" | "headline";

/** A statement backed by a short quote that code has found in the cited article. */
export interface EvidencePoint {
  text: string;
  quote: string;
  sourceName: string;
  articleUrl: string;
  articleTitle: string;
}

export interface NewsSourceReport {
  sourceName: string;
  headline: string;
  publishDate: string;
  synopsis: string;
  toneAngle: string;
  detailsEmphasized: EvidencePoint[];
  /** Points from other outlets that this one's articles, as read, don't mention. */
  detailsOmittedOrDownplayed: EvidencePoint[];
  articleUrl?: string;
  /** Best basis among this outlet's articles. "headline" means nothing was analysed. */
  basis: TextBasis;
  articlesRead: { title: string; link: string; basis: TextBasis }[];
}

/** A comparison statement, with a quote from every outlet it names. */
export interface ComparisonClaim {
  text: string;
  evidence: EvidencePoint[];
}

export interface NewsSynthesis {
  /** The claims as plain text, or an explanation when there are none. */
  overallAnalysis: string;
  keyTakeaway: string;
  claims: ComparisonClaim[];
}

export interface NewsComparisonResult {
  topic: string;
  summary: string;
  lastUpdated: string;
  synthesis: NewsSynthesis;
  sourcesFound: NewsSourceReport[];
  /** "unavailable" means no AI analysis ran; only matchedHeadlines is meaningful. */
  analysisStatus: "complete" | "unavailable";
  /** Real scraped headlines, shown when analysis is unavailable. */
  matchedHeadlines: ScrapedArticle[];
  verificationStatus: "verified" | "flagged" | "not_checked";
  verificationIssues: string[];
}

export interface SearchHistoryItem {
  id: string;
  topic: string;
  timestamp: string;
  summarySnapshot: string;
}

export interface ScrapedArticle {
  title: string;
  link: string;
  pubDate: string;
  source: string;
}

// Phase 1: Daily news brief
export interface BriefStory {
  storyTitle: string;
  framingDivergence: string;
  perSourceAngles: Array<{ sourceName: string; angle: string; articleUrl?: string }>;
  sourceAgreementLevel: "high" | "medium" | "low";
}

export interface MarketBrief {
  generatedAt: string;
  windowStart: string;
  windowEnd: string;
  topStories: BriefStory[];
  editorNote: string;
}

// Phase 2: Financial brief types
export interface FinancialMetric {
  metric: string;
  value: string;
  period: string;
}

export interface FinancialSourceReport {
  sourceName: string;
  headline: string;
  marketSentiment: "bullish" | "bearish" | "neutral" | "mixed";
  keyMetrics: FinancialMetric[];
  sourceAuthority: "official" | "analyst" | "media" | "rumor";
  dataDiscrepancies: string[];
  articleUrl: string;
}


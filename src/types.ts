/** How much of an article the app was able to read. */
export type TextBasis = "article" | "excerpt" | "headline";

/** A statement backed by a short quote that code has found in the cited article. */
export interface EvidencePoint {
  text: string;
  quote: string;
  sourceName: string;
  articleUrl: string;
  articleTitle: string;
  /** Parts of the text that no article we read backs up. Shown with a label. */
  aiWording?: string[];
  /** The second check gave no verdict on this one. */
  unchecked?: boolean;
}

export interface NewsSourceReport {
  sourceName: string;
  headline: string;
  publishDate: string;
  synopsis: string;
  /** The second check skipped part of the synopsis. */
  synopsisUnchecked?: boolean;
  /** Like aiWording, for the synopsis. */
  synopsisAiWording?: string[];
  toneAngle: string;
  detailsEmphasized: EvidencePoint[];
  /** Only in results stored before the grid, which replaced it. */
  detailsOmittedOrDownplayed?: EvidencePoint[];
  articleUrl?: string;
  /** Best basis among this outlet's articles. "headline" means nothing was analysed. */
  basis: TextBasis;
  articlesRead: { title: string; link: string; basis: TextBasis }[];
}

/** What we can say about one outlet and one fact. */
export type FactState =
  /** We have a checked quote. */
  | "reported"
  /** Read in full, published late enough, and a separate check found nothing. */
  | "not_in_article"
  /** Published before the earliest report we found. */
  | "published_before"
  /** We can't read this outlet's articles. */
  | "headline_only"
  /** We can't be sure. */
  | "not_checked";

export interface FactCell {
  outlet: string;
  state: FactState;
  /** Set when the state is "reported". */
  evidence?: EvidencePoint;
}

/** One row of the grid, with a cell for every outlet. */
export interface Fact {
  text: string;
  /** Parts of the text that no article we read backs up. Shown with a label. */
  aiWording?: string[];
  cells: FactCell[];
}

export interface SharedArticle {
  outlet: string;
  link: string;
}

/** A comparison statement, with a quote from every outlet it names. */
export interface ComparisonClaim {
  text: string;
  /** Parts of the text that no article we read backs up. Shown with a label. */
  aiWording?: string[];
  evidence: EvidencePoint[];
  /** The second check gave no verdict on this one. */
  unchecked?: boolean;
}

export interface NewsSynthesis {
  /** The claims as plain text, or an explanation when there are none. */
  overallAnalysis: string;
  keyTakeaway: string;
  /** Like aiWording, for the takeaway. */
  takeawayAiWording?: string[];
  claims: ComparisonClaim[];
}

/** What a running comparison has done so far. */
export interface ComparisonProgress {
  /** 0 find, 1 read, 2 compare, 3 check. */
  step: 0 | 1 | 2 | 3;
  /** How many headlines are being searched, once known. */
  headlines: number | null;
  /** Articles chosen for reading. `basis` is set once each has been dealt with. */
  articles: { title: string; link: string; source: string; basis?: TextBasis }[];
}

export interface NewsComparisonResult {
  topic: string;
  summary: string;
  lastUpdated: string;
  synthesis: NewsSynthesis;
  /** Missing from results stored before the grid. Empty when no fact passed its checks. */
  facts?: Fact[];
  /** Groups of articles that are mostly the same text, so they count as one report. */
  sharedArticles?: SharedArticle[][];
  sourcesFound: NewsSourceReport[];
  /** Outlets that returned no headlines at all, so their coverage is unknown. */
  outletsNotLoaded: string[];
  /** "unavailable" means no AI analysis ran; only matchedHeadlines is meaningful. */
  analysisStatus: "complete" | "unavailable";
  /** Set when there was nothing to compare. */
  nothingToCompare?: "no_match" | "one_outlet";
  /** Real scraped headlines, shown when analysis is unavailable. */
  matchedHeadlines: ScrapedArticle[];
  verificationStatus: "verified" | "flagged" | "not_checked";
  verificationIssues: string[];
}

export interface ScrapedArticle {
  title: string;
  link: string;
  pubDate: string;
  source: string;
}

/** One story found in two or more outlets. */
export interface Story {
  /** The headline that best stands for the group. Used to start a comparison. */
  topic: string;
  /** One headline from each outlet. */
  headlines: ScrapedArticle[];
  /** Further headlines on the same story. */
  more: number;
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


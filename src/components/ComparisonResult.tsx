import type { ReactNode } from "react";
import { Link } from "react-router";
import { formatDate, listWords } from "../lib/format";
import { resultEntry } from "../lib/history";
import { findOutlet } from "../lib/outlets";
import type { NewsComparisonResult, SharedArticle } from "../types";
import { ButtonAnchor, ButtonLink } from "./Button";
import ComparisonActions from "./ComparisonActions";
import { AiText, EvidenceList } from "./Evidence";
import FactGrid from "./FactGrid";
import HeadlineList from "./HeadlineList";
import Notice from "./Notice";
import OutletReport from "./OutletReport";
import Page from "./Page";
import RunButton from "./RunButton";
import SearchForm from "./SearchForm";

/** The server sends this as a header too. React moves the tag into <head>. */
const NoIndex = () => <meta name="robots" content="noindex" />;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <h2 className="mb-4 text-[26px] leading-tight font-bold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function Unavailable({ result }: { result: NewsComparisonResult }) {
  const found = result.matchedHeadlines.length > 0;
  return (
    <>
      <Notice
        title={found ? "We can't compare right now, but here are the headlines" : "There's nothing to compare right now"}
        actions={
          <>
            <RunButton topic={result.topic} label="Try again" />
            <ButtonLink to="/headlines" variant="outline">
              Browse headlines
            </ButtonLink>
          </>
        }
      >
        {result.summary}
      </Notice>
      <div className="mt-6">
        <HeadlineList articles={result.matchedHeadlines} canCompare={false} />
      </div>
    </>
  );
}

function AiNote({ checked = true }: { checked?: boolean }) {
  return (
    <p className="max-w-[75ch] border-t border-line pt-5 text-muted">
      AI wrote the descriptions. Code matched every quote to its article.
      {!checked && " With one outlet there is no second check."} It can still make mistakes, so open the articles
      before relying on this.{" "}
      <Link to="/how-it-works" className="text-ink underline hover:text-action">
        How it works
      </Link>
    </p>
  );
}

function NoMatch({ result }: { result: NewsComparisonResult }) {
  return (
    <Notice
      title={`No recent headlines about “${result.topic}”`}
      actions={
        <ButtonLink to="/headlines" variant="outline">
          Browse headlines
        </ButtonLink>
      }
    >
      <p className="mb-5">
        We searched the last two days of headlines on {formatDate(result.lastUpdated)}. Try other words, such as a name
        or place in the story.
      </p>
      <SearchForm initialTopic={result.topic} />
    </Notice>
  );
}

function OneOutlet({ result }: { result: NewsComparisonResult }) {
  const [report] = result.sourcesFound;
  return (
    <>
      <Notice
        title={`We only found this in ${findOutlet(report.sourceName).shortName}`}
        actions={
          <>
            {report.articleUrl && <ButtonAnchor href={report.articleUrl}>Read it</ButtonAnchor>}
            <RunButton topic={result.topic} label="Check again" variant="outline" />
          </>
        }
      >
        We looked on {formatDate(result.lastUpdated)}. Other outlets may pick it up later, or may have covered it in
        words we didn't match.
      </Notice>
      <div className="mt-8">
        <OutletReport report={report} />
      </div>
      {report.basis !== "headline" && <AiNote checked={false} />}
    </>
  );
}

function CheckNotes({ result }: { result: NewsComparisonResult }) {
  const notes = [...result.verificationIssues];
  if (result.verificationStatus === "not_checked" && result.synthesis.claims.length > 0) {
    notes.unshift("These statements haven't had a second check. Open the quotes before relying on them.");
  }
  return notes.map((note) => (
    <p key={note} className="mb-4 max-w-[70ch] font-semibold">
      {note}
    </p>
  ));
}

/** Copies would otherwise look like outlets confirming each other. */
function SharedText({ groups }: { groups: SharedArticle[][] }) {
  return groups.map((group) => (
    <p key={group[0].link} className="mb-6 max-w-[70ch] font-semibold">
      {listWords([...new Set(group.map((a) => a.outlet))])} published the same article, so count it as one report.
    </p>
  ));
}

/** Coverage we couldn't look for. Without this, silence would look like an answer. */
function NotLoaded({ outlets }: { outlets: string[] }) {
  if (outlets.length === 0) return null;
  return (
    <p className="mb-6 max-w-[70ch] font-semibold">
      {listWords(outlets)} couldn't be reached, so any coverage there is missing from this comparison.
    </p>
  );
}

export default function ComparisonResult({
  id,
  result,
  expiresAt,
}: {
  id: string;
  result: NewsComparisonResult;
  expiresAt: number | null;
}) {
  const { claims, overallAnalysis, keyTakeaway, takeawayAiWording } = result.synthesis;
  // Results stored before the grid don't have these.
  const { facts = [], sharedArticles = [] } = result;
  const hasGrid = facts.length > 0;

  const Nothing =
    result.analysisStatus === "unavailable" ? Unavailable
    : result.nothingToCompare === "no_match" ? NoMatch
    : result.nothingToCompare === "one_outlet" ? OneOutlet
    : null;
  if (Nothing) {
    return (
      <Page title={result.topic}>
        <NoIndex />
        <NotLoaded outlets={result.outletsNotLoaded} />
        <Nothing result={result} />
      </Page>
    );
  }

  return (
    <Page title={result.topic} intro={result.summary}>
      <NoIndex />
      <ComparisonActions key={id} entry={resultEntry(id, result, expiresAt)} />
      <NotLoaded outlets={result.outletsNotLoaded} />
      <SharedText groups={sharedArticles} />
      {hasGrid && (
        <Section title="Who reported what">
          <p className="mb-4 max-w-[70ch] text-muted">
            Choose a fact to see the words behind it. “Not in article” only covers the articles we read.
          </p>
          <FactGrid facts={facts} shared={sharedArticles} reports={result.sourcesFound} />
        </Section>
      )}
      <Section title={hasGrid ? "How they differ" : "What the outlets reported"}>
        <CheckNotes result={result} />
        {keyTakeaway && <p className="mb-5 max-w-[60ch] text-xl leading-snug"><AiText text={keyTakeaway} aiWording={takeawayAiWording} /></p>}
        {claims.length > 0 ? (
          <>
            <p className="mb-3 text-muted">Open a line to see the words behind it.</p>
            <EvidenceList items={claims} />
          </>
        ) : (
          <p className="max-w-[68ch]">{overallAnalysis}</p>
        )}
      </Section>

      {result.sourcesFound.length > 0 && (
        <Section title="Outlet by outlet">
          {result.sourcesFound.map((report) => (
            <OutletReport key={report.sourceName} report={report} />
          ))}
        </Section>
      )}

      <AiNote />
    </Page>
  );
}

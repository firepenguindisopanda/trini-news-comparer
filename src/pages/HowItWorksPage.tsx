import Page from "../components/Page";

const STEPS = [
  { title: "Find", text: "We search the headlines we collected from each outlet over the last two days." },
  { title: "Read", text: "We read up to three articles per outlet, only where its rules allow." },
  { title: "Compare", text: "AI describes what was reported and must quote each outlet it names." },
  { title: "Check", text: "Code confirms each quote is real. A second AI looks for claims the articles don't support, and we label those “AI wording”." },
];

// Keep in step with docs/SOURCES.md.
const SOURCES = [
  { name: "Trinidad Express", use: "Headlines only", note: "Its articles are marked premium and it blocks AI crawlers" },
  { name: "Trinidad Guardian", use: "Full articles", note: "Owned by Guardian Media, like CNC3" },
  { name: "CNC3 News", use: "Full articles", note: "From its own news feed" },
  { name: "TTT News", use: "Full articles", note: "State-owned broadcaster" },
  { name: "TV6 News", use: "Headlines only", note: "Video reports. Shares an owner with the Express" },
  { name: "Wired868", use: "What its feed includes", note: "Independent" },
  { name: "Newsday", use: "Headlines only", note: "Closed in January 2026, and its site may not load" },
];

const LIMITS = [
  "“AI wording” marks a statement or job title we couldn't find support for in the articles we read. The checks can miss things, so wording without the label can still be wrong.",
  "“Not in the articles we read” never means an outlet ignored something. It may have covered it elsewhere. We say it only when we read its articles in full, they came out late enough, and a separate check found nothing.",
  "A quote can be real and still be a loose fit for the statement above it.",
  "Descriptions of a single outlet's coverage don't get the second check.",
  "We can only run a set number of new comparisons each day, shared by everyone. After that you can still read headlines and open finished comparisons. New ones start again at midnight, Trinidad time.",
  "This doesn't replace the original reporting. We show short quotes and link to the articles, which belong to their publishers.",
];

const PRIVACY = [
  "Your topic and the text of matching articles are sent to AI models hosted by NVIDIA. When diagnostics are on, they are also recorded in LangSmith.",
  "Our server logs each topic and keeps its comparison for 30 days. Anyone with the link can open it, and someone who searches the same topic within a day may be shown it. Don't put private details in a search.",
  "Your list of comparisons stays in this browser. We don't use cookies, analytics or tracking scripts.",
];

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="mt-11">
      <h2 className="mb-3 text-[26px] font-bold tracking-tight">{title}</h2>
      <ul className="max-w-[68ch] list-disc space-y-1.5 pl-5">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

export default function HowItWorksPage() {
  return (
    <Page
      title="How it works"
      intro="Every statement comes with the words it's based on. We don't score outlets or tell you who is right."
    >
      <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(({ title, text }) => (
          <li key={title} className="border-t-4 border-ink pt-3">
            <h2 className="text-[22px] font-bold">{title}</h2>
            <p>{text}</p>
          </li>
        ))}
      </ol>

      <section className="mt-11">
        <h2 id="sources" className="mb-3 text-[26px] font-bold tracking-tight">
          What we read from each outlet
        </h2>
        <div role="region" aria-labelledby="sources" tabIndex={0} className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left">
            <thead>
              <tr>
                <th scope="col" className="py-2 pr-4">Outlet</th>
                <th scope="col" className="py-2 pr-4">What we use</th>
                <th scope="col" className="py-2">Good to know</th>
              </tr>
            </thead>
            <tbody>
              {SOURCES.map(({ name, use, note }) => (
                <tr key={name} className="border-t border-line align-top">
                  <th scope="row" className="py-3 pr-4 font-semibold">{name}</th>
                  <td className="py-3 pr-4">{use}</td>
                  <td className="py-3 text-muted">{note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <List title="What it can get wrong" items={LIMITS} />
      <List title="Your privacy" items={PRIVACY} />
    </Page>
  );
}

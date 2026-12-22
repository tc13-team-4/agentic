import "./evidence.css";
import { Field, Input } from "@doxa/ui";
import Link from "next/link";
import { askEvidence } from "./evidence-actions";
import { SearchButton } from "./evidence-button";
import { Answer, kindLabels } from "./evidence-results";
import { searchEvidence, type Filters } from "./evidence-search";
import { HiddenState } from "./hidden-state";
import { stage, statusLabels } from "./labels";
import { evidenceOf, href, kinds, type ReviewState } from "./state";

type To = (change: Partial<ReviewState>) => string;

const problems: Record<number, string> = {
  400: "Shorten the question to 500 characters or fewer.",
  403: "Your role cannot search CVs.",
  404: "There is nothing you can search here.",
};

const isStatus = (status?: string): status is keyof typeof statusLabels =>
  !!status && status in statusLabels;

/** The filters in the URL. One open application needs no stage or version. */
function filtersOf(state: ReviewState, application?: string): Filters {
  return {
    keywords: (state.kw ?? "")
      .split(",")
      .map((k) => k.trim())
      .filter((k) => k && k.length <= 40)
      .slice(0, 6),
    kinds: state.kind ?? [],
    together: state.same ?? false,
    status: !application && isStatus(state.status) ? state.status : null,
    version: application ? null : (state.version ?? null),
  };
}

function Question({
  campaign,
  state,
  application,
}: {
  campaign: string;
  state: ReviewState;
  application?: string;
}) {
  const kept: ReviewState = {
    ...state,
    ask: undefined,
    kw: undefined,
    kind: undefined,
    same: undefined,
    in: undefined,
    page: undefined,
    doc: undefined,
    cite: undefined,
  };
  return (
    <form
      className="evidence-form"
      aria-label="Search CV evidence"
      action={askEvidence.bind(null, campaign)}
    >
      <HiddenState state={kept} />
      <Field id="ask" label="Ask the CVs">
        <Input
          id="ask"
          name="ask"
          type="search"
          maxLength={500}
          required
          placeholder="Who has professional Python work in banking?"
          defaultValue={state.ask}
        />
      </Field>
      {application && (
        <Field id="in" label="Search in">
          <select id="in" name="in" defaultValue={state.in ?? "campaign"}>
            <option value="campaign">This campaign</option>
            <option value="application">This application only</option>
          </select>
        </Field>
      )}
      <SearchButton />
    </form>
  );
}

/** What was read from the question. Every part can be changed or removed. */
function QuestionFilters({
  state,
  filters,
  to,
}: {
  state: ReviewState;
  filters: Filters;
  to: To;
}) {
  const kept: ReviewState = {
    ...state,
    kw: undefined,
    kind: undefined,
    same: undefined,
    cite: undefined,
  };
  return (
    <form className="evidence-filters" aria-label="Search filters">
      <HiddenState state={kept} />
      <Field id="kw" label="Keywords, separated by commas">
        <Input id="kw" name="kw" maxLength={260} defaultValue={state.kw} />
      </Field>
      <fieldset>
        <legend>Found in</legend>
        {kinds.map((kind) => (
          <label key={kind}>
            <input
              type="checkbox"
              name="kind"
              value={kind}
              defaultChecked={state.kind?.includes(kind)}
            />
            {kindLabels[kind]}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Keywords used</legend>
        <label>
          <input
            type="checkbox"
            name="same"
            value="true"
            defaultChecked={state.same}
          />
          In the same job or project
        </label>
      </fieldset>
      {(filters.status || filters.version) && (
        <ul aria-label="Applications searched">
          {filters.status && (
            <li>
              Stage: {stage(filters.status)}
              <Link
                className="audit-link"
                aria-label="Remove the stage filter"
                href={to({ status: undefined, page: undefined })}
              >
                Remove
              </Link>
            </li>
          )}
          {filters.version && (
            <li>
              Profile version: V{filters.version}
              <Link
                className="audit-link"
                aria-label="Remove the version filter"
                href={to({ version: undefined, page: undefined })}
              >
                Remove
              </Link>
            </li>
          )}
        </ul>
      )}
      <div className="evidence-buttons">
        <button className="evidence-apply">Apply filters</button>
        <Link
          className="audit-link"
          href={to({
            kw: undefined,
            kind: undefined,
            same: undefined,
            status: undefined,
            version: undefined,
            page: undefined,
            cite: undefined,
          })}
        >
          Clear filters
        </Link>
      </div>
    </form>
  );
}

export async function EvidenceSearch({
  campaign,
  state,
  to,
  application,
}: {
  campaign: string;
  state: ReviewState;
  to: To;
  /** The open application, which can be searched alone. */
  application?: string;
}) {
  const alone = state.in === "application" ? application : undefined;
  const filters = filtersOf(state, alone);
  const outcome = state.ask
    ? await searchEvidence(campaign, state.ask, filters, alone)
    : null;
  return (
    <section className="evidence" aria-label="CV evidence">
      <h2>CV evidence</h2>
      <Question
        key={state.ask}
        campaign={campaign}
        state={state}
        application={application}
      />
      {state.ask && (
        <QuestionFilters
          key={href(evidenceOf(state))}
          state={state}
          filters={filters}
          to={to}
        />
      )}
      {outcome &&
        ("status" in outcome ? (
          <div role="alert" className="evidence-problem">
            {problems[outcome.status] ??
              "Search is unavailable. Try again later."}
          </div>
        ) : (
          <Answer evidence={outcome.evidence} kinds={filters.kinds} to={to} />
        ))}
    </section>
  );
}

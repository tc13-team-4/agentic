import { z } from "zod";
import {
  criterionSchema,
  categories,
  type Category,
  categoryOf,
  key,
  uncovered,
  type StaffingRequest,
} from "./schema";

export const topics = {
  jobTitle: "Job title",
  department: "Department",
  justification: "Hiring justification",
  targetDate: "Target date",
  vacancies: "Vacancies",
  responsibilities: "Responsibilities",
  essential: "Essential skills",
  preferred: "Preferred skills",
  trainable: "Trainable skills",
  criteria: "Evaluation grid",
} satisfies Record<keyof StaffingRequest, string>;
export type Topic = keyof typeof topics;
const text = z.string().trim().min(1).max(1500);
export const proposalSchema = z.discriminatedUnion("field", [
  z.object({
    field: z.enum([
      "jobTitle",
      "department",
      "justification",
      "responsibilities",
      "essential",
      "preferred",
      "trainable",
    ]),
    value: text,
  }),
  z.object({ field: z.literal("targetDate"), value: z.iso.date() }),
  z.object({
    field: z.literal("vacancies"),
    value: z.object({ location: text, count: z.string().regex(/^[1-9]\d*$/) }),
  }),
  z.object({
    field: z.literal("criteria"),
    value: criterionSchema.extend({ anchors: z.array(text).length(5) }),
  }),
]);
export type Proposal = z.infer<typeof proposalSchema>;
export const replySchema = z.object({
  message: text,
  proposals: z.array(proposalSchema).max(12),
});
export type Reply = z.infer<typeof replySchema>;
export type Turn = { role: "assistant" | "user"; content: string };

function skillField(field: Topic): field is Category {
  return categories.some((category) => category === field);
}
export function proposalTarget(p: Proposal) {
  if (p.field === "vacancies") return "site:" + key(p.value.location);
  if (p.field === "criteria")
    return "criterion:" + key(p.value.skill) + "|" + key(p.value.criterion);
  if (skillField(p.field)) return "skill:" + key(p.value);
  if (p.field === "responsibilities") return "duty:" + key(p.value);
  return p.field;
}
export function describe(p: Proposal) {
  if (p.field === "vacancies") return p.value.location + " × " + p.value.count;
  if (p.field === "criteria")
    return p.value.skill + " · " + p.value.criterion + " · " + p.value.method;
  return p.value;
}
export function previous(r: StaffingRequest, p: Proposal) {
  if (p.field === "vacancies")
    return r.vacancies.find((v) => key(v.location) === key(p.value.location))
      ?.count;
  if (p.field === "criteria")
    return r.criteria.find(
      (c) =>
        key(c.skill) === key(p.value.skill) &&
        key(c.criterion) === key(p.value.criterion),
    )?.criterion;
  if (p.field === "responsibilities")
    return r.responsibilities.find((item) => key(item) === key(p.value));
  if (skillField(p.field)) return categoryOf(r, p.value);
  return r[p.field];
}
export function conflict(
  r: StaffingRequest,
  base: StaffingRequest,
  p: Proposal,
) {
  if (
    JSON.stringify(base[p.field]) !== JSON.stringify(r[p.field]) ||
    previous(r, p) !== previous(base, p)
  )
    return "This field changed since the suggestion. Please ask again.";
  if (p.field === "criteria") {
    const category = categoryOf(r, p.value.skill);
    if (!category || category === "trainable")
      return "Confirm an essential or preferred skill first.";
    if (previous(r, p))
      return "Already in the grid. Edit the existing criterion.";
  }
  if (p.field === "responsibilities" && previous(r, p))
    return "Already listed.";
  if (skillField(p.field) && previous(r, p) === p.field)
    return "Already listed.";
  return null;
}

export function applyProposal(
  r: StaffingRequest,
  p: Proposal,
): StaffingRequest {
  const field = p.field;
  if (field === "criteria") return { ...r, criteria: [...r.criteria, p.value] };
  if (field === "vacancies") {
    const rows = r.vacancies.slice();
    const match = rows.findIndex(
      (row) => key(row.location) === key(p.value.location),
    );
    if (match >= 0) rows[match] = p.value;
    else if (
      rows.length === 1 &&
      !rows[0].location.trim() &&
      rows[0].count === "1"
    )
      rows[0] = p.value;
    else rows.push(p.value);
    return { ...r, vacancies: rows };
  }
  if (field === "responsibilities")
    return { ...r, responsibilities: [...r.responsibilities, p.value] };
  if (skillField(field)) {
    const from = categoryOf(r, p.value);
    const next = { ...r };
    if (from) next[from] = r[from].filter((s) => key(s) !== key(p.value));
    next[field] = [...next[field], p.value];
    return next;
  }
  return { ...r, [field]: p.value };
}

/** What the manager stated to the workspace assistant. Empty means not stated. */
export type Facts = Omit<StaffingRequest, "criteria">;

/** Fills untouched fields. `kept` lists where the manager's own entry stays. */
export function fillStated(
  r: StaffingRequest,
  blank: StaffingRequest,
  facts: Facts,
) {
  const next = { ...r };
  const kept: Proposal[] = [];
  for (const field of [
    "jobTitle",
    "department",
    "justification",
    "targetDate",
  ] as const) {
    const value = facts[field];
    if (!value || key(value) === key(r[field])) continue;
    if (key(r[field]) === key(blank[field])) next[field] = value;
    else kept.push({ field, value });
  }
  const [row] = r.vacancies;
  // One row that the facts complete, such as a count whose location came later.
  const open =
    r.vacancies.length === 1 &&
    facts.vacancies.some(
      ({ location, count }) =>
        (!row.location.trim() || key(row.location) === key(location)) &&
        (!row.count ||
          row.count === count ||
          (!row.location.trim() && row.count === "1")),
    );
  if (open) next.vacancies = facts.vacancies;
  else
    for (const value of facts.vacancies)
      if (value.location && value.count) {
        const p: Proposal = { field: "vacancies", value };
        if (previous(r, p) !== value.count) kept.push(p);
      }
  for (const field of ["responsibilities", ...categories] as const)
    for (const value of facts[field]) {
      const current = previous(r, { field, value });
      if (current && (field === "responsibilities" || current === field))
        continue;
      if (!current && !r[field].length) next[field] = [...next[field], value];
      else kept.push({ field, value });
    }
  return { next, kept };
}

export function focusSkill(r: StaffingRequest) {
  return uncovered(r)[0] ?? r.essential[0] ?? r.preferred[0];
}
export function promptFor(
  topic: Topic,
  r: StaffingRequest,
  skill = focusSkill(r),
) {
  return {
    jobTitle: "What role are you hiring for? Start with a working job title.",
    department: "Which department will own this role?",
    justification:
      "What changed in your team, and why do you need to hire now?",
    targetDate:
      "When should the new hire start? Use an exact date (YYYY-MM-DD).",
    vacancies:
      "Where will the team work? Give each location and count, like Oran 2, Tlemcen 1.",
    responsibilities:
      "What should this person deliver in their first three months? Describe one observable outcome.",
    essential:
      "Which skills are necessary from the first day? Separate them with commas.",
    preferred:
      "Which skills would help without disqualifying an otherwise strong applicant?",
    trainable:
      "Which skills could a new hire learn with coaching in the first few weeks?",
    criteria: skill
      ? `How would someone demonstrate ${skill} on the job? Describe one task, or ask for an example.`
      : "Which skill should we evaluate? Add an essential or preferred skill first.",
  }[topic];
}

export function exampleFor(
  topic: Topic,
  r: StaffingRequest,
  skill = focusSkill(r) ?? "a required skill",
) {
  const technical = /engineer|developer|software/i.test(r.jobTitle);
  return {
    jobTitle: "Account Manager",
    department: "Sales",
    justification: "Two new contracts need dedicated account coverage.",
    targetDate: "2027-04-01",
    vacancies: "Oran 2, Tlemcen 1",
    responsibilities: technical
      ? "Diagnose and resolve slow responses during peak traffic."
      : "Lead quarterly reviews and coordinate contract renewals.",
    essential: technical ? "Troubleshooting, API design" : "French, English",
    preferred: technical ? "Cloud deployment" : "Negotiation",
    trainable: technical ? "Internal deployment tools" : "CRM experience",
    criteria: /french|english|arabic/i.test(skill)
      ? `Explain a contract and answer a client’s questions in ${skill}.`
      : `Use ${skill} to resolve a realistic work problem and explain the reasoning.`,
  }[topic];
}

export function localReply(
  field: Topic,
  answer: string,
  r: StaffingRequest,
  skill = focusSkill(r),
): Reply {
  const proposals: Proposal[] = [];
  const parts = answer
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (field === "criteria") {
    if (!skill)
      return {
        message:
          "Add an essential or preferred skill before creating a criterion.",
        proposals,
      };
    proposals.push({
      field,
      value: {
        skill,
        criterion: answer,
        method: /French|English|Arabic|Negotiation/i.test(skill)
          ? "Role-play"
          : "Work sample",
        anchors: /^(French|English|Arabic)$/i.test(skill)
          ? [
              `Cannot convey the key information in ${skill}.`,
              "Conveys isolated points with frequent prompting or misunderstandings.",
              "Communicates the main points clearly and answers routine questions.",
              "Adapts the explanation to the listener and clarifies an unexpected question.",
              "Handles nuance and sensitive objections precisely, then verifies shared understanding.",
            ]
          : [
              `Cannot demonstrate ${skill} in the task, even with guidance.`,
              "Completes part of the task with repeated prompts. Key errors remain.",
              "Completes the core task independently and explains the main choices.",
              "Handles a follow-up complication accurately and adapts the approach.",
              "Anticipates exceptions, checks the outcome and explains trade-offs clearly.",
            ],
      },
    });
  } else if (field === "vacancies") {
    const sites = new Set<string>();
    for (const part of parts) {
      const match = /^(.+?)\s+(\d+)$/.exec(part);
      if (!match || !Number(match[2]))
        return {
          message:
            "Include a positive count after each location, for example Oran 2, Tlemcen 1.",
          proposals: [],
        };
      if (sites.has(key(match[1])))
        return {
          message: "Choose one count per location and send the list again.",
          proposals: [],
        };
      sites.add(key(match[1]));
      proposals.push({
        field,
        value: { location: match[1], count: match[2].replace(/^0+/, "") },
      });
    }
  } else if (field === "targetDate") {
    if (!z.iso.date().safeParse(answer).success)
      return {
        message: "Which exact date do you mean? Use YYYY-MM-DD.",
        proposals,
      };
    proposals.push({ field, value: answer });
  } else if (skillField(field)) {
    for (const value of parts) proposals.push({ field, value });
  } else proposals.push({ field, value: answer });
  return {
    message: "Check these suggestions before applying them.",
    proposals,
  };
}

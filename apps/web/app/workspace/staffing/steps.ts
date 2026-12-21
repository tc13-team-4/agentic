import { Requirements } from "./requirements";
import { HiringNeed } from "./details";
import { Grid } from "./grid";
import { type StaffingRequest, requestSchema, gridGaps } from "./schema";

export const steps = [
  {
    id: "need",
    title: "Hiring need",
    Content: HiringNeed,
    fields: [
      "jobTitle",
      "department",
      "justification",
      "targetDate",
      "vacancies",
    ],
  },
  {
    id: "requirements",
    title: "Requirements",
    Content: Requirements,
    fields: ["responsibilities", "essential", "preferred", "trainable"],
  },
  { id: "grid", title: "Evaluation grid", Content: Grid, fields: ["criteria"] },
] satisfies {
  id: "need" | "requirements" | "grid";
  title: string;
  Content: React.ComponentType;
  fields: (keyof StaffingRequest)[];
}[];

export function checklist(request: StaffingRequest) {
  const result = requestSchema.safeParse(request);
  const issues = result.error?.issues ?? [];
  const grid = gridGaps(request);
  return steps.map(({ fields, id }) => {
    const errors = issues.filter((issue) =>
      fields.some((field) => field === issue.path[0]),
    );
    const pending = fields.filter((field) =>
      field === "criteria"
        ? grid.length > 0
        : errors.some((issue) => issue.path[0] === field),
    );
    const messages =
      id === "grid"
        ? grid
        : errors.map((issue) =>
            issue.path[0] === "justification"
              ? "Hiring justification is missing."
              : issue.message,
          );
    return { pending, messages };
  });
}

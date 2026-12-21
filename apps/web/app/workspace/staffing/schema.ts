import { z } from "zod";

export const emptyLocation = { location: "", count: "1" };
const count = z
  .string()
  .regex(/^0*[1-9]\d*$/, "Enter a whole number of 1 or more.")
  .refine((value) => !/^0*[1-9]\d{6}/.test(value), "Enter 999,999 or fewer.")
  .transform((value) => value.replace(/^0+/, ""));
const vacancies = z
  .array(
    z.object({
      location: z.string().trim().min(1, "Enter a location."),
      count,
    }),
  )
  .min(1)
  .superRefine((rows, ctx) => {
    const seen = new Set<string>();
    rows.forEach(({ location }, index) => {
      const key = location.normalize().toLowerCase().replace(/\s+/g, " ");
      if (key && seen.has(key))
        ctx.addIssue({
          code: "custom",
          path: [index, "location"],
          message: "This location is already listed.",
        });
      seen.add(key);
    });
  });

export function vacancyTotal(rows: StaffingRequest["vacancies"]) {
  if (rows.some((row) => !count.safeParse(row.count).success)) return null;
  return rows
    .reduce((total, row) => total + BigInt(row.count), BigInt(0))
    .toString();
}

export const methods = [
  "Interview",
  "Role-play",
  "Case study",
  "Work sample",
  "Technical test",
] as const;
// The server applies the same rule in Algiers time.
const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Algiers" });
export const criterionSchema = z.object({
  skill: z.string().trim().min(1),
  criterion: z.string().trim().min(1),
  method: z.enum(methods),
  anchors: z.array(z.string().trim()).length(5),
});
export type Criterion = z.infer<typeof criterionSchema>;
export const requestSchema = z.object({
  criteria: z.array(criterionSchema),
  vacancies,
  responsibilities: z
    .array(z.string().trim().min(1, "Describe the responsibilities."))
    .min(1, "Describe the responsibilities."),
  essential: z
    .array(z.string().trim().min(1))
    .min(1, "Enter the skills needed on day one."),
  preferred: z.array(z.string().trim().min(1)),
  trainable: z.array(z.string().trim().min(1)),
  jobTitle: z.string().trim().min(1, "Enter a job title."),
  department: z.string().trim().min(1, "Enter a department."),
  justification: z.string().trim().min(1, "Explain why you need to hire."),
  targetDate: z.iso
    .date("Choose a target date.")
    .refine((date) => date >= today(), "Choose today or a later date."),
});
export type StaffingRequest = z.infer<typeof requestSchema>;

export const categories = ["essential", "preferred", "trainable"] as const;
export type Category = (typeof categories)[number];
export const key = (text: string) =>
  text.trim().normalize().toLowerCase().replace(/\s+/g, " ");
export function categoryOf(r: StaffingRequest, skill: string) {
  return categories.find((category) =>
    r[category].some((item) => key(item) === key(skill)),
  );
}

export function uncovered(r: StaffingRequest) {
  return r.essential.filter(
    (skill) => !r.criteria.some((c) => key(c.skill) === key(skill)),
  );
}
export function gridGaps(r: StaffingRequest) {
  const issues = uncovered(r).map(
    (skill) => "Add a criterion for " + skill + ".",
  );
  if (!r.essential.length)
    issues.push("Add essential skills to start the grid.");
  for (const c of r.criteria) {
    const category = categoryOf(r, c.skill);
    if (!category)
      issues.push(c.skill + " was removed. Relink its criterion or remove it.");
    if (category === "trainable")
      issues.push(
        c.skill +
          " is trainable. Relink its criterion or change the skill category.",
      );
    if (c.anchors.some((a) => !a.trim()))
      issues.push("Complete scoring guidance for " + c.criterion + ".");
    else if (new Set(c.anchors.map(key)).size !== c.anchors.length)
      issues.push(
        "Use a distinct description for each score on “" + c.criterion + "”.",
      );
  }
  return issues;
}

export function skillHints(r: StaffingRequest) {
  const duties = r.responsibilities.join(" ");
  const skills = categories.flatMap((c) => r[c]).join(" ");
  return ["English", "French", "Arabic", "CRM", "SQL", "Excel", "Python"]
    .filter((skill) => {
      const mention = new RegExp("\\b" + skill + "\\b", "i");
      return mention.test(duties) && !mention.test(skills);
    })
    .map(
      (skill) =>
        skill +
        " appears in the responsibilities. Should it be essential, preferred or trainable?",
    );
}

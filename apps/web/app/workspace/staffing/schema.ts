import { z } from "zod";

export const emptyLocation = { location: "", count: "1" };
const count = z
  .string()
  .regex(/^0*[1-9]\d*$/, "Enter a whole number of 1 or more.")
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

export const requestSchema = z.object({
  vacancies,
  responsibilities: z.string().trim().min(1, "Describe the responsibilities."),
  essential: z.string().trim().min(1, "Enter the skills needed on day one."),
  preferred: z.string().trim(),
  trainable: z.string().trim(),
  jobTitle: z.string().trim().min(1, "Enter a job title."),
  department: z.string().trim().min(1, "Enter a department."),
  justification: z.string().trim().min(1, "Explain why you need to hire."),
  targetDate: z.iso.date("Choose a target date."),
});
export type StaffingRequest = z.infer<typeof requestSchema>;

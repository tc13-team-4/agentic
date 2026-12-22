import { expect, type Page } from "@playwright/test";

const api = "http://127.0.0.1:8080/v1/";
export async function call(
  page: Page,
  method: string,
  path: string,
  data?: unknown,
) {
  const session = (await page.context().cookies()).find(
    (c) => c.name === "doxa-session",
  )!;
  return page.request.fetch(api + path, {
    method,
    data,
    headers: { Authorization: "Bearer " + session.value },
  });
}

export const criterion = (
  skill: string,
  text = "Explain a renewal in " + skill,
) => ({
  skill,
  criterion: text,
  method: "Interview",
  anchors: ["None", "Partial", "Clear", "Detailed", "Persuasive"],
});

/** Prepares the posting and rubric through the API and returns the request ID. */
export async function preparedLaunch(
  title: string,
  manager: Page,
  hr: Page,
  recruiter: Page,
  skills = ["French"],
  rubric = skills.map((skill) => criterion(skill)),
) {
  const id = crypto.randomUUID();
  const path = "staffing-requests/" + id;
  const steps: [Page, string, string, unknown][] = [
    [
      manager,
      "PUT",
      "",
      {
        version: 0,
        content: {
          jobTitle: title,
          department: "Sales",
          justification: "Two new contracts",
          targetDate: "2099-04-01",
          vacancies: [{ location: "Oran", count: "2" }],
          responsibilities: ["Manage accounts"],
          essential: skills,
          preferred: [],
          trainable: [],
          criteria: [],
        },
      },
    ],
    [manager, "POST", "/submit", { version: 1 }],
    [
      hr,
      "POST",
      "/review",
      { revision: 1, action: "approve", message: "Budget confirmed" },
    ],
    [
      recruiter,
      "PUT",
      "/preparation",
      {
        version: 0,
        submit: true,
        posting: {
          title,
          description: "Support customers in western Algeria.",
          responsibilities: ["Manage accounts"],
          essential: skills,
          preferred: [],
          terms: "Permanent",
          documents: ["Resume"],
          instructions: "Apply through the Sales department.",
          channels: [
            { channel: "Internal", reason: "Known colleagues" },
            { channel: "Job boards", reason: "Experienced applicants" },
          ],
          notes: "",
        },
      },
    ],
    [manager, "PUT", "/preparation", { version: 0, submit: true, rubric }],
  ];
  for (const [page, method, suffix, body] of steps)
    expect((await call(page, method, path + suffix, body)).status()).toBe(200);
  return id;
}

import pg from "pg";
import { readFile } from "node:fs/promises";

const {
  DATABASE_URL,
  DEMO_MODE,
  DEMO_PASSWORD,
  SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: key,
} = process.env;
if (
  DEMO_MODE !== "true" ||
  !DATABASE_URL ||
  !SUPABASE_URL ||
  !key ||
  !DEMO_PASSWORD ||
  DEMO_PASSWORD.length < 16
) {
  throw Error(
    "Provide demo credentials, including a password of at least 16 characters, in .env and enable DEMO_MODE.",
  );
}

const users = {
  manager: "Nassim",
  hr: "Samira",
  recruiter: "Inès",
  coordinator: "Amine",
  assessor: "Mehdi",
  candidate: "Sarah",
};
const db = new pg.Client({ connectionString: DATABASE_URL });
await db.connect();
try {
  await db.query(
    await readFile(new URL("../supabase/seed.sql", import.meta.url), "utf8"),
  );
  for (const [role, name] of Object.entries(users)) {
    const email = role + "@demo.doxa.test";
    const { rows } = await db.query(
      "select u.id, a.role, u.raw_app_meta_data->>'doxa_demo' as demo from auth.users u left join doxa.accounts a on a.id=u.id where u.email=$1",
      [email],
    );
    let id = rows[0]?.id;
    if (
      id &&
      (rows[0].demo !== "true" || (rows[0].role && rows[0].role !== role))
    )
      throw Error(
        "Refusing to overwrite a non-demo account or change its role.",
      );
    const response = await fetch(
      SUPABASE_URL + "/auth/v1/admin/users" + (id ? "/" + id : ""),
      {
        method: id ? "PUT" : "POST",
        headers: {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email,
          password: DEMO_PASSWORD,
          email_confirm: true,
          app_metadata: { doxa_demo: true },
        }),
      },
    );
    if (!response.ok)
      throw Error(
        `Cannot seed ${role} (Auth returned ${response.status}). Check project, keys and password policy.`,
      );
    id = (await response.json()).id;
    await db.query(
      `insert into doxa.accounts(id,display_name,role,department_id)
      values ($1,$2,$3,(select id from doxa.departments where name=$4)) on conflict(id) do nothing`,
      [id, name, role, role === "manager" ? "Sales" : null],
    );
  }
  await db.query(
    await readFile(
      new URL("../supabase/seed-audit.sql", import.meta.url),
      "utf8",
    ),
  );
  console.log("Six demo accounts ready.");
} finally {
  await db.end();
}

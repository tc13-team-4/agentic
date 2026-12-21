import { connection } from "../../../../session";

const id = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Passes one document through from Axum, which checks access on every request.
 * A denial returns only its status, so a saved link reveals nothing.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ application: string; document: string }> },
) {
  const session = await connection();
  if (!session) return new Response(null, { status: 401 });
  const { application, document } = await params;
  if (!id.test(application) || !id.test(document))
    return new Response(null, { status: 404 });
  let response: Response;
  try {
    response = await fetch(
      `http://127.0.0.1:8080/v1/applications/${application}/documents/${document}`,
      { headers: session.headers, cache: "no-store" },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
  if (!response.ok) {
    // Denials carry no body. Drain it rather than cancel the stream.
    await response.arrayBuffer().catch(() => undefined);
    return new Response(null, {
      status: response.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  // Browsers refuse to render a PDF in a sandboxed document, so the campaign
  // viewer could not show it. Framing is limited to this site instead.
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "frame-ancestors 'self'",
    "X-Frame-Options": "SAMEORIGIN",
  });
  for (const name of ["Content-Type", "Content-Disposition"]) {
    const value = response.headers.get(name);
    if (value) headers.set(name, value);
  }
  return new Response(response.body, { headers });
}

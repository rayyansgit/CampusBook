// Sends queued emails (FR-NOT-06). Called every minute by pg_cron; see docs/SETUP.md, "Email".
// Secrets (supabase secrets set ...): CRON_SECRET, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import nodemailer from "npm:nodemailer@6.9.15";

interface Message {
  id: number; email: string; full_name: string | null; subject: string; body: string; link: string | null; site_url: string;
}

const need = (name: string): string => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing secret ${name}`);
  return v;
};

export const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function render(m: Message): { text: string; html: string } {
  const url = m.link ? m.site_url.replace(/\/$/, "") + m.link : null;
  const hello = m.full_name ? `Hello ${m.full_name},` : "Hello,";
  const text = [hello, "", m.body, ...(url ? ["", `Open in CampusBook: ${url}`] : []), "", "IBA CampusBook"].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111827">
<p>${escapeHtml(hello)}</p>
<p>${escapeHtml(m.body).replace(/\n/g, "<br>")}</p>
${url ? `<p><a href="${escapeHtml(url)}">Open in CampusBook</a></p>` : ""}
<p style="color:#4b5563">IBA CampusBook</p></div>`;
  return { text, html };
}

async function sameSecret(given: string, expected: string): Promise<boolean> {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0;
}

export async function handler(req: Request): Promise<Response> {
  try {
    if (!(await sameSecret(req.headers.get("x-cron-secret") ?? "", need("CRON_SECRET")))) {
      return new Response("Forbidden", { status: 403 });
    }
    const port = Number(Deno.env.get("SMTP_PORT") ?? 465);
    const user = Deno.env.get("SMTP_USER");
    const mail = nodemailer.createTransport({
      host: need("SMTP_HOST"), port, secure: port === 465,
      auth: user ? { user, pass: need("SMTP_PASS") } : undefined,
      connectionTimeout: 10_000, socketTimeout: 15_000,
    });
    const from = need("MAIL_FROM");
    const db = createClient(need("SUPABASE_URL"), need("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

    const { data, error } = await db.rpc("claim_notifications", { p_limit: 20 });
    if (error) throw new Error(error.message);
    let sent = 0;
    for (const m of (data ?? []) as Message[]) {
      let problem: string | null = null;
      try {
        await mail.sendMail({ from, to: m.email, subject: m.subject, ...render(m) });
        sent++;
      } catch (e) {
        problem = e instanceof Error ? e.message : String(e);
      }
      await db.rpc("finish_notification", { p_id: m.id, p_ok: problem === null, p_error: problem });
    }
    return Response.json({ claimed: data?.length ?? 0, sent });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "send-notifications failed" }, { status: 500 });
  }
}

if (import.meta.main) Deno.serve(handler);

// Supabase Edge Function: sends an e-mail for each new row in stack_inbox
// (client portal request or website contact form). Called by a Database Webhook on INSERT.
// Secrets to set in Supabase (Edge Functions > Secrets): RESEND_API_KEY, NOTIFY_TO (your address).
// Optional: NOTIFY_FROM (defaults to Resend's test sender, which can only mail the account owner).

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

Deno.serve(async (req) => {
  const key = Deno.env.get("RESEND_API_KEY");
  const to = Deno.env.get("NOTIFY_TO");
  if (!key || !to) return new Response("missing secrets", { status: 500 });
  const { record: m } = await req.json().catch(() => ({ record: null }));
  if (!m) return new Response("no record", { status: 400 });

  const isRequest = m.kind === "demande";
  const who = m.name || m.client_ref || m.email || "Quelqu'un";
  const subject = isRequest ? `Nouvelle demande de ${who} (portail client)` : `Nouveau message du site : ${who}`;
  const html = `<p><strong>${esc(subject)}</strong></p>
<p style="white-space:pre-wrap">${esc(String(m.message ?? ""))}</p>
${m.email ? `<p>E-mail : ${esc(m.email)}</p>` : ""}
<p><a href="https://tatavo85110.github.io/Stack/clients/demandes/">Ouvrir Stack</a></p>`;

  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("NOTIFY_FROM") || "Stack <onboarding@resend.dev>", to: [to], subject, html, ...(m.email ? { reply_to: m.email } : {}) }),
  });
  return new Response(await r.text(), { status: r.ok ? 200 : 502 });
});

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createRecord, deleteRecord, updateRecord } from "./actions";

const resources = [
  { table: "prompt_chains", title: "Prompt chains", mode: "read", key: "id" },
  { table: "prompt_chain_steps", title: "Prompt chain steps", mode: "read", key: "id" },
  { table: "prompt_chain_mix", title: "Prompt chain mix", mode: "weight", key: "chain_id" },
  { table: "terms", title: "Terms", mode: "crud", key: "id" },
  { table: "generation_requests", title: "Generation requests", mode: "read", key: "id" },
  { table: "ai_generation_examples", fallback: "generation_examples", title: "AI generation examples", mode: "crud", key: "id" },
  { table: "llm_models", title: "LLM models", mode: "crud", key: "id" },
  { table: "llm_providers", title: "LLM providers", mode: "crud", key: "id" },
  { table: "llm_responses", title: "LLM responses", mode: "read", key: "id" },
  { table: "allowed_signup_domains", title: "Allowed signup domains", mode: "crud", key: "id" },
  { table: "whitelisted_emails", fallback: "whitelisted_email_addresses", title: "Whitelisted email addresses", mode: "crud", key: "id" },
] as const;

type Resource = (typeof resources)[number];
type Row = Record<string, unknown>;
const recordKey = (row: Row, key: string) => row[key] === undefined ? "" : String(row[key]);
const rowIdentity = (row: Row, preferred: string) => {
  const key = [preferred, "id", "chain_id", "term", "domain", "email", "name"].find(candidate => row[candidate] !== undefined);
  return { key: key ?? "", value: key ? recordKey(row, key) : "" };
};

export default async function OperationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const { data: profile, error: profileError } = await supabase.from("profiles").select("is_superadmin").eq("id", user.id).maybeSingle();
  if (profileError || !profile?.is_superadmin) redirect("/?access=denied");

  // The Week 7 catalog tables are provisioned separately. Dynamic rows let this
  // page show their actual columns without assuming a particular schema version.
  const db = supabase as unknown as { from: (table: string) => { select: (columns: string) => { limit: (count: number) => Promise<{ data: Row[] | null; error: { message: string } | null }> } } };
  const results = await Promise.all(resources.map(async resource => {
    let selected: string = resource.table;
    let { data, error } = await db.from(selected).select("*").limit(100);
    if (error && "fallback" in resource) {
      selected = resource.fallback;
      ({ data, error } = await db.from(selected).select("*").limit(100));
    }
    return { resource: { ...resource, selected }, rows: data ?? [], error: error?.message };
  }));
  const failures = results.filter(result => result.error);

  return <main className="admin-shell">
    <aside className="sidebar">
      <a className="brand" href="/dashboard"><span className="brand-mark small">H<span>·</span></span><span>humor project<small>ADMIN STUDIO</small></span></a>
      <div className="side-label">WORKSPACE</div>
      <a className="side-link" href="/dashboard"><span>◫</span> Overview</a>
      <a className="side-link active" href="#operations"><span>⚙</span> Observability</a>
      <a className="side-link" href="/dashboard#media"><span>▧</span> AI media</a>
      <a className="side-link" href="/dashboard#people"><span>♙</span> Profiles</a>
      <a className="side-link" href="/dashboard#ratings"><span>↗</span> Ratings</a>
      <div className="sidebar-bottom"><div className="avatar">{(user.email ?? "A").slice(0, 1).toUpperCase()}</div><div className="person">{user.email}<small>Superadmin</small></div></div>
    </aside>
    <section className="main-area">
      <header className="topbar"><div><a className="crumb" href="/dashboard">Workspace</a><span className="slash">/</span><span>Observability</span></div><div className="live"><i/> ADMIN ONLY</div></header>
      <div className="content" id="operations">
        <div className="title-row"><div><p className="eyebrow">PROMPTS, MODELS &amp; REQUEST LOGS</p><h1>Observability</h1><p className="subhead">Inspect generation activity and manage the AI configuration catalog.</p></div><a className="outline-button" href="/dashboard">← Overview</a></div>
        {failures.length > 0 && <div className="error-box"><strong>Some catalog tables could not load.</strong><br/>{failures.map(item => `${item.resource.table}: ${item.error}`).join(" · ")}<br/>Confirm the Week 7 tables exist and run the latest <code>supabase/admin-panel.sql</code> migration.</div>}
        {results.map(({ resource, rows, error }) => <ResourcePanel key={resource.table} resource={resource} rows={rows} error={error}/ >)}
        <footer>HUMOR PROJECT ADMIN <span>•</span> PRIVATE DATABASE CONSOLE</footer>
      </div>
    </section>
  </main>;
}

function ResourcePanel({ resource, rows, error }: { resource: Resource & { selected: string }; rows: Row[]; error?: string }) {
  const canCreate = resource.mode === "crud";
  return <section className="panel ops-panel" id={resource.table}>
    <div className="panel-heading"><div><p className="eyebrow">{resource.mode === "read" ? "READ ONLY" : resource.mode === "weight" ? "WEIGHT CONTROL" : "MANAGE RECORDS"}</p><h2>{resource.title}<span className="count">{error ? "unavailable" : rows.length}</span></h2></div><span className="muted">Showing up to 100 records</span></div>
    {canCreate && <details className="json-editor"><summary>＋ Create record</summary><form action={createRecord}><input type="hidden" name="resource" value={resource.selected}/><label>Record JSON<textarea name="record" defaultValue={'{\n  "field": "value"\n}'} required spellCheck={false}/></label><p>Provide the writable columns as a JSON object. Omit generated ID and timestamp fields.</p><button className="solid-button">Create record</button></form></details>}
    <div className="table-wrap"><table className="ops-table"><thead><tr><th>RECORD</th><th>DATA</th>{resource.mode !== "read" && <th>ACTIONS</th>}</tr></thead><tbody>
      {!error && rows.map((row, index) => { const identity = rowIdentity(row, resource.key); return <tr key={identity.value || index}>
        <td className="mono">{identity.value || `row ${index + 1}`}</td>
        <td><details className="json-view"><summary>View {Object.keys(row).length} fields</summary><pre>{JSON.stringify(row, null, 2)}</pre></details></td>
        {resource.mode !== "read" && <td><div className="ops-actions">
          <details className="json-editor"><summary>{resource.mode === "weight" ? "Edit weight" : "Edit"}</summary><form action={updateRecord}><input type="hidden" name="resource" value={resource.selected}/><input type="hidden" name="key" value={identity.key}/><input type="hidden" name="keyValue" value={identity.value}/>{resource.mode === "weight" ? <label>Weight<input name="weight" type="number" min="0" step="any" defaultValue={String(row.weight ?? 0)}/></label> : <label>Record JSON<textarea name="record" defaultValue={JSON.stringify(row, null, 2)} required spellCheck={false}/></label>}<button className="small-button">Save changes</button></form></details>
          {resource.mode === "crud" && <form action={deleteRecord}><input type="hidden" name="resource" value={resource.selected}/><input type="hidden" name="key" value={identity.key}/><input type="hidden" name="keyValue" value={identity.value}/><button className="delete-button">Delete</button></form>}
        </div></td>}
      </tr>; })}
      {rows.length === 0 && <tr><td colSpan={resource.mode === "read" ? 2 : 3} className="empty">{error ? "This table is unavailable." : "No records found."}</td></tr>}
    </tbody></table></div>
  </section>;
}

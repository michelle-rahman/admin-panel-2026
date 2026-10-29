"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const access = {
  prompt_chains: { mode: "read", key: "id" },
  prompt_chain_steps: { mode: "read", key: "id" },
  prompt_chain_mix: { mode: "weight", key: "chain_id" },
  terms: { mode: "crud", key: "id" },
  generation_requests: { mode: "read", key: "id" },
  ai_generation_examples: { mode: "crud", key: "id" },
  generation_examples: { mode: "crud", key: "id" },
  llm_models: { mode: "crud", key: "id" },
  llm_providers: { mode: "crud", key: "id" },
  llm_responses: { mode: "read", key: "id" },
  allowed_signup_domains: { mode: "crud", key: "id" },
  whitelisted_emails: { mode: "crud", key: "id" },
  whitelisted_email_addresses: { mode: "crud", key: "id" },
} as const;

type TableName = keyof typeof access;
type RecordValue = Record<string, unknown>;
type DbError = { message: string } | null;
type DbResponse = { error: DbError };
type DynamicTable = {
  insert(record: RecordValue): Promise<DbResponse>;
  update(record: RecordValue): { eq(key: string, value: string): Promise<DbResponse> };
  delete(): { eq(key: string, value: string): Promise<DbResponse> };
};
type DynamicClient = { from(table: string): DynamicTable };

async function requireAdmin() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const { data: profile, error } = await supabase.from("profiles").select("is_superadmin").eq("id", user.id).maybeSingle();
  if (error || !profile?.is_superadmin) redirect("/?access=denied");
  return supabase as unknown as DynamicClient;
}

function recordKey(formData: FormData, table: TableName) {
  const key = String(formData.get("key") ?? access[table].key);
  if (!["id", "chain_id", "term", "domain", "email", "name"].includes(key)) throw new Error("Invalid record key.");
  const keyValue = String(formData.get("keyValue") ?? "");
  if (!keyValue) throw new Error("Missing record key value.");
  return { key, keyValue };
}

function getTable(value: FormDataEntryValue | null, operation: "read" | "weight" | "crud"): TableName {
  const table = String(value ?? "");
  if (!(table in access)) throw new Error("Unknown admin resource.");
  const name = table as TableName;
  if (access[name].mode !== operation) throw new Error("This operation is not allowed for that resource.");
  return name;
}

function parseRecord(value: FormDataEntryValue | null): RecordValue {
  let record: unknown;
  try { record = JSON.parse(String(value ?? "")); }
  catch { throw new Error("Enter a valid JSON object."); }
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new Error("The record must be a JSON object.");
  return record as RecordValue;
}

export async function createRecord(formData: FormData) {
  const supabase = await requireAdmin();
  const table = getTable(formData.get("resource"), "crud");
  const record = parseRecord(formData.get("record"));
  delete record.id;
  delete record.created_at;
  delete record.updated_at;
  if (!Object.keys(record).length) throw new Error("Enter at least one writable field.");
  const { error } = await supabase.from(table).insert(record);
  if (error) throw new Error(error.message);
  revalidatePath("/operations");
}

export async function updateRecord(formData: FormData) {
  const supabase = await requireAdmin();
  const rawTable = String(formData.get("resource") ?? "");
  const isWeight = rawTable === "prompt_chain_mix";
  const table = getTable(formData.get("resource"), isWeight ? "weight" : "crud");
  const { key, keyValue } = recordKey(formData, table);
  let update: RecordValue;
  if (isWeight) {
    const weight = Number(formData.get("weight"));
    if (!Number.isFinite(weight) || weight < 0) throw new Error("Weight must be a number greater than or equal to zero.");
    update = { weight };
  } else {
    update = parseRecord(formData.get("record"));
    delete update.id;
    delete update.created_at;
    delete update.updated_at;
    if (!Object.keys(update).length) throw new Error("Enter at least one writable field.");
  }
  const { error } = await supabase.from(table).update(update).eq(key, keyValue);
  if (error) throw new Error(error.message);
  revalidatePath("/operations");
}

export async function deleteRecord(formData: FormData) {
  const supabase = await requireAdmin();
  const table = getTable(formData.get("resource"), "crud");
  const { key, keyValue } = recordKey(formData, table);
  const { error } = await supabase.from(table).delete().eq(key, keyValue);
  if (error) throw new Error(error.message);
  revalidatePath("/operations");
}

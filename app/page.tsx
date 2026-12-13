import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signIn } from "./actions";

export default async function Home({ searchParams }: { searchParams: Promise<{ access?: string; auth?: string }> }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (user) {
    const { data } = await supabase.from("profiles").select("is_superadmin").eq("id", user.id).maybeSingle();
    if (data?.is_superadmin) redirect("/dashboard");
  }
  const query = await searchParams;
  return <main className="login-shell"><div className="login-card">
    <div className="brand-lockup"><div className="brand-mark" aria-hidden="true">n<span>·</span></div><span className="brand-name">non-human memes<small>ADMIN PANEL</small></span></div>
    <p className="eyebrow">PLATFORM OPERATIONS / ADMIN ONLY</p>
    <h1>Admin panel<br/><em>for non-human memes.</em></h1>
    <p className="intro">Review generated captions and images, manage accounts and prompt chains, and see who upvoted or downvoted each post.</p>
    <form action={signIn}><button className="google-button" type="submit"><span className="google-g">G</span> Continue with Google <span aria-hidden="true">↗</span></button></form>
    {query.access === "denied" && <p className="notice">This Google account does not have admin access yet. Grant the admin flag in Supabase, then sign in again.</p>}
    {query.auth === "error" && <p className="notice">Google sign-in did not complete. Check the Supabase OAuth redirect settings and try again.</p>}
    <p className="login-foot">PRIVATE PLATFORM ADMIN <span>•</span> SUPERADMIN ACCESS REQUIRED</p>
  </div></main>;
}

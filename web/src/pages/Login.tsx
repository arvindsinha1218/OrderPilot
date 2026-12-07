import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { MessageCircle } from "lucide-react";
import { auth, post } from "../lib/api";
import { ErrorText, Field } from "../components/ui";

export default function Login({ mode }: { mode: "login" | "register" }) {
  const nav = useNavigate();
  const [f, setF] = useState({ business: "", name: "", email: mode === "login" && import.meta.env.DEV ? "owner@orderpilot.dev" : "", password: mode === "login" && import.meta.env.DEV ? "Owner@12345" : "" });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const res = await post<{ token: string }>(mode === "login" ? "/auth/login" : "/auth/register", f);
      auth.set(res.token);
      nav("/");
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-emerald-700 p-10 text-white lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold"><MessageCircle /> OrderPilot</div>
        <div>
          <h1 className="text-3xl font-semibold leading-tight">WhatsApp orders to invoices and payments, without retyping into Excel.</h1>
          <ul className="mt-6 space-y-2 text-emerald-50">
            <li>• Reads customer orders from WhatsApp, in English or Hinglish</li>
            <li>• Matches items to your catalog and checks stock</li>
            <li>• Creates GST invoices and tracks dispatch and payments</li>
            <li>• Ask the AI assistant about your sales, on the dashboard or on WhatsApp</li>
          </ul>
        </div>
        <div className="text-sm text-emerald-200">For wholesalers, distributors and retailers.</div>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <h2 className="text-xl font-semibold text-slate-900">{mode === "login" ? "Sign in" : "Create your business account"}</h2>
          {mode === "register" && (
            <>
              <Field label="Business name"><input className="input" required value={f.business} onChange={set("business")} /></Field>
              <Field label="Your name"><input className="input" required value={f.name} onChange={set("name")} /></Field>
            </>
          )}
          <Field label="Email"><input className="input" type="email" required value={f.email} onChange={set("email")} /></Field>
          <Field label="Password" hint={mode === "register" ? "At least 8 characters" : undefined}><input className="input" type="password" required minLength={mode === "register" ? 8 : 1} value={f.password} onChange={set("password")} /></Field>
          <ErrorText error={err} />
          <button className="btn-primary w-full py-2" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
          <p className="text-center text-sm text-slate-500">
            {mode === "login" ? <>New here? <Link className="text-emerald-700 hover:underline" to="/signup">Create an account</Link></> : <>Have an account? <Link className="text-emerald-700 hover:underline" to="/login">Sign in</Link></>}
          </p>
          {mode === "login" && import.meta.env.DEV && <p className="text-center text-xs text-slate-400">Demo login is pre-filled (local seed data).</p>}
          <p className="text-center text-sm"><Link className="text-slate-500 hover:underline" to="/">← Back to home</Link></p>
        </form>
      </div>
    </div>
  );
}

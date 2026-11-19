"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("admin@zatca-pos.local");
  const [password, setPassword] = useState("Admin@123");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const result = await signIn("credentials", { email, password, redirect: false });
    setLoading(false);
    if (result?.error) {
      setError("بيانات الدخول غير صحيحة");
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-paper-grid bg-grid p-4">
      <form onSubmit={submit} className="w-full max-w-md border border-ink-900/20 bg-paper-50 shadow-sheet">
        <div className="bg-ink-950 px-6 py-5 text-paper-50">
          <div className="mb-4 flex items-center justify-between border-b border-ink-800 pb-3">
            <span className="font-mono text-[9px] tracking-widest text-ink-400">SECURE ACCESS / ZATCA</span>
            <span className="h-1.5 w-1.5 bg-brass-400 shadow-[0_0_8px_#c89937]" />
          </div>
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 place-items-center border border-brass-400 font-display text-2xl font-extrabold text-brass-300">م</div>
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight">مِعْيار</h1>
              <p className="micro !text-ink-400">المعيار السعودي للفوترة الإلكترونية</p>
            </div>
          </div>
        </div>

        <div className="space-y-5 p-6">
          <p className="rule-label">تسجيل الدخول / LOGIN</p>
          <div>
            <label className="label">البريد الإلكتروني</label>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <label className="label">كلمة المرور</label>
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>

          {error && <p className="border-r-2 border-rose-500 bg-rose-50 p-3 text-sm font-bold text-rose-700">{error}</p>}

          <button className="btn-primary w-full" disabled={loading}>
            {loading ? "جارٍ الدخول..." : "دخول"}
          </button>

          <p className="border-t border-ink-900/10 pt-4 text-center font-mono text-[10px] leading-relaxed text-ink-400">
            حسابات تجريبية: admin / accountant / cashier@zatca-pos.local — Admin@123
          </p>
        </div>
      </form>
    </main>
  );
}

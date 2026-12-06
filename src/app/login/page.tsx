"use client";

import { useState } from "react";

// Email + 4-digit PIN, same model as Shokudex. One form, two modes:
// "Log in" for existing accounts, "Sign up" creates the account and
// logs in immediately. Each account gets its own separate garage layout.
export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, pin }),
      });
      const data = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) {
        setError(data?.error ?? "Something went wrong. Try again.");
        setBusy(false);
        return;
      }
      window.location.href = "/";
    } catch {
      setError("Couldn't reach the server. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[#1A1A1A] px-4 text-[#F4F1EA]">
      <form
        onSubmit={submit}
        className="w-full max-w-xs rounded-[5px] border border-white/10 bg-black/60 p-5"
      >
        <h1 className="text-base font-semibold">Garage Planner</h1>
        <p className="mt-1 text-xs text-white/50">
          {mode === "login"
            ? "Log in with your email and 4-digit PIN."
            : "Create your account with an email and a 4-digit PIN. Your garage layout is saved to your account only."}
        </p>

        <label className="mt-4 block text-xs text-white/60">
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-[5px] border border-white/15 bg-white/5 px-2.5 py-2 text-sm text-white outline-none focus:border-[#00EAD6]"
          />
        </label>

        <label className="mt-3 block text-xs text-white/60">
          4-digit PIN
          <input
            type="password"
            required
            inputMode="numeric"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            pattern="\d{4}"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            className="mt-1 w-full rounded-[5px] border border-white/15 bg-white/5 px-2.5 py-2 text-sm tracking-[0.4em] text-white outline-none focus:border-[#00EAD6]"
          />
        </label>

        {error && <p className="mt-3 text-xs text-[#FF4D0D]">{error}</p>}

        <button
          type="submit"
          disabled={busy || pin.length !== 4}
          className="mt-4 w-full rounded-[5px] bg-[#00EAD6] py-2 text-sm font-semibold text-black disabled:opacity-40"
        >
          {busy ? "…" : mode === "login" ? "Log in" : "Sign up"}
        </button>

        <button
          type="button"
          onClick={() => {
            setMode(mode === "login" ? "signup" : "login");
            setError(null);
          }}
          className="mt-3 w-full text-center text-xs text-white/60 underline underline-offset-2"
        >
          {mode === "login"
            ? "New here? Create an account"
            : "Already have an account? Log in"}
        </button>
      </form>
    </main>
  );
}

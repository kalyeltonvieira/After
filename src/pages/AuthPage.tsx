import React, { FormEvent, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, UserRound } from "lucide-react";
import { useAuth } from "../lib/auth";
import { isSupabaseConfigured } from "../lib/supabase";
import { useLanguage } from "../context/LanguageContext";

export function AuthPage({ onBack, initialMode = "signin" }: { onBack: () => void; initialMode?: "signin" | "signup" | "recovery" }) {
  const { signInWithEmail, signUpWithEmail, requestPasswordReset, updatePassword, completePasswordRecovery } = useAuth();
  const { language } = useLanguage();
  const isPt = language === "pt";
  const [mode, setMode] = useState<"signin" | "signup" | "recovery">(initialMode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(null); setNotice(null);
    try {
      if (mode === "recovery") {
        await updatePassword(password);
        setPassword("");
        setNotice(isPt ? "Senha atualizada. Sua conta está pronta." : "Password updated. Your account is ready.");
      } else if (mode === "signup") {
        const result = await signUpWithEmail(email, password, displayName);
        if (result.requiresEmailConfirmation) setNotice(isPt
          ? "Conta criada. Confira seu e-mail para confirmar o cadastro antes de entrar."
          : "Account created. Check your email to confirm your account before signing in.");
      } else await signInWithEmail(email, password);
    } catch (err: any) {
      setError(err?.message || (isPt ? "Não foi possível autenticar." : "Authentication failed."));
    } finally { setBusy(false); }
  };

  const sendReset = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      if (!email.trim()) throw new Error(isPt ? "Informe seu e-mail primeiro." : "Enter your email first.");
      await requestPasswordReset(email);
      setNotice(isPt
        ? "Se o endereço estiver cadastrado, você receberá instruções para redefinir a senha."
        : "If the address is registered, you will receive password reset instructions.");
    } catch (err: any) {
      setError(err?.message || (isPt ? "Não foi possível enviar o e-mail." : "Could not send the email."));
    } finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-[#fafafa] dark:bg-zinc-950 text-zinc-950 dark:text-zinc-100 flex flex-col transition-colors">
      <header className="w-full max-w-6xl mx-auto px-6 sm:px-8 h-[72px] flex items-center justify-between border-b border-zinc-200/70 dark:border-zinc-800/70">
        <div className="font-sans font-bold tracking-[-0.04em] text-xl">AFTER</div>
        <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-100 transition-colors">
          <ArrowLeft className="w-4 h-4" />{isPt ? "Voltar" : "Back"}
        </button>
      </header>
      <main className="flex-1 flex items-center justify-center px-5 py-12">
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="w-full max-w-md">
          <div className="mb-8">
            <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-zinc-500 mb-3">{isPt ? "Identidade AFTER" : "AFTER identity"}</div>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.04em]">{mode === "recovery" ? (isPt ? "Defina uma nova senha." : "Set a new password.") : mode === "signin" ? (isPt ? "Entre na sua conta." : "Sign in to your account.") : (isPt ? "Crie sua conta." : "Create your account.")}</h1>
            <p className="mt-3 text-sm leading-6 text-zinc-500 dark:text-zinc-400">{mode === "recovery"
              ? (isPt ? "Escolha uma senha nova para proteger sua conta AFTER." : "Choose a new password to secure your AFTER account.")
              : isPt
                ? "Use seu e-mail para acessar o AFTER. O GitHub será conectado separadamente para analisar repositórios."
                : "Use your email to access AFTER. GitHub is connected separately when you want to analyze repositories."}</p>
          </div>
          {!isSupabaseConfigured && <div role="alert" className="mb-5 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            {isPt
              ? "Supabase ainda não está configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no ambiente de build."
              : "Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the build environment."}
          </div>}
          <form onSubmit={submit} className="space-y-4">
            {mode === "signup" && <label className="block space-y-2">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{isPt ? "Nome" : "Name"}</span>
              <span className="relative block">
                <UserRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={80} placeholder={isPt ? "Seu nome" : "Your name"} className="w-full h-12 pl-10 pr-4 rounded-xl border border-zinc-200 bg-white text-sm outline-none focus:border-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:focus:border-zinc-500" />
              </span>
            </label>}
            {mode !== "recovery" && <label className="block space-y-2">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{isPt ? "E-mail" : "Email"}</span>
              <span className="relative block">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} placeholder="voce@exemplo.com" className="w-full h-12 pl-10 pr-4 rounded-xl border border-zinc-200 bg-white text-sm outline-none focus:border-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:focus:border-zinc-500" />
              </span>
            </label>}
            <label className="block space-y-2">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">{mode === "recovery" ? (isPt ? "Nova senha" : "New password") : isPt ? "Senha" : "Password"}</span>
              <span className="relative block">
                <LockKeyhole className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input type={showPassword ? "text" : "password"} autoComplete={mode === "signin" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} maxLength={128} placeholder={mode === "recovery" ? (isPt ? "Sua nova senha" : "Your new password") : isPt ? "Sua senha" : "Your password"} className="w-full h-12 pl-10 pr-12 rounded-xl border border-zinc-200 bg-white text-sm outline-none focus:border-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:focus:border-zinc-500" />
                <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? (isPt ? "Ocultar senha" : "Hide password") : (isPt ? "Mostrar senha" : "Show password")} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200">
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </span>
            </label>
            {mode === "signin" && <div className="flex justify-end">
              <button type="button" onClick={sendReset} disabled={busy || !isSupabaseConfigured} className="text-xs text-zinc-500 hover:text-zinc-950 dark:hover:text-zinc-100 disabled:opacity-40">{isPt ? "Esqueci minha senha" : "Forgot password"}</button>
            </div>}
            {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
            {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</div>}
            <button type="submit" disabled={busy || !isSupabaseConfigured} className="w-full h-12 rounded-xl bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-opacity">
              {busy ? (isPt ? "Aguarde..." : "Please wait...") : mode === "recovery" ? (isPt ? "Atualizar senha" : "Update password") : mode === "signin" ? (isPt ? "Entrar" : "Sign in") : (isPt ? "Criar conta" : "Create account")}
              {!busy && <ArrowRight className="w-4 h-4" />}
            </button>
          </form>
          {mode === "recovery" && notice ? (
            <button type="button" onClick={completePasswordRecovery} className="mt-7 w-full h-11 rounded-xl border border-zinc-200 dark:border-zinc-800 text-sm font-medium hover:bg-zinc-100 dark:hover:bg-zinc-900 transition-colors">
              {isPt ? "Continuar para o AFTER" : "Continue to AFTER"}
            </button>
          ) : mode !== "recovery" && <div className="mt-7 text-center text-sm text-zinc-500 dark:text-zinc-400">
            {mode === "signin" ? (isPt ? "Ainda não tem conta?" : "New to AFTER?") : (isPt ? "Já tem uma conta?" : "Already have an account?")}{" "}
            <button type="button" onClick={() => { setMode(mode === "signin" ? "signup" : "signin"); setError(null); setNotice(null); }} className="font-semibold text-zinc-950 hover:underline dark:text-zinc-100">
              {mode === "signin" ? (isPt ? "Criar conta" : "Create account") : (isPt ? "Entrar" : "Sign in")}
            </button>
          </div>}
          <p className="mt-8 text-center text-[11px] leading-5 text-zinc-400">{isPt ? "Sua sessão é gerenciada pelo Supabase Auth." : "Your session is managed by Supabase Auth."}</p>
        </motion.section>
      </main>
    </div>
  );
}

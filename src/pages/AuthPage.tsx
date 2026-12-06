import React, { FormEvent, useState } from "react";
import { motion } from "motion/react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  GitBranch,
  LockKeyhole,
  Mail,
  Network,
  Sparkles,
  UserRound,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { isSupabaseConfigured } from "../lib/supabase";
import { useLanguage } from "../context/LanguageContext";

type AuthMode = "signin" | "signup" | "recovery";

export function AuthPage({
  onBack,
  initialMode = "signin",
}: {
  onBack: () => void;
  initialMode?: AuthMode;
}) {
  const {
    signInWithEmail,
    signUpWithEmail,
    requestPasswordReset,
    updatePassword,
    completePasswordRecovery,
  } = useAuth();
  const { language } = useLanguage();
  const isPt = language === "pt";
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (mode === "recovery") {
        await updatePassword(password);
        setPassword("");
        setNotice(isPt ? "Senha atualizada. Sua conta está pronta." : "Password updated. Your account is ready.");
      } else if (mode === "signup") {
        const result = await signUpWithEmail(email, password, displayName);
        if (result.requiresEmailConfirmation) {
          setNotice(isPt
            ? "Conta criada. Confira seu e-mail para confirmar o cadastro antes de entrar."
            : "Account created. Check your email to confirm your account before signing in.");
        }
      } else {
        await signInWithEmail(email, password);
      }
    } catch (err: any) {
      setError(err?.message || (isPt ? "Não foi possível autenticar." : "Authentication failed."));
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!email.trim()) throw new Error(isPt ? "Informe seu e-mail primeiro." : "Enter your email first.");
      await requestPasswordReset(email);
      setNotice(isPt
        ? "Se o endereço estiver cadastrado, você receberá instruções para redefinir a senha."
        : "If the address is registered, you will receive password reset instructions.");
    } catch (err: any) {
      setError(err?.message || (isPt ? "Não foi possível enviar o e-mail." : "Could not send the email."));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "recovery"
    ? (isPt ? "Defina uma nova senha." : "Set a new password.")
    : mode === "signin"
      ? (isPt ? "Bem-vindo de volta." : "Welcome back.")
      : (isPt ? "Crie sua conta." : "Create your account.");

  const description = mode === "recovery"
    ? (isPt ? "Escolha uma nova senha para continuar usando o AFTER." : "Choose a new password to continue using AFTER.")
    : mode === "signin"
      ? (isPt ? "Entre para continuar de onde seu software evolui." : "Sign in and continue where your software evolves.")
      : (isPt ? "Crie sua identidade no AFTER. Você poderá conectar o GitHub depois." : "Create your AFTER identity. You can connect GitHub later.");

  return (
    <div className="min-h-[100svh] overflow-hidden bg-[#08090a] text-zinc-100 selection:bg-emerald-400/30 selection:text-white">
      <div className="grid min-h-[100svh] lg:grid-cols-[minmax(440px,0.92fr)_minmax(0,1.08fr)]">
        <section className="relative flex min-h-[100svh] flex-col border-r border-white/[0.07] bg-[#090a0b]">
          <header className="flex h-[76px] shrink-0 items-center justify-between px-6 sm:px-10 lg:px-12">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/[0.11] bg-white/[0.035]">
                <Activity className="h-[18px] w-[18px] text-emerald-400" strokeWidth={1.8} />
              </div>
              <span className="text-[15px] font-bold tracking-[0.2em] text-white">AFTER</span>
              <span className="hidden border-l border-white/10 pl-3 text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-600 sm:inline">
                {isPt ? "Sua conta" : "Your account"}
              </span>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-500 transition-colors hover:bg-white/[0.045] hover:text-zinc-200"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isPt ? "Voltar" : "Back"}
            </button>
          </header>

          <main className="flex flex-1 items-center justify-center px-6 py-12 sm:px-10">
            <motion.section
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-[360px]"
            >
              <div className="mb-8">
                <div className="mb-3 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-400/80">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  {mode === "recovery" ? (isPt ? "Recuperação segura" : "Secure recovery") : (isPt ? "Identidade AFTER" : "AFTER identity")}
                </div>
                <h1 className="text-[30px] font-semibold leading-[1.16] tracking-[-0.045em] text-white sm:text-[34px]">
                  {title}
                </h1>
                <p className="mt-3 max-w-[330px] text-[13px] leading-6 text-zinc-500">
                  {description}
                </p>
              </div>

              {!isSupabaseConfigured && (
                <div role="alert" className="mb-5 rounded-lg border border-amber-900/60 bg-amber-950/30 px-4 py-3 text-xs leading-5 text-amber-200">
                  {isPt
                    ? "Supabase ainda não está configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no ambiente de build."
                    : "Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the build environment."}
                </div>
              )}

              <form onSubmit={submit} className="space-y-[17px]">
                {mode === "signup" && (
                  <label className="block space-y-2">
                    <span className="text-[11px] font-medium text-zinc-400">{isPt ? "Nome" : "Name"}</span>
                    <span className="relative block">
                      <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
                      <input
                        autoComplete="name"
                        value={displayName}
                        onChange={(event) => setDisplayName(event.target.value)}
                        required
                        maxLength={80}
                        placeholder={isPt ? "Seu nome" : "Your name"}
                        className="h-[47px] w-full rounded-lg border border-white/[0.11] bg-[#101112] pl-10 pr-4 text-[13px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-700 hover:border-white/[0.17] focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/10"
                      />
                    </span>
                  </label>
                )}

                {mode !== "recovery" && (
                  <label className="block space-y-2">
                    <span className="text-[11px] font-medium text-zinc-400">{isPt ? "E-mail" : "Email"}</span>
                    <span className="relative block">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
                      <input
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                        maxLength={254}
                        placeholder="voce@exemplo.com"
                        className="h-[47px] w-full rounded-lg border border-white/[0.11] bg-[#101112] pl-10 pr-4 text-[13px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-700 hover:border-white/[0.17] focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/10"
                      />
                    </span>
                  </label>
                )}

                <label className="block space-y-2">
                  <span className="text-[11px] font-medium text-zinc-400">
                    {mode === "recovery" ? (isPt ? "Nova senha" : "New password") : (isPt ? "Senha" : "Password")}
                  </span>
                  <span className="relative block">
                    <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-600" />
                    <input
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "signin" ? "current-password" : "new-password"}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      minLength={6}
                      maxLength={128}
                      placeholder={mode === "recovery" ? (isPt ? "Sua nova senha" : "Your new password") : (isPt ? "Sua senha" : "Your password")}
                      className="h-[47px] w-full rounded-lg border border-white/[0.11] bg-[#101112] pl-10 pr-11 text-[13px] text-zinc-100 outline-none transition-colors placeholder:text-zinc-700 hover:border-white/[0.17] focus:border-emerald-500/70 focus:ring-2 focus:ring-emerald-500/10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? (isPt ? "Ocultar senha" : "Hide password") : (isPt ? "Mostrar senha" : "Show password")}
                      className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-zinc-600 transition-colors hover:text-zinc-300"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </span>
                </label>

                {mode === "signin" && (
                  <div className="-mt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={sendReset}
                      disabled={busy || !isSupabaseConfigured}
                      className="text-[11px] font-medium text-zinc-500 transition-colors hover:text-emerald-400 disabled:opacity-40"
                    >
                      {isPt ? "Esqueceu a senha?" : "Forgot password?"}
                    </button>
                  </div>
                )}

                {error && (
                  <div role="alert" className="rounded-lg border border-red-900/60 bg-red-950/30 px-4 py-3 text-xs leading-5 text-red-300">
                    {error}
                  </div>
                )}
                {notice && (
                  <div role="status" className="rounded-lg border border-emerald-900/60 bg-emerald-950/25 px-4 py-3 text-xs leading-5 text-emerald-300">
                    {notice}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || !isSupabaseConfigured}
                  className="inline-flex h-[47px] w-full items-center justify-center gap-2 rounded-lg bg-[#07875e] px-4 text-[13px] font-semibold text-white shadow-[0_5px_18px_rgba(0,135,94,0.13)] transition-all hover:bg-[#079b6b] hover:shadow-[0_7px_24px_rgba(0,135,94,0.2)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {busy
                    ? (isPt ? "Aguarde..." : "Please wait...")
                    : mode === "recovery"
                      ? (isPt ? "Atualizar senha" : "Update password")
                      : mode === "signin"
                        ? (isPt ? "Entrar" : "Sign in")
                        : (isPt ? "Criar conta" : "Create account")}
                  {!busy && <ArrowRight className="h-4 w-4" />}
                </button>
              </form>

              {mode === "recovery" && notice ? (
                <button
                  type="button"
                  onClick={completePasswordRecovery}
                  className="mt-5 h-[45px] w-full rounded-lg border border-white/[0.12] text-[12px] font-medium text-zinc-300 transition-colors hover:bg-white/[0.045] hover:text-white"
                >
                  {isPt ? "Continuar para o AFTER" : "Continue to AFTER"}
                </button>
              ) : mode !== "recovery" ? (
                <div className="mt-7 text-center text-[12px] text-zinc-500">
                  {mode === "signin"
                    ? (isPt ? "Ainda não tem uma conta?" : "Don't have an account?")
                    : (isPt ? "Já tem uma conta?" : "Already have an account?")}{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setMode(mode === "signin" ? "signup" : "signin");
                      setError(null);
                      setNotice(null);
                    }}
                    className="font-semibold text-zinc-200 underline decoration-white/25 underline-offset-4 transition-colors hover:text-emerald-400 hover:decoration-emerald-400"
                  >
                    {mode === "signin"
                      ? (isPt ? "Criar conta" : "Sign up")
                      : (isPt ? "Entrar" : "Sign in")}
                  </button>
                </div>
              ) : null}

              <div className="mt-8 flex items-center justify-center gap-2 text-[10px] tracking-wide text-zinc-700">
                <LockKeyhole className="h-3 w-3" />
                {isPt ? "Autenticação protegida pelo Supabase." : "Authentication secured by Supabase."}
              </div>
            </motion.section>
          </main>

          <footer className="px-6 pb-6 text-center text-[10px] text-zinc-700 sm:px-10">
            © {new Date().getFullYear()} AFTER. {isPt ? "Sua inteligência de software." : "Your software intelligence."}
          </footer>
        </section>

        <aside className="relative hidden min-h-[100svh] overflow-hidden bg-[#0b0d0e] lg:flex lg:flex-col">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_52%_44%,rgba(7,135,94,0.13),transparent_48%),linear-gradient(rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[length:auto,48px_48px,48px_48px]" />
          <div className="pointer-events-none absolute -right-40 top-1/3 h-[520px] w-[520px] rounded-full border border-emerald-400/[0.07]" />
          <div className="pointer-events-none absolute -right-20 top-[38%] h-[360px] w-[360px] rounded-full border border-emerald-400/[0.08]" />
          <div className="relative flex h-[76px] items-center justify-end px-12">
            <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.19em] text-zinc-600">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" />
              {isPt ? "Inteligência contínua de software" : "Continuous software intelligence"}
            </div>
          </div>

          <div className="relative flex flex-1 items-center justify-center px-12 xl:px-20">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-[590px]"
            >
              <div className="mb-8 inline-flex items-center gap-2 rounded-full border border-emerald-400/15 bg-emerald-400/[0.045] px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.17em] text-emerald-300/80">
                <Sparkles className="h-3.5 w-3.5" />
                AFTER / SOFTWARE MEMORY
              </div>

              <div className="mb-5 text-[66px] font-semibold leading-[0.6] tracking-[-0.1em] text-emerald-400/30">“</div>
              <h2 className="max-w-[570px] text-[42px] font-semibold leading-[1.13] tracking-[-0.055em] text-zinc-100 xl:text-[52px]">
                {isPt
                  ? <>O software não termina quando é criado<span className="text-emerald-400">.</span></>
                  : <>Software doesn't end when it's created<span className="text-emerald-400">.</span></>}
              </h2>
              <p className="mt-7 max-w-[460px] text-[15px] leading-7 text-zinc-500">
                {isPt
                  ? "O AFTER acompanha como seu sistema muda, entende sua arquitetura e preserva a memória de cada evolução."
                  : "AFTER follows how your system changes, understands its architecture, and preserves the memory of every evolution."}
              </p>

              <div className="mt-12 grid max-w-[520px] grid-cols-3 gap-3">
                <div className="border-t border-white/[0.12] pt-4">
                  <Network className="mb-3 h-[17px] w-[17px] text-emerald-400/80" strokeWidth={1.6} />
                  <div className="text-[11px] font-semibold text-zinc-300">{isPt ? "Arquitetura" : "Architecture"}</div>
                  <div className="mt-1 text-[10px] text-zinc-600">{isPt ? "O que existe" : "What exists"}</div>
                </div>
                <div className="border-t border-white/[0.12] pt-4">
                  <GitBranch className="mb-3 h-[17px] w-[17px] text-emerald-400/80" strokeWidth={1.6} />
                  <div className="text-[11px] font-semibold text-zinc-300">{isPt ? "Evolução" : "Evolution"}</div>
                  <div className="mt-1 text-[10px] text-zinc-600">{isPt ? "O que mudou" : "What changed"}</div>
                </div>
                <div className="border-t border-white/[0.12] pt-4">
                  <Activity className="mb-3 h-[17px] w-[17px] text-emerald-400/80" strokeWidth={1.6} />
                  <div className="text-[11px] font-semibold text-zinc-300">{isPt ? "Memória" : "Memory"}</div>
                  <div className="mt-1 text-[10px] text-zinc-600">{isPt ? "Por que mudou" : "Why it changed"}</div>
                </div>
              </div>
            </motion.div>
          </div>

          <footer className="relative flex h-[76px] items-center justify-between border-t border-white/[0.06] px-12 text-[10px] text-zinc-700">
            <span>SOFTWARE THAT DOESN'T AGE ALONE.</span>
            <span>AFTER © {new Date().getFullYear()}</span>
          </footer>
        </aside>
      </div>
    </div>
  );
}

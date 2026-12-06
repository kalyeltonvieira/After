import React, { FormEvent, useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  GitBranch,
  Layers3,
  LockKeyhole,
  Mail,
  Network,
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
    resendSignupConfirmation,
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
  const [needsConfirmationHelp, setNeedsConfirmationHelp] = useState(false);

  useEffect(() => {
    const url = new URL(window.location.href);
    const query = url.searchParams;
    const fragment = new URLSearchParams(url.hash.replace(/^#/, ""));
    const errorCode = query.get("error_code") || fragment.get("error_code");
    const errorType = query.get("error") || fragment.get("error");
    const errorDescription = query.get("error_description") || fragment.get("error_description");

    if (!errorCode && !errorType) return;

    setMode("signin");
    if (errorCode === "otp_expired") {
      setNeedsConfirmationHelp(true);
      setNotice(isPt
        ? "O link de confirmação já foi utilizado ou expirou. Tente entrar com seu e-mail e senha. Se sua conta ainda não foi confirmada, solicite outro link abaixo."
        : "This confirmation link has already been used or has expired. Try signing in with your email and password. If your account is still unconfirmed, request another link below.");
    } else {
      setError(errorDescription || (isPt ? "Não foi possível concluir a confirmação do e-mail." : "Email confirmation could not be completed."));
    }

    for (const key of ["error", "error_code", "error_description", "sb"]) {
      query.delete(key);
      fragment.delete(key);
    }
    const cleanSearch = query.toString();
    const cleanHash = fragment.toString();
    window.history.replaceState(
      window.history.state,
      document.title,
      `${url.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${cleanHash ? `#${cleanHash}` : ""}`,
    );
  }, [isPt]);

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

  const resendConfirmation = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!email.trim()) throw new Error(isPt ? "Informe seu e-mail primeiro." : "Enter your email first.");
      await resendSignupConfirmation(email);
      setNeedsConfirmationHelp(false);
      setNotice(isPt
        ? "Se sua conta ainda precisar de confirmação, enviaremos um novo link para seu e-mail."
        : "If your account still needs confirmation, a new link will be sent to your email.");
    } catch (err: any) {
      const message = String(err?.message || "");
      setError(/already confirmed|email.*confirmed|user already registered/i.test(message)
        ? (isPt ? "Este e-mail já está confirmado. Entre normalmente com sua senha." : "This email is already confirmed. Sign in with your password.")
        : (message || (isPt ? "Não foi possível reenviar o link." : "Could not resend the confirmation link.")));
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "recovery"
    ? (isPt ? "Crie uma nova senha" : "Create a new password")
    : mode === "signin"
      ? (isPt ? "Bom ter você de volta." : "Good to have you back.")
      : (isPt ? "Comece pelo seu software." : "Start with your software.");

  const description = mode === "recovery"
    ? (isPt ? "Escolha uma senha nova para proteger sua conta." : "Choose a new password to secure your account.")
    : mode === "signin"
      ? (isPt ? "Entre na sua conta para continuar acompanhando seus sistemas." : "Sign in to keep understanding how your systems evolve.")
      : (isPt ? "Crie sua conta. A conexão com o GitHub pode ser feita depois." : "Create your account. You can connect GitHub later.");

  return (
    <div className="relative min-h-[100svh] overflow-hidden bg-[#090d16] text-slate-100 selection:bg-indigo-400/30 selection:text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_12%_18%,rgba(84,105,220,0.13),transparent_34rem),radial-gradient(ellipse_at_88%_86%,rgba(37,151,177,0.08),transparent_32rem)]" />

      <header className="relative z-10 flex h-[78px] items-center justify-between border-b border-white/[0.07] px-6 sm:px-10 lg:px-14">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-[13px] bg-[#7188f7] text-[#080d1a] shadow-[0_5px_22px_rgba(92,116,239,0.23)]">
            <Activity className="h-[19px] w-[19px]" strokeWidth={2.3} />
          </div>
          <span className="text-[15px] font-bold tracking-[0.16em] text-white">AFTER</span>
          <span className="hidden border-l border-white/[0.13] pl-3 text-[10px] font-medium tracking-[0.08em] text-slate-500 sm:inline">
            SOFTWARE INTELLIGENCE
          </span>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-slate-400 transition-colors hover:border-white/20 hover:bg-white/[0.04] hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isPt ? "Voltar ao site" : "Back to site"}
        </button>
      </header>

      <main className="relative z-10 mx-auto grid min-h-[calc(100svh-78px)] w-full max-w-[1380px] grid-cols-1 items-center gap-12 px-6 py-12 sm:px-10 lg:grid-cols-[minmax(0,1.12fr)_minmax(390px,0.88fr)] lg:gap-16 lg:px-14 lg:py-16">
        <section className="mx-auto w-full max-w-[690px] lg:mx-0">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-indigo-300/15 bg-indigo-300/[0.06] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-indigo-200/80">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-300" />
              {isPt ? "O contexto por trás do código" : "The context behind the code"}
            </div>

            <h2 className="max-w-[640px] text-[38px] font-semibold leading-[1.08] tracking-[-0.055em] text-white sm:text-[48px] lg:text-[58px]">
              {isPt
                ? <>Seu software muda.<br />O contexto permanece<span className="text-[#91a5ff]">.</span></>
                : <>Your software changes.<br />Its context stays<span className="text-[#91a5ff]">.</span></>}
            </h2>
            <p className="mt-5 max-w-[540px] text-[14px] leading-7 text-slate-400 sm:text-[15px]">
              {isPt
                ? "Entenda como as peças se conectam, acompanhe cada evolução e descubra o impacto antes que ele vire surpresa."
                : "Understand how the pieces connect, follow every evolution, and see the impact before it becomes a surprise."}
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="relative mt-10 overflow-hidden rounded-[22px] border border-white/[0.09] bg-[#101725]/90 p-4 shadow-[0_28px_90px_rgba(0,0,0,0.26)] sm:p-6"
          >
            <div className="mb-5 flex items-center justify-between gap-4">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                  {isPt ? "Visão de arquitetura" : "Architecture overview"}
                </div>
                <div className="mt-1 text-[13px] font-medium text-slate-200">
                  {isPt ? "Um sistema. Muitas relações." : "One system. Many relationships."}
                </div>
              </div>
              <div className="rounded-lg border border-white/[0.08] bg-white/[0.035] px-2.5 py-1.5 text-[9px] font-medium tracking-wide text-slate-500">
                AFTER / GRAPH
              </div>
            </div>

            <div className="relative h-[220px] overflow-hidden rounded-[15px] border border-white/[0.055] bg-[#0b1220] sm:h-[250px]">
              <div className="absolute inset-0 bg-[linear-gradient(rgba(147,164,206,0.055)_1px,transparent_1px),linear-gradient(90deg,rgba(147,164,206,0.055)_1px,transparent_1px)] bg-[size:27px_27px]" />
              <svg viewBox="0 0 620 250" className="absolute inset-0 h-full w-full" fill="none" aria-hidden="true">
                <path d="M310 121 L150 62 M310 121 L150 188 M310 121 L470 62 M310 121 L470 188" stroke="#7188f7" strokeOpacity=".55" strokeWidth="1.5" />
                <path d="M150 62 L72 121 M150 188 L72 121 M470 62 L548 121 M470 188 L548 121" stroke="#6e89ad" strokeOpacity=".42" strokeWidth="1.2" strokeDasharray="4 5" />
                <path d="M150 62 L150 188 M470 62 L470 188" stroke="#6e89ad" strokeOpacity=".2" strokeWidth="1" />
                <circle cx="310" cy="121" r="42" fill="#7188f7" fillOpacity=".09" />
                <circle cx="310" cy="121" r="29" stroke="#91a5ff" strokeOpacity=".75" />
                <circle cx="310" cy="121" r="5" fill="#aab8ff" />
                {[["150","62"],["150","188"],["470","62"],["470","188"],["72","121"],["548","121"]].map(([cx,cy]) => (
                  <circle key={cx + "-" + cy} cx={cx} cy={cy} r="5" fill="#91a5ff" fillOpacity=".82" />
                ))}
              </svg>

              <div className="absolute left-1/2 top-1/2 flex h-[58px] w-[126px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-xl border border-indigo-300/40 bg-[#19233a] shadow-[0_0_32px_rgba(113,136,247,0.16)]">
                <Network className="mb-1 h-4 w-4 text-[#aab8ff]" />
                <span className="text-[10px] font-semibold text-slate-100">AFTER CORE</span>
              </div>

              <div className="absolute left-[5%] top-[17%] rounded-lg border border-white/10 bg-[#172235] px-3 py-2 shadow-lg">
                <div className="flex items-center gap-2 text-[10px] font-medium text-slate-200"><Layers3 className="h-3.5 w-3.5 text-sky-300" />Frontend</div>
                <div className="mt-1 text-[8px] text-slate-500">{isPt ? "Componentes" : "Components"}</div>
              </div>
              <div className="absolute left-[5%] bottom-[13%] rounded-lg border border-white/10 bg-[#172235] px-3 py-2 shadow-lg">
                <div className="flex items-center gap-2 text-[10px] font-medium text-slate-200"><GitBranch className="h-3.5 w-3.5 text-indigo-300" />API</div>
                <div className="mt-1 text-[8px] text-slate-500">{isPt ? "Rotas e serviços" : "Routes and services"}</div>
              </div>
              <div className="absolute right-[5%] top-[17%] rounded-lg border border-white/10 bg-[#172235] px-3 py-2 shadow-lg">
                <div className="flex items-center gap-2 text-[10px] font-medium text-slate-200"><Network className="h-3.5 w-3.5 text-cyan-300" />Data</div>
                <div className="mt-1 text-[8px] text-slate-500">{isPt ? "Modelos" : "Models"}</div>
              </div>
              <div className="absolute right-[5%] bottom-[13%] rounded-lg border border-white/10 bg-[#172235] px-3 py-2 shadow-lg">
                <div className="flex items-center gap-2 text-[10px] font-medium text-slate-200"><Activity className="h-3.5 w-3.5 text-violet-300" />History</div>
                <div className="mt-1 text-[8px] text-slate-500">{isPt ? "Evolução" : "Evolution"}</div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-3 divide-x divide-white/[0.08]">
              <div className="px-2 first:pl-0">
                <div className="text-[10px] font-semibold text-slate-200">{isPt ? "Estrutura" : "Structure"}</div>
                <div className="mt-1 text-[9px] text-slate-500">{isPt ? "Como se conecta" : "How it connects"}</div>
              </div>
              <div className="px-3">
                <div className="text-[10px] font-semibold text-slate-200">{isPt ? "Mudanças" : "Changes"}</div>
                <div className="mt-1 text-[9px] text-slate-500">{isPt ? "O que evoluiu" : "What evolved"}</div>
              </div>
              <div className="px-3">
                <div className="text-[10px] font-semibold text-slate-200">{isPt ? "Impacto" : "Impact"}</div>
                <div className="mt-1 text-[9px] text-slate-500">{isPt ? "O que pode afetar" : "What may be affected"}</div>
              </div>
            </div>
          </motion.div>

          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3 text-[10px] font-medium tracking-wide text-slate-500">
            <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#91a5ff]" /> {isPt ? "Arquitetura compreensível" : "Understandable architecture"}</span>
            <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-cyan-300" /> {isPt ? "Histórico conectado" : "Connected history"}</span>
          </div>
        </section>

        <motion.section
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.42, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto w-full max-w-[460px]"
        >
          <div className="rounded-[22px] border border-white/[0.09] bg-[#111722]/95 p-6 shadow-[0_30px_100px_rgba(0,0,0,0.34)] sm:p-8">
            <div className="mb-7">
              <div className="mb-3 text-[10px] font-semibold uppercase tracking-[0.17em] text-[#91a5ff]">
                {mode === "recovery" ? (isPt ? "Proteção da conta" : "Account security") : (isPt ? "Acesso à plataforma" : "Platform access")}
              </div>
              <h1 className="text-[27px] font-semibold leading-tight tracking-[-0.045em] text-white sm:text-[30px]">{title}</h1>
              <p className="mt-2.5 text-[12px] leading-5 text-slate-400">{description}</p>
            </div>

            {!isSupabaseConfigured && (
              <div role="alert" className="mb-5 rounded-xl border border-amber-800/60 bg-amber-950/25 px-4 py-3 text-xs leading-5 text-amber-200">
                {isPt
                  ? "Supabase ainda não está configurado. Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no ambiente de build."
                  : "Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the build environment."}
              </div>
            )}

            <form onSubmit={submit} className="space-y-4">
              {mode === "signup" && (
                <label className="block space-y-2">
                  <span className="text-[11px] font-medium text-slate-300">{isPt ? "Nome" : "Name"}</span>
                  <span className="relative block">
                    <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      autoComplete="name"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      required
                      maxLength={80}
                      placeholder={isPt ? "Seu nome" : "Your name"}
                      className="h-[48px] w-full rounded-xl border border-white/[0.1] bg-[#0b111b] pl-10 pr-4 text-[13px] text-white outline-none transition-colors placeholder:text-slate-600 hover:border-white/[0.17] focus:border-[#8195ff] focus:ring-2 focus:ring-[#8195ff]/10"
                    />
                  </span>
                </label>
              )}

              {mode !== "recovery" && (
                <label className="block space-y-2">
                  <span className="text-[11px] font-medium text-slate-300">{isPt ? "E-mail" : "Email"}</span>
                  <span className="relative block">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      required
                      maxLength={254}
                      placeholder="voce@exemplo.com"
                      className="h-[48px] w-full rounded-xl border border-white/[0.1] bg-[#0b111b] pl-10 pr-4 text-[13px] text-white outline-none transition-colors placeholder:text-slate-600 hover:border-white/[0.17] focus:border-[#8195ff] focus:ring-2 focus:ring-[#8195ff]/10"
                    />
                  </span>
                </label>
              )}

              <label className="block space-y-2">
                <span className="text-[11px] font-medium text-slate-300">
                  {mode === "recovery" ? (isPt ? "Nova senha" : "New password") : (isPt ? "Senha" : "Password")}
                </span>
                <span className="relative block">
                  <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                    minLength={6}
                    maxLength={128}
                    placeholder={mode === "recovery" ? (isPt ? "Sua nova senha" : "Your new password") : (isPt ? "Sua senha" : "Your password")}
                    className="h-[48px] w-full rounded-xl border border-white/[0.1] bg-[#0b111b] pl-10 pr-11 text-[13px] text-white outline-none transition-colors placeholder:text-slate-600 hover:border-white/[0.17] focus:border-[#8195ff] focus:ring-2 focus:ring-[#8195ff]/10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? (isPt ? "Ocultar senha" : "Hide password") : (isPt ? "Mostrar senha" : "Show password")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 transition-colors hover:text-white"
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
                    className="text-[11px] font-medium text-slate-400 transition-colors hover:text-[#aab8ff] disabled:opacity-40"
                  >
                    {isPt ? "Esqueceu a senha?" : "Forgot password?"}
                  </button>
                </div>
              )}

              {error && (
                <div role="alert" className="rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-3 text-xs leading-5 text-red-300">{error}</div>
              )}
              {notice && (
                <div role="status" className="rounded-xl border border-indigo-400/20 bg-indigo-400/[0.07] px-4 py-3 text-xs leading-5 text-indigo-100">{notice}</div>
              )}

              <button
                type="submit"
                disabled={busy || !isSupabaseConfigured}
                className="inline-flex h-[49px] w-full items-center justify-center gap-2 rounded-xl bg-[#7188f7] px-4 text-[13px] font-semibold text-[#080d1a] shadow-[0_8px_24px_rgba(113,136,247,0.16)] transition-all hover:bg-[#8da0ff] hover:shadow-[0_10px_30px_rgba(113,136,247,0.22)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {busy
                  ? (isPt ? "Aguarde..." : "Please wait...")
                  : mode === "recovery"
                    ? (isPt ? "Salvar nova senha" : "Save new password")
                    : mode === "signin"
                      ? (isPt ? "Entrar no AFTER" : "Sign in to AFTER")
                      : (isPt ? "Criar minha conta" : "Create my account")}
                {!busy && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            {needsConfirmationHelp && mode === "signin" && (
              <div className="mt-4 rounded-xl border border-indigo-300/15 bg-indigo-300/[0.045] px-4 py-4">
                <p className="text-[11px] leading-5 text-slate-300">
                  {isPt
                    ? "Links de confirmação só podem ser usados uma vez. Se você já confirmou o e-mail, basta entrar. Caso contrário, confira o endereço informado e peça um novo link."
                    : "Confirmation links can only be used once. If you already confirmed your email, simply sign in. Otherwise, check the address above and request a new link."}
                </p>
                <button
                  type="button"
                  onClick={resendConfirmation}
                  disabled={busy || !email.trim() || !isSupabaseConfigured}
                  className="mt-3 inline-flex items-center gap-2 text-[11px] font-semibold text-[#aab8ff] transition-colors hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isPt ? "Reenviar link de confirmação" : "Resend confirmation link"}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {mode === "recovery" && notice ? (
              <button
                type="button"
                onClick={completePasswordRecovery}
                className="mt-5 h-[46px] w-full rounded-xl border border-white/[0.11] text-[12px] font-medium text-slate-300 transition-colors hover:bg-white/[0.045] hover:text-white"
              >
                {isPt ? "Continuar para o AFTER" : "Continue to AFTER"}
              </button>
            ) : mode !== "recovery" ? (
              <div className="mt-6 border-t border-white/[0.07] pt-5 text-center text-[12px] text-slate-400">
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
                  className="font-semibold text-[#aab8ff] underline decoration-[#aab8ff]/30 underline-offset-4 transition-colors hover:text-white"
                >
                  {mode === "signin"
                    ? (isPt ? "Criar conta" : "Sign up")
                    : (isPt ? "Entrar" : "Sign in")}
                </button>
              </div>
            ) : null}

            <div className="mt-6 flex items-center justify-center gap-2 text-[10px] text-slate-600">
              <LockKeyhole className="h-3 w-3" />
              {isPt ? "Sua sessão é protegida e gerenciada pelo Supabase Auth." : "Your session is secured and managed by Supabase Auth."}
            </div>
          </div>

          <div className="mt-5 flex items-center justify-between px-1 text-[10px] text-slate-600">
            <span>AFTER © {new Date().getFullYear()}</span>
            <span>{isPt ? "Software que não envelhece sozinho." : "Software that doesn't age alone."}</span>
          </div>
        </motion.section>
      </main>
    </div>
  );
}

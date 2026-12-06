import React, { useEffect, useRef, useState } from "react";
import {
  User,
  Palette,
  Bell,
  Shield,
  Check,
  AlertCircle,
  Sun,
  Moon,
  Laptop,
  Globe,
  Camera,
  Loader2,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { useProject } from "../context/ProjectContext";
import { useTheme } from "../context/ThemeContext";
import { useLanguage } from "../context/LanguageContext";
import { useToast } from "../context/ToastContext";
import { validateUsername } from "../lib/profileRules";
import { Switch } from "../components/Switch";
import { ThemeMode } from "../types";
import { getInitialsAvatar } from "../lib/avatar";

async function fileToResizedAvatarDataUrl(file: File, maxDimension = 256): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Não foi possível decodificar a imagem selecionada."));
      image.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width || maxDimension, img.height || maxDimension));
    const width = Math.max(1, Math.round((img.width || maxDimension) * scale));
    const height = Math.max(1, Math.round((img.height || maxDimension) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable.");
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/webp", 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function SettingsPage() {
  const { user, profile, updateUserProfile, deleteUserAccount } = useAuth();
  const { currentProject, deleteCurrentProject } = useProject();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const { toast } = useToast();
  const isPt = language === "pt";

  const [activeTab, setActiveTab] = useState<"profile" | "appearance" | "preferences" | "danger">(
    "profile"
  );

  // Profile Form State
  const [displayName, setDisplayName] = useState(profile?.displayName || "");
  const [username, setUsername] = useState(profile?.username || "");
  const [bio, setBio] = useState(profile?.bio || "");
  const [usernameStatus, setUsernameStatus] = useState<"idle" | "valid" | "taken" | "invalid">("idle");
  const [usernameReason, setUsernameReason] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Danger Zone Modals
  const [showDeleteProjectConfirm, setShowDeleteProjectConfirm] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState(false);

  useEffect(() => {
    const normalized = username.trim().toLowerCase();
    const current = (profile?.username || "").trim().toLowerCase();
    if (!normalized || normalized === current) {
      setUsernameStatus("idle");
      setUsernameReason(null);
      return;
    }

    const validation = validateUsername(normalized);
    if (!validation.valid) {
      setUsernameStatus("invalid");
      const messages: Record<string, string> = isPt
        ? {
            empty: "Informe um username.",
            length: "Use de 3 a 30 caracteres.",
            characters: "Use apenas letras minúsculas, números e sublinhado.",
            reserved: "Esse username é reservado.",
          }
        : {
            empty: "Enter a username.",
            length: "Use 3 to 30 characters.",
            characters: "Use lowercase letters, numbers, and underscores only.",
            reserved: "This username is reserved.",
          };
      setUsernameReason(messages[validation.reasonCode || ""] || validation.reason || "Invalid username.");
      return;
    }

    setUsernameStatus("valid");
    setUsernameReason(isPt
      ? "Formato válido. A disponibilidade será confirmada ao salvar."
      : "Valid format. Availability is confirmed when saving.");
  }, [username, profile?.username, isPt]);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const usernameValidation = validateUsername(username);
    if (!usernameValidation.valid) {
      setUsernameStatus("invalid");
      setUsernameReason(usernameValidation.reason || null);
      setSaveError(usernameReason || usernameValidation.reason || (isPt ? "Escolha um nome de usuário válido." : "Choose a valid username."));
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);

    try {
      await updateUserProfile({
        displayName,
        username,
        bio,
      });
      setSaveSuccess(true);
      toast.success(isPt ? "Perfil atualizado" : "Profile updated");
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      if (err?.code === "USERNAME_TAKEN") {
        const message = isPt ? "Esse username já está em uso." : "This username is already in use.";
        setUsernameStatus("taken");
        setUsernameReason(message);
        setSaveError(message);
        toast.error(isPt ? "Username indisponível" : "Username unavailable", message);
        return;
      }
      const msg = err?.message || (isPt ? "Falha ao atualizar perfil." : "Failed to update profile");
      setSaveError(msg);
      toast.error(isPt ? "Erro ao salvar perfil" : "Error saving profile", msg);
    } finally {
      setSaving(false);
    }
  };

  const handlePreferenceToggle = async (key: string, value: boolean) => {
    if (!profile) return;
    const newPrefs = {
      ...profile.preferences,
      [key]: value,
    };
    try {
      await updateUserProfile({ preferences: newPrefs });
      toast.success(isPt ? "Preferência atualizada" : "Preference updated");
    } catch (err: any) {
      toast.error(
        isPt ? "Erro ao atualizar preferência" : "Failed to update preference",
        err?.message || String(err)
      );
    }
  };

  return (
    <div className="p-6 sm:p-8 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="pb-5 border-b border-zinc-200/70 dark:border-zinc-800">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-zinc-950 dark:text-zinc-50">
          {t("settings_title")}
        </h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
          {t("settings_subtitle")}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex items-center space-x-2 border-b border-zinc-200 dark:border-zinc-800 pb-px overflow-x-auto">
        {[
          { id: "profile", label: t("settings_tab_profile"), icon: User },
          { id: "appearance", label: t("settings_tab_appearance"), icon: Palette },
          { id: "preferences", label: t("settings_tab_preferences"), icon: Bell },
          { id: "danger", label: t("settings_tab_danger"), icon: Shield },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`flex items-center space-x-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? "border-zinc-900 text-zinc-900 dark:border-zinc-100 dark:text-zinc-100 font-semibold"
                  : "border-transparent text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab: Profile */}
      {activeTab === "profile" && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-6 space-y-6">
          {saveSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-400 text-xs flex items-center space-x-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{isPt ? "Perfil atualizado com sucesso" : "Profile updated successfully"}</span>
            </div>
          )}

          {saveError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}

          <form onSubmit={handleProfileSave} className="space-y-4">
            <div className="flex items-center space-x-4">
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file || !user) return;

                  if (!file.type.startsWith("image/")) {
                    setSaveError(isPt ? "Selecione um arquivo de imagem válido." : "Select a valid image file.");
                    return;
                  }
                  if (file.size > 5 * 1024 * 1024) {
                    setSaveError(isPt ? "A imagem deve ter no máximo 5 MB." : "Image size must not exceed 5 MB.");
                    return;
                  }

                  setUploadingPhoto(true);
                  setSaveError(null);
                  setSaveSuccess(false);
                  try {
                    const photoURL = await fileToResizedAvatarDataUrl(file);
                    await updateUserProfile({ photoURL });
                    setSaveSuccess(true);
                    toast.success(isPt ? "Foto atualizada" : "Photo updated");
                    setTimeout(() => setSaveSuccess(false), 3000);
                  } catch (err: any) {
                    const msg = err?.message || (isPt ? "Não foi possível atualizar a foto de perfil." : "Could not update profile photo.");
                    setSaveError(msg);
                    toast.error(isPt ? "Erro na foto" : "Photo error", msg);
                  } finally {
                    setUploadingPhoto(false);
                  }
                }}
              />

              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => photoInputRef.current?.click()}
                className="group relative w-14 h-14 rounded-full cursor-pointer disabled:cursor-wait disabled:opacity-70 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100"
                title={isPt ? "Alterar foto de perfil" : "Change profile photo"}
                aria-label={isPt ? "Alterar foto de perfil" : "Change profile photo"}
              >
                <img
                  src={
                    profile?.photoURL ||
                    user?.photoURL ||
                    getInitialsAvatar(username || "user")
                  }
                  alt="Avatar"
                  className="w-14 h-14 rounded-full border border-zinc-200 dark:border-zinc-700 bg-zinc-100 object-cover"
                />
                <span className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  {uploadingPhoto ? (
                    <Loader2 className="w-4 h-4 text-white animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4 text-white" />
                  )}
                </span>
              </button>

              <div>
                <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  {profile?.displayName || user?.displayName || (isPt ? "Usuário" : "User")}
                </p>
                {user?.email && <p className="text-[11px] text-zinc-400 font-mono">{user.email}</p>}
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  className="mt-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white cursor-pointer disabled:cursor-wait"
                >
                  {uploadingPhoto
                    ? (isPt ? "Enviando..." : "Uploading...")
                    : (isPt ? "Alterar foto" : "Change photo")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {isPt ? "Nome de Exibição" : "Display Name"}
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                    {isPt ? "Nome de Usuário" : "Username"}
                  </label>
                  {usernameStatus === "valid" && (
                    <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">{isPt ? "Formato válido" : "Valid format"}</span>
                  )}
                  {(usernameStatus === "taken" || usernameStatus === "invalid") && (
                    <span className="text-[10px] font-mono text-rose-600 dark:text-rose-400">{usernameReason}</span>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) =>
                    setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1.5">
                {isPt ? "Biografia" : "Bio"}
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={isPt ? "Arquiteto(a) de software e mantenedor(a)..." : "Software architect and maintainer..."}
                className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 text-xs resize-none"
              />
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving || usernameStatus === "taken" || usernameStatus === "invalid"}
                className="px-4 py-2.5 rounded-xl bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-xs font-medium hover:opacity-90 cursor-pointer shadow-xs disabled:opacity-50"
              >
                {saving
                  ? (isPt ? "Salvando alterações..." : "Saving Changes...")
                  : (isPt ? "Salvar Perfil" : "Save Profile")}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tab: Appearance */}
      {activeTab === "appearance" && (
        <div className="space-y-6">
          {/* Language Selection */}
          <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-6 space-y-4">
            <div>
              <div className="flex items-center space-x-2">
                <Globe className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {t("settings_language")}
                </h3>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                {t("settings_language_desc")}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setLanguage("pt")}
                className={`p-4 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  language === "pt"
                    ? "border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-800/80 shadow-xs"
                    : "border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center space-x-3">
                  <span className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-200">PT</span>
                  <div className="text-left">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {t("settings_lang_pt")}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Interface totalmente em português
                    </p>
                  </div>
                </div>
                {language === "pt" && (
                  <Check className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setLanguage("en")}
                className={`p-4 rounded-xl border flex items-center justify-between cursor-pointer transition-all ${
                  language === "en"
                    ? "border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-800/80 shadow-xs"
                    : "border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center space-x-3">
                  <span className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center font-mono text-xs font-semibold text-zinc-700 dark:text-zinc-200">EN</span>
                  <div className="text-left">
                    <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {t("settings_lang_en")}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      English user interface
                    </p>
                  </div>
                </div>
                {language === "en" && (
                  <Check className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                )}
              </button>
            </div>
          </div>

          {/* Theme Mode */}
          <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {t("settings_theme")}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                {t("settings_theme_desc")}
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 pt-2">
              {[
                { id: "light", label: t("settings_theme_light"), icon: Sun },
                { id: "dark", label: t("settings_theme_dark"), icon: Moon },
                { id: "system", label: t("settings_theme_system"), icon: Laptop },
              ].map((themeItem) => {
                const Icon = themeItem.icon;
                const isCurrent = theme === themeItem.id;
                return (
                  <button
                    key={themeItem.id}
                    type="button"
                    onClick={() => setTheme(themeItem.id as ThemeMode)}
                    className={`p-4 rounded-xl border flex flex-col items-center justify-center space-y-2 cursor-pointer transition-all ${
                      isCurrent
                        ? "border-zinc-900 dark:border-zinc-100 bg-zinc-50 dark:bg-zinc-800/80 shadow-xs"
                        : "border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700"
                    }`}
                  >
                    <Icon className="w-5 h-5 text-zinc-700 dark:text-zinc-300" />
                    <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {themeItem.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Preferences */}
      {activeTab === "preferences" && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 p-6 space-y-4 divide-y divide-zinc-100 dark:divide-zinc-800">
          <div className="flex items-center justify-between gap-4 pb-4">
            <div>
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {isPt ? "Varredura Contínua com IA" : "Continuous AI Scan"}
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isPt
                  ? "Detecta automaticamente deriva de dependências e anomalias quando novos commits são registrados."
                  : "Automatically detect dependency drift and anomalies when new commits are logged."}
              </p>
            </div>
            <Switch
              id="pref-auto-analysis"
              checked={profile?.preferences?.autoAnalysis ?? true}
              onChange={(checked) => void handlePreferenceToggle("autoAnalysis", checked)}
            />
          </div>

          <div className="flex items-center justify-between gap-4 py-4">
            <div>
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {isPt ? "Resumo Evolutivo Semanal" : "Weekly Evolutionary Digest"}
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isPt
                  ? "Receba sínteses das alterações de código, regressões mitigadas e melhorias sugeridas."
                  : "Receive summaries of code modifications, resolved regressions, and potential savings."}
              </p>
            </div>
            <Switch
              id="pref-weekly-summary"
              checked={profile?.preferences?.weeklySummary ?? true}
              onChange={(checked) => void handlePreferenceToggle("weeklySummary", checked)}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-4">
            <div>
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {isPt ? "Recursos Experimentais" : "Experimental Features"}
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isPt
                  ? "Visualize comparações avançadas de AST e formulação assistida de hipóteses arquiteturais."
                  : "Preview next-generation AST dependency diffing and autonomous hypothesis formulation."}
              </p>
            </div>
            <Switch
              id="pref-experimental"
              checked={profile?.preferences?.experimentalFeatures ?? false}
              onChange={(checked) => void handlePreferenceToggle("experimentalFeatures", checked)}
            />
          </div>
        </div>
      )}

      {/* Tab: Danger Zone */}
      {activeTab === "danger" && (
        <div className="rounded-2xl border border-rose-200/80 dark:border-rose-950/80 bg-white dark:bg-zinc-900/40 p-6 space-y-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-zinc-100 dark:border-zinc-800">
            <div>
              <h4 className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                {currentProject
                  ? (isPt ? `Excluir Projeto Atual (${currentProject.name})` : `Delete Current Project (${currentProject.name})`)
                  : (isPt ? "Nenhum Projeto Selecionado" : "No Project Selected")}
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isPt
                  ? "Remove permanentemente os registros de telemetria, grafo racional e insights deste projeto."
                  : "Permanently removes telemetry records, rationale graph, and insights for this project."}
              </p>
            </div>
            <button
              type="button"
              disabled={!currentProject}
              onClick={() => setShowDeleteProjectConfirm(true)}
              className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/30 text-xs font-medium cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              {isPt ? "Excluir Projeto" : "Delete Project"}
            </button>
          </div>

          <div className="flex items-center justify-between gap-4">
            <div>
              <h4 className="text-xs font-semibold text-rose-700 dark:text-rose-400">
                {isPt ? "Excluir Conta e Perfil do Usuário" : "Delete User Account & Profile"}
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {isPt
                  ? "Exclui permanentemente sua conta AFTER, o perfil e os projetos e dados vinculados."
                  : "Permanently deletes your AFTER account, profile, and linked projects and data."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowDeleteAccountConfirm(true)}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer shrink-0"
            >
              {isPt ? "Excluir Conta" : "Delete Account"}
            </button>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Project */}
      {showDeleteProjectConfirm && currentProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-6 space-y-4">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {isPt ? `Excluir o projeto "${currentProject.name}"?` : `Delete project "${currentProject.name}"?`}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {isPt
                ? "Esta ação não pode ser desfeita. Todos os eventos e insights registrados para este projeto serão removidos."
                : "This action cannot be undone. All recorded events and insights for this project will be deleted."}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                disabled={deletingProject}
                onClick={() => setShowDeleteProjectConfirm(false)}
                className="px-3 py-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer"
              >
                {isPt ? "Cancelar" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={deletingProject}
                onClick={async () => {
                  setDeletingProject(true);
                  try {
                    await deleteCurrentProject();
                    setShowDeleteProjectConfirm(false);
                    toast.success(isPt ? "Projeto excluído" : "Project deleted");
                  } catch (err: any) {
                    toast.error(isPt ? "Falha ao excluir projeto" : "Failed to delete project", err?.message || String(err));
                  } finally {
                    setDeletingProject(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {deletingProject ? (isPt ? "Excluindo..." : "Deleting...") : (isPt ? "Confirmar Exclusão" : "Confirm Delete")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Account */}
      {showDeleteAccountConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-6 space-y-4">
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {isPt ? `Excluir conta @${profile?.username || user?.login || "usuário"}?` : `Delete account @${profile?.username || user?.login || "user"}?`}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {isPt
                ? "Esta ação é irreversível: sua conta, perfil, projetos salvos e dados vinculados serão excluídos."
                : "This is permanent: your account, profile, saved projects, and linked data will be deleted."}
            </p>
            <div className="flex justify-end space-x-2 pt-2">
              <button
                type="button"
                disabled={deletingAccount}
                onClick={() => setShowDeleteAccountConfirm(false)}
                className="px-3 py-2 text-xs text-zinc-600 dark:text-zinc-400 cursor-pointer"
              >
                {isPt ? "Cancelar" : "Cancel"}
              </button>
              <button
                type="button"
                disabled={deletingAccount}
                onClick={async () => {
                  setDeletingAccount(true);
                  try {
                    await deleteUserAccount();
                    setShowDeleteAccountConfirm(false);
                  } catch (err: any) {
                    toast.error(isPt ? "Falha ao excluir conta" : "Failed to delete account", err?.message || String(err));
                  } finally {
                    setDeletingAccount(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {deletingAccount ? (isPt ? "Excluindo..." : "Deleting...") : (isPt ? "Confirmar Exclusão" : "Confirm Delete Account")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

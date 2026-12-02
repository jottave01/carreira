import React, { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import {
  AuthSession,
  signInWithEmailPassword,
  validateLoginCredentials,
} from '../../services/authService';
import { isOnlineMode } from '../../services/supabaseClient';
import { MOTION_DURATIONS, MOTION_EASINGS } from '../../motion/tokens';
import maracanaCristoHeroImg from '../../assets/images/maracana_flamengo_cristo_aerial_1796091912371.jpg';

export const MARACANA_CRISTO_HERO_IMG = maracanaCristoHeroImg;
export const BRASILEIRAO_TROPHY_ICON = '/assets/aistudio/image_382b0f59.png';

interface LoginScreenProps {
  onAuthenticated: (session: AuthSession) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onAuthenticated }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    const check = validateLoginCredentials(email, password);
    setEmailError(check.emailError ?? null);
    setPasswordError(check.passwordError ?? null);
    if (!check.valid) return;

    setSubmitting(true);
    try {
      const result = await signInWithEmailPassword(email, password);
      if (!result.ok || !result.session) {
        setFormError(result.error ?? 'Não foi possível entrar. Verifique seus dados.');
        return;
      }
      onAuthenticated(result.session);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="login-screen"
      className="relative min-h-screen w-full overflow-x-hidden bg-gradient-to-br from-[#07160f] via-[#0c2317] to-[#06101b] text-white flex flex-col justify-between"
    >
      {/* Full-bleed Aerial Maracanã Flamengo Matchday + Cristo Redentor Backdrop */}
      {!heroImgFailed && (
        <img
          src={MARACANA_CRISTO_HERO_IMG}
          alt="Vista aérea do Maracanã lotado em dia de jogo do Flamengo com o Cristo Redentor ao fundo no Rio de Janeiro"
          referrerPolicy="no-referrer"
          onError={() => setHeroImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01]"
        />
      )}

      {/* Measured contrast scrim keeping Maracanã pitch & Cristo Redentor vivid while ensuring crisp text contrast */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(108deg, rgba(6,16,12,0.84) 0%, rgba(6,16,12,0.52) 45%, rgba(6,16,12,0.28) 100%)',
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(6,14,18,0.30) 0%, rgba(6,14,18,0.04) 36%, rgba(6,14,12,0.62) 100%)',
        }}
      />

      {/* Minimal Top Brand Header */}
      <header className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 pt-4 sm:pt-6 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/95 p-1.5 shadow-lg ring-1 ring-amber-400/50 flex items-center justify-center shrink-0">
            <img
              src={BRASILEIRAO_TROPHY_ICON}
              alt="Taça do Brasileirão"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain block"
            />
          </div>
          <span className="font-display text-2xl font-extrabold tracking-wide whitespace-nowrap">
            SÉRIE A 2026
          </span>
        </div>

        <span
          data-testid="connection-status-pill"
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold border whitespace-nowrap ${
            isOnlineMode()
              ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
              : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              isOnlineMode() ? 'bg-emerald-400' : 'bg-amber-400'
            }`}
          />
          <span>
            {isOnlineMode() ? 'Online · Supabase' : 'Offline · Configure VITE_* na Vercel'}
          </span>
        </span>
      </header>

      {/* Main Split Stage: Left Brand Identity + Right Email/Password Login Form */}
      <main className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 py-4 sm:py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-10 items-center">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATIONS.slow, ease: MOTION_EASINGS.enter }}
          className="lg:col-span-7 max-w-xl space-y-3 sm:space-y-5"
        >
          <div className="space-y-1.5 sm:space-y-2">
            <p className="text-xs font-semibold tracking-[0.16em] text-amber-300">
              Temporada Oficial · 20 Clubes · 38 Rodadas
            </p>
            <h1 className="font-display text-5xl sm:text-6xl lg:text-7xl font-extrabold leading-[0.94] tracking-tight text-white [text-wrap:balance]">
              BRASILEIRÃO 2026
              <span className="block text-amber-400">MODO CARREIRA</span>
            </h1>
          </div>

          <p className="text-sm sm:text-lg text-white/85 leading-relaxed max-w-lg">
            Entre com sua conta de técnico para acessar suas ligas multiplayer, gerenciar seu elenco e disputar cada rodada ao vivo.
          </p>
        </motion.div>

        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASINGS.enter }}
          aria-labelledby="login-heading"
          className="lg:col-span-5 w-full max-w-md lg:max-w-none lg:ml-auto rounded-2xl bg-[#08150f]/86 backdrop-blur-md border border-white/15 p-5 sm:p-8 shadow-2xl space-y-4 sm:space-y-6"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-xl bg-white/95 p-1.5 shadow-md ring-1 ring-amber-400/50 flex items-center justify-center shrink-0">
              <img
                src={BRASILEIRAO_TROPHY_ICON}
                alt="Troféu Brasileirão"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain block"
              />
            </div>
            <div className="min-w-0">
              <h2
                id="login-heading"
                className="font-display text-3xl font-extrabold leading-none tracking-tight text-white"
              >
                Acessar Conta
              </h2>
              <p className="text-xs text-white/70 mt-1">
                Entre com seu e-mail e senha cadastrados
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-white/90"
              >
                E-mail
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-white/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  placeholder="tecnico@clube.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (emailError) setEmailError(null);
                    if (formError) setFormError(null);
                  }}
                  aria-invalid={Boolean(emailError)}
                  aria-describedby={emailError ? 'login-email-error' : undefined}
                  className={`w-full min-h-[46px] pl-10 pr-3.5 rounded-xl bg-white/8 border text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 transition-colors ${
                    emailError
                      ? 'border-red-400/80 focus:ring-red-400/40'
                      : 'border-white/15 focus:border-amber-400/70 focus:ring-amber-400/30'
                  }`}
                />
              </div>
              {emailError && (
                <p id="login-email-error" role="alert" className="text-xs font-medium text-red-300">
                  {emailError}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-white/90"
              >
                Senha
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-white/55 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Digite sua senha"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                    if (formError) setFormError(null);
                  }}
                  aria-invalid={Boolean(passwordError)}
                  aria-describedby={passwordError ? 'login-password-error' : undefined}
                  className={`w-full min-h-[46px] pl-10 pr-11 rounded-xl bg-white/8 border text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 transition-colors ${
                    passwordError
                      ? 'border-red-400/80 focus:ring-red-400/40'
                      : 'border-white/15 focus:border-amber-400/70 focus:ring-amber-400/30'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-white/65 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordError && (
                <p id="login-password-error" role="alert" className="text-xs font-medium text-red-300">
                  {passwordError}
                </p>
              )}
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-red-500/15 border border-red-400/40 px-3.5 py-2.5 text-xs font-medium text-red-200"
              >
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              data-testid="login-submit-btn"
              className="w-full min-h-[48px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-[#111814] font-bold text-base inline-flex items-center justify-center gap-2 shadow-xl transition-transform active:scale-[0.98] whitespace-nowrap cursor-pointer"
            >
              <span>{submitting ? 'Entrando...' : 'Entrar'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </form>

          <p className="pt-3 border-t border-white/10 text-xs text-white/60 leading-relaxed">
            Seu apelido de técnico será vinculado automaticamente pelo seu perfil no Supabase.
          </p>
        </motion.section>
      </main>

      {/* Quiet Single-Line Bottom Safe Margin Footer */}
      <footer className="relative z-10 max-w-7xl w-full mx-auto px-5 sm:px-8 pb-6 flex flex-wrap items-center justify-between gap-3 text-xs text-white/65">
        <span>Brasileirão Série A 2026 · Modo Carreira Multiplayer</span>
        <span>Autenticação preparada para Supabase</span>
      </footer>
    </div>
  );
};

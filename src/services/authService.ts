import { getSupabaseClient, isOnlineMode, isSupabaseConfigured } from './supabaseClient';

export interface AuthSession {
  userId: string;
  email: string;
  nickname: string | null;
  provider: 'supabase' | 'local';
  signedInAt: number;
}

export interface LoginValidationResult {
  valid: boolean;
  emailError?: string;
  passwordError?: string;
}

export interface SignInResult {
  ok: boolean;
  session?: AuthSession;
  error?: string;
}

const AUTH_STORAGE_KEY = 'br26_auth_session_v1';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateLoginCredentials(
  email: string,
  password: string
): LoginValidationResult {
  const cleanEmail = normalizeEmail(email);
  let emailError: string | undefined;
  let passwordError: string | undefined;

  if (!cleanEmail) {
    emailError = 'Informe seu e-mail para entrar.';
  } else if (!EMAIL_REGEX.test(cleanEmail)) {
    emailError = 'Informe um endereço de e-mail válido.';
  }

  if (!password) {
    passwordError = 'Informe sua senha.';
  } else if (password.length < 6) {
    passwordError = 'A senha deve ter pelo menos 6 caracteres.';
  }

  return {
    valid: !emailError && !passwordError,
    emailError,
    passwordError,
  };
}

function createDeterministicLocalId(email: string): string {
  let hash = 2166136261;
  for (let i = 0; i < email.length; i += 1) {
    hash ^= email.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `local_${(hash >>> 0).toString(16)}`;
}

export function getStoredAuthSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed.email !== 'string' || typeof parsed.userId !== 'string') {
      return null;
    }
    const provider: 'supabase' | 'local' = parsed.provider === 'supabase' ? 'supabase' : 'local';
    if (isOnlineMode() && provider !== 'supabase') {
      return null;
    }
    return {
      userId: parsed.userId,
      email: parsed.email,
      nickname: typeof parsed.nickname === 'string' ? parsed.nickname : null,
      provider,
      signedInAt: typeof parsed.signedInAt === 'number' ? parsed.signedInAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function persistAuthSession(session: AuthSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(AUTH_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

/**
 * Restores active session from Supabase Auth when configured, or from localStorage otherwise.
 */
export async function restoreAuthSession(): Promise<AuthSession | null> {
  if (isOnlineMode() || isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        if (user && user.email) {
          const metaNick =
            typeof user.user_metadata?.nickname === 'string' && user.user_metadata.nickname.trim()
              ? user.user_metadata.nickname.trim()
              : null;
          const session: AuthSession = {
            userId: user.id,
            email: user.email,
            nickname: metaNick,
            provider: 'supabase',
            signedInAt: Date.now(),
          };
          persistAuthSession(session);
          return session;
        }
        persistAuthSession(null);
        return null;
      } catch {
        if (isOnlineMode()) {
          persistAuthSession(null);
          return null;
        }
        return getStoredAuthSession();
      }
    }
    if (isOnlineMode()) {
      persistAuthSession(null);
      return null;
    }
  }
  return getStoredAuthSession();
}

/**
 * Authenticates via Supabase Auth (`signInWithPassword`) when backend credentials are configured,
 * or creates a validated local session while Supabase is not yet connected.
 * Nickname will be resolved from the Supabase user profile / metadata once provisioned.
 */
export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<SignInResult> {
  const validation = validateLoginCredentials(email, password);
  if (!validation.valid) {
    return {
      ok: false,
      error: validation.emailError ?? validation.passwordError ?? 'Credenciais inválidas.',
    };
  }

  const cleanEmail = normalizeEmail(email);

  if (isOnlineMode() || isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    if (!supabase) {
      return {
        ok: false,
        error: 'Autenticação online indisponível. Verifique as chaves do Supabase.',
      };
    }
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error || !data.user) {
        return {
          ok: false,
          error:
            error?.message === 'Invalid login credentials'
              ? 'E-mail ou senha incorretos.'
              : error?.message || 'Não foi possível autenticar no servidor.',
        };
      }

      const metaNick =
        typeof data.user.user_metadata?.nickname === 'string' &&
        data.user.user_metadata.nickname.trim()
          ? data.user.user_metadata.nickname.trim()
          : null;

      const session: AuthSession = {
        userId: data.user.id,
        email: data.user.email ?? cleanEmail,
        nickname: metaNick,
        provider: 'supabase',
        signedInAt: Date.now(),
      };
      persistAuthSession(session);
      return { ok: true, session };
    } catch {
      return {
        ok: false,
        error: 'Falha de rede ao autenticar no servidor.',
      };
    }
  }

  // Solo/offline local mode ONLY (blocked whenever Supabase / VITE_ONLINE_MODE is active)
  const localSession: AuthSession = {
    userId: createDeterministicLocalId(cleanEmail),
    email: cleanEmail,
    nickname: null,
    provider: 'local',
    signedInAt: Date.now(),
  };
  persistAuthSession(localSession);
  return { ok: true, session: localSession };
}

export async function signOutAuthSession(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Proceed with local cleanup even if network signOut fails
      }
    }
  }
  persistAuthSession(null);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem('br26_active_career_id_v3');
      window.localStorage.removeItem('br26_careers_index_v3');
    } catch {
      // ignore storage errors
    }
  }
}

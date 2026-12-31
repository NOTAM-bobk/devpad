import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AuthSession } from "../../shared/auth";
import { clearLocalDevice } from "../lib/auth/device";
import {
  AUTH_EXPIRED_EVENT,
  getSession,
  signOutAccount,
  subscribeSession,
  syncSessionFromStorage,
} from "../lib/auth/session";

interface AuthContextValue {
  session: AuthSession | null;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(() => getSession());

  useEffect(() => {
    const refresh = () => setSession(syncSessionFromStorage());
    const unsubscribe = subscribeSession(refresh);
    const onExpired = () => {
      void (async () => {
        await clearLocalDevice();
        setSession(null);
        window.location.assign("/");
      })();
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => {
      unsubscribe();
      window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
    };
  }, []);

  const signOut = useCallback(async () => {
    await signOutAccount();
    await clearLocalDevice();
    window.location.assign("/");
  }, []);

  const value = useMemo(() => ({ session, signOut }), [session, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}

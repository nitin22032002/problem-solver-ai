"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { apiClient, tokenStorage } from "@/lib/api";
import type {
  LoginPayload,
  RegisterPayload,
  UserPreferences,
  UserProfile,
} from "@/types/api";

interface AuthContextValue {
  user: UserProfile | null;
  preferences: UserPreferences | null;
  loading: boolean;
  login: (payload: LoginPayload) => Promise<void>;
  register: (payload: RegisterPayload) => Promise<void>;
  logout: () => Promise<void>;
  refreshSessionUser: () => Promise<void>;
  setUser: (user: UserProfile | null) => void;
  setPreferences: (prefs: UserPreferences | null) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshSessionUser = useCallback(async () => {
    if (!tokenStorage.getAccessToken() && !tokenStorage.getRefreshToken()) {
      setUser(null);
      setPreferences(null);
      setLoading(false);
      return;
    }
    try {
      const [me, prefs] = await Promise.all([
        apiClient.getMe(),
        apiClient.getPreferences(),
      ]);
      setUser(me);
      setPreferences(prefs);
    } catch {
      tokenStorage.clear();
      setUser(null);
      setPreferences(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSessionUser();
  }, [refreshSessionUser]);

  const login = useCallback(async (payload: LoginPayload) => {
    const auth = await apiClient.login(payload);
    setUser(auth.user);
    const prefs = await apiClient.getPreferences();
    setPreferences(prefs);
  }, []);

  const register = useCallback(async (payload: RegisterPayload) => {
    const auth = await apiClient.register(payload);
    setUser(auth.user);
    const prefs = await apiClient.getPreferences();
    setPreferences(prefs);
  }, []);

  const logout = useCallback(async () => {
    await apiClient.logout();
    setUser(null);
    setPreferences(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        preferences,
        loading,
        login,
        register,
        logout,
        refreshSessionUser,
        setUser,
        setPreferences,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

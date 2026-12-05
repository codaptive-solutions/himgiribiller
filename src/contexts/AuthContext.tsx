import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "@/integrations/supabase/client";

export interface UserProfile {
  user_id: string;
  full_name: string | null;
  phone: string | null;
  email: string | null;
  company_name: string | null;
  gstin: string | null;
  approval_status: "pending" | "approved" | "rejected";
  step_rate: number;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  loading: boolean;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signUpWithInviteKey: (payload: {
    email: string;
    password: string;
    full_name: string;
    phone?: string;
    company_name: string;
    gstin?: string;
    address?: string;
    invite_key: string;
  }) => Promise<{ error: Error | null }>;
  signInWithPhone: (phone: string) => Promise<{ error: Error | null }>;
  verifyPhoneOtp: (phone: string, token: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async (uid: string) => {
    if (!isSupabaseConfigured) return;
    try {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", uid)
        .maybeSingle();
      if (data) {
        setProfile(data as UserProfile);
      }
    } catch {
      // ignore if profile hasn't been created yet
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      let activeSession = data.session;
      const expiresAtMs = (activeSession?.expires_at ?? 0) * 1000;
      if (activeSession && expiresAtMs > 0 && expiresAtMs < Date.now() + 30_000) {
        const refreshed = await supabase.auth.refreshSession();
        if (!mounted) return;
        activeSession = refreshed.data.session ?? null;
      }
      setSession(activeSession);
      setUser(activeSession?.user ?? null);
      if (activeSession?.user) {
        loadProfile(activeSession.user.id);
      }
      setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? new Error(error.message) : null };
  };

  const signUpWithInviteKey = async (payload: {
    email: string;
    password: string;
    full_name: string;
    phone?: string;
    company_name: string;
    gstin?: string;
    address?: string;
    invite_key: string;
  }) => {
    const { data, error } = await supabase.functions.invoke("register-partner", {
      body: payload,
    });
    if (error) {
      return { error: new Error(error.message) };
    }
    if (data?.error) {
      return { error: new Error(data.error) };
    }
    return await signIn(payload.email, payload.password);
  };

  const signInWithPhone = async (phone: string) => {
    const formatted = phone.trim().startsWith("+") ? phone.trim() : `+91${phone.trim()}`;
    const { error } = await supabase.auth.signInWithOtp({ phone: formatted });
    return { error: error ? new Error(error.message) : null };
  };

  const verifyPhoneOtp = async (phone: string, token: string) => {
    const formatted = phone.trim().startsWith("+") ? phone.trim() : `+91${phone.trim()}`;
    const { error } = await supabase.auth.verifyOtp({
      phone: formatted,
      token: token.trim(),
      type: "sms",
    });
    return { error: error ? new Error(error.message) : null };
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
  };

  const refreshProfile = async () => {
    if (user?.id) await loadProfile(user.id);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        loading,
        isConfigured: isSupabaseConfigured,
        signIn,
        signUpWithInviteKey,
        signInWithPhone,
        verifyPhoneOtp,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

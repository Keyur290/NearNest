import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "./supabase";

/**
 * @typedef {Object} AppContextValue
 * @property {any} session
 * @property {any} profile
 * @property {(next: any) => void} setProfile
 * @property {boolean} loading
 * @property {boolean} supabaseConfigured
 */

/** @type {import("react").Context<AppContextValue | null>} */
const Context = createContext(null);

export function AppProvider({ children }) {
  const [session, setSession] = useState(/** @type {any} */ (null));
  const [profile, setProfile] = useState(/** @type {any} */ (null));
  const [loading, setLoading] = useState(() => Boolean(supabase));

  useEffect(() => {
    if (!supabase) return;

    let active = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) console.error("Session error:", error.message);
      setSession(data?.session ?? null);
      if (!data?.session) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (!nextSession) {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session || !supabase) return;

    let active = true;

    async function loadProfile() {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", session.user.id)
          .maybeSingle();

        if (error) throw error;

        if (active) {
          if (data) {
            setProfile(data);
          } else {
            const metadata = session.user.user_metadata || {};
            const initialProfile = {
              id: session.user.id,
              name: metadata.name || session.user.email?.split("@")[0] || "NearNest member",
              username: null,
              bio: "",
              city: null,
              neighbourhood: null,
            };

            const { data: created, error: createError } = await supabase
              .from("profiles")
              .upsert(initialProfile, { onConflict: "id" })
              .select()
              .single();

            if (createError) throw createError;
            if (active) setProfile(created);
          }
        }
      } catch (error) {
        console.error("Profile loading failed:", error?.message || error);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();

    return () => {
      active = false;
    };
  }, [session]);

  return (
    <Context.Provider
      value={{
        session,
        profile,
        setProfile,
        loading,
        supabaseConfigured: Boolean(supabase),
      }}
    >
      {children}
    </Context.Provider>
  );
}

/** @returns {AppContextValue} */
export function useApp() {
  const value = useContext(Context);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}

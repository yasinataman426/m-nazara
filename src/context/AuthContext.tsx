import React, { createContext, useContext, useState, useEffect } from 'react';
import type { User, UserRole, DebaterStatus } from '../types';
import { Database, mapAuthUserToUser } from '../database/database';
import { supabase } from '../database/supabaseClient';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password?: string) => Promise<{ success: boolean; message: string; code?: string }>;
  register: (
    username: string, 
    fullName: string, 
    phoneNumber: string, 
    email: string, 
    password: string,
    city: string, 
    age: number, 
    school: string, 
    role: UserRole, 
    status: DebaterStatus
  ) => Promise<{ success: boolean; message: string; code?: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    
    // Fallback safeguard: force stop loading after 1.5 seconds max under any circumstance
    const timeoutId = setTimeout(() => {
      if (isMounted) {
        setLoading(false);
      }
    }, 1500);

    const initSession = async () => {
      try {
        // Timeout wrapper for getSession to prevent Chromium lock hangs
        const sessionPromise = supabase.auth.getSession();
        const timeoutPromise = new Promise<{ data: { session: null }; error: Error }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null }, error: new Error('Session timeout') }), 1200)
        );

        const result = await Promise.race([sessionPromise, timeoutPromise]);
        const session = result?.data?.session;

        if (session?.user) {
          // Immediately set user from auth session metadata to unblock UI instantly
          if (isMounted) {
            setUser(mapAuthUserToUser(session.user));
            setLoading(false);
          }
          // Fetch latest profile asynchronously in background
          Database.fetchUserProfile(session.user.id).then((dbProfile) => {
            if (isMounted && dbProfile) {
              setUser(mapAuthUserToUser(session.user, dbProfile));
            }
          }).catch(console.error);
        } else {
          if (isMounted) {
            setUser(null);
            setLoading(false);
          }
        }
      } catch (error) {
        console.error("Session initialization error:", error);
        if (isMounted) {
          setUser(null);
          setLoading(false);
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    initSession();

    // Use synchronous callback without direct async/await to prevent Web Locks deadlocks in Chromium
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isMounted) return;
      if (session?.user) {
        setUser(mapAuthUserToUser(session.user));
        // Defer database fetch outside the auth lock thread
        setTimeout(() => {
          if (!isMounted) return;
          Database.fetchUserProfile(session.user.id).then((dbProfile) => {
            if (isMounted && dbProfile) {
              setUser(mapAuthUserToUser(session.user, dbProfile));
            }
          }).catch(console.error);
        }, 0);
      } else {
        setUser(null);
      }
      setLoading(false);
    });

    return () => {
      isMounted = false;
      clearTimeout(timeoutId);
      subscription.unsubscribe();
    };
  }, []);

  const login = async (email: string, password?: string) => {
    const result = await Database.login(email, password);
    // Explicitly update user here to avoid race condition with onAuthStateChange
    if (result.success && result.user) {
      setUser(result.user);
    }
    return { success: result.success, message: result.message, code: result.code };
  };

  const register = async (
    username: string, 
    fullName: string, 
    phoneNumber: string, 
    email: string, 
    password: string,
    city: string, 
    age: number, 
    school: string, 
    role: UserRole, 
    status: DebaterStatus
  ) => {
    const result = await Database.register(
      username, 
      fullName, 
      phoneNumber, 
      email, 
      password,
      city, 
      age, 
      school, 
      role, 
      status
    );
    if (result.success && result.user) {
      setUser(result.user);
    }
    return { success: result.success, message: result.message, code: result.code };
  };

  const logout = async () => {
    await Database.logout();
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

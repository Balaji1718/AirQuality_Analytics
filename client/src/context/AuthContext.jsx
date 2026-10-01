import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import authService from "../services/authService";
import { tokenStorage } from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Clear authentication session
  const clearSession = useCallback(() => {
    tokenStorage.clearAccessToken();
    sessionStorage.removeItem("bs_refresh_token");
    setUser(null);
  }, []);

  // Set up auth failure callback for the api interceptor
  useEffect(() => {
    tokenStorage.setOnAuthFailed(() => {
      clearSession();
    });
  }, [clearSession]);

  // Refresh active session using stored refresh token
  const refreshSession = useCallback(async () => {
    try {
      const storedRefreshToken = sessionStorage.getItem("bs_refresh_token");
      if (!storedRefreshToken) {
        clearSession();
        return null;
      }

      const data = await authService.refresh(storedRefreshToken);
      if (data && data.accessToken) {
        tokenStorage.setAccessToken(data.accessToken);
        if (data.refreshToken) {
          sessionStorage.setItem("bs_refresh_token", data.refreshToken);
        }

        // Fetch current profile with new access token
        const profile = await authService.getCurrentUser();
        if (profile?.user) {
          setUser(profile.user);
          return profile.user;
        }
      }
      clearSession();
      return null;
    } catch (err) {
      clearSession();
      return null;
    }
  }, [clearSession]);

  // On mount: attempt to restore existing session
  useEffect(() => {
    let isMounted = true;

    const initAuth = async () => {
      try {
        const storedRefreshToken = sessionStorage.getItem("bs_refresh_token");
        if (!storedRefreshToken) {
          if (isMounted) setIsLoading(false);
          return;
        }

        // Attempt refresh
        const refreshedUser = await refreshSession();
        if (!isMounted) return;

        if (!refreshedUser) {
          clearSession();
        }
      } catch (err) {
        if (isMounted) clearSession();
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    initAuth();

    return () => {
      isMounted = false;
    };
  }, [refreshSession, clearSession]);

  // Login handler
  const login = async ({ email, password }) => {
    setIsLoading(true);
    try {
      const data = await authService.login({ email, password });
      if (data.accessToken) {
        tokenStorage.setAccessToken(data.accessToken);
      }
      if (data.refreshToken) {
        sessionStorage.setItem("bs_refresh_token", data.refreshToken);
      }
      if (data.user) {
        setUser(data.user);
      }
      return { success: true, user: data.user };
    } catch (err) {
      clearSession();
      const message = err.response?.data?.error || err.message || "Login failed";
      throw new Error(message);
    } finally {
      setIsLoading(false);
    }
  };

  // Register handler
  const register = async ({ email, password, name, role = "user" }) => {
    setIsLoading(true);
    try {
      const data = await authService.register({ email, password, name, role });
      // If registration succeeds without auto-login, user can proceed to login
      return { success: true, user: data.user };
    } catch (err) {
      const message = err.response?.data?.error || err.message || "Registration failed";
      throw new Error(message);
    } finally {
      setIsLoading(false);
    }
  };

  // Logout handler
  const logout = async () => {
    try {
      const storedRefreshToken = sessionStorage.getItem("bs_refresh_token");
      if (storedRefreshToken) {
        await authService.logout(storedRefreshToken);
      }
    } catch (err) {
      // Ignore backend logout errors and clear client session anyway
    } finally {
      clearSession();
    }
  };

  const value = {
    user,
    isAuthenticated: Boolean(user),
    isLoading,
    login,
    register,
    logout,
    refreshSession
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export default AuthContext;

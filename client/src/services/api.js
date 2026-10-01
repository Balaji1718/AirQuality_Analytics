import axios from "axios";

const API_BASE_URL = process.env.REACT_APP_API_BASE_URL || (process.env.NODE_ENV === "production" ? "" : "http://localhost:5000");

// In-memory token storage (never logged)
let inMemoryAccessToken = null;
let onAuthFailedCallback = null;

// Queue and lock for single-flight refresh
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach(prom => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

/**
 * Access token memory manager
 */
export const tokenStorage = {
  getAccessToken: () => inMemoryAccessToken,
  setAccessToken: (token) => {
    inMemoryAccessToken = token;
  },
  clearAccessToken: () => {
    inMemoryAccessToken = null;
  },
  // Register callback to notify AuthContext when session is definitively invalid
  setOnAuthFailed: (cb) => {
    onAuthFailedCallback = cb;
  }
};

/**
 * Centralized Axios instance
 */
export const api = axios.create({
  baseURL: API_BASE_URL
});

// REQUEST INTERCEPTOR: Attach Authorization header if access token exists
api.interceptors.request.use(
  (config) => {
    const token = tokenStorage.getAccessToken();
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// RESPONSE INTERCEPTOR: Handle 401 with single-flight token refresh
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Only attempt refresh on 401, if not already retried, and not on auth endpoints themselves
    if (
      error.response?.status === 401 &&
      originalRequest &&
      !originalRequest._retry &&
      !originalRequest.url?.includes("/api/auth/login") &&
      !originalRequest.url?.includes("/api/auth/register") &&
      !originalRequest.url?.includes("/api/auth/refresh")
    ) {
      if (isRefreshing) {
        // Enqueue this request while refresh is in flight
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest._retry = true;
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        // Read refresh token from sessionStorage
        const storedRefreshToken = sessionStorage.getItem("bs_refresh_token");
        if (!storedRefreshToken) {
          throw new Error("No refresh token available");
        }

        // Call refresh endpoint directly using raw axios to avoid interceptor recursion
        const refreshResponse = await axios.post(`${API_BASE_URL}/api/auth/refresh`, {
          refreshToken: storedRefreshToken
        });

        const { accessToken: newAccessToken, refreshToken: newRefreshToken } = refreshResponse.data;
        if (!newAccessToken) {
          throw new Error("Invalid refresh response");
        }

        tokenStorage.setAccessToken(newAccessToken);
        if (newRefreshToken) {
          sessionStorage.setItem("bs_refresh_token", newRefreshToken);
        }

        // Notify queued requests with new token
        processQueue(null, newAccessToken);

        // Retry original request
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        // Refresh failed: clear state and reject queue
        tokenStorage.clearAccessToken();
        sessionStorage.removeItem("bs_refresh_token");
        processQueue(refreshError, null);

        if (typeof onAuthFailedCallback === "function") {
          onAuthFailedCallback();
        }

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;

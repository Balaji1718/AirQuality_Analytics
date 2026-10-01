import api from "./api";

export const authService = {
  /**
   * Register a new user
   */
  register: async ({ email, password, name, role = "user" }) => {
    const response = await api.post("/api/auth/register", { email, password, name, role });
    return response.data;
  },

  /**
   * Login user with email and password
   */
  login: async ({ email, password }) => {
    const response = await api.post("/api/auth/login", { email, password });
    return response.data;
  },

  /**
   * Refresh token
   */
  refresh: async (refreshToken) => {
    const response = await api.post("/api/auth/refresh", { refreshToken });
    return response.data;
  },

  /**
   * Logout user by revoking the refresh token
   */
  logout: async (refreshToken) => {
    const response = await api.post("/api/auth/logout", { refreshToken });
    return response.data;
  },

  /**
   * Get current authenticated user profile
   */
  getCurrentUser: async () => {
    const response = await api.get("/api/auth/me");
    return response.data;
  }
};

export default authService;

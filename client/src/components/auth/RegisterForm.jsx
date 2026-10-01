import React, { useState } from "react";
import { useAuth } from "../../context/AuthContext";

export default function RegisterForm({ onSwitchToLogin, onSuccess }) {
  const { register } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("user");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");

    if (!name || name.trim().length < 2) {
      setError("Please enter your name (at least 2 characters)");
      return;
    }
    if (!email || !email.includes("@")) {
      setError("Please enter a valid email address");
      return;
    }
    if (!password || password.length < 8) {
      setError("Password must be at least 8 characters long");
      return;
    }

    setLoading(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password, role });
      if (onSuccess) onSuccess();
    } catch (err) {
      setError(err.message || "Registration failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      {error && (
        <div style={{
          backgroundColor: "#fef2f2",
          border: "1px solid #fecaca",
          color: "#b91c1c",
          padding: "10px 14px",
          borderRadius: "8px",
          fontSize: "13px"
        }}>
          {error}
        </div>
      )}

      <div>
        <label style={{ display: "block", fontSize: "13px", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
          Full Name
        </label>
        <input
          type="text"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Jane Doe"
          disabled={loading}
          style={{
            width: "100%",
            padding: "9px 12px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            fontSize: "14px"
          }}
        />
      </div>

      <div>
        <label style={{ display: "block", fontSize: "13px", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
          Email
        </label>
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@example.com"
          disabled={loading}
          style={{
            width: "100%",
            padding: "9px 12px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            fontSize: "14px"
          }}
        />
      </div>

      <div>
        <label style={{ display: "block", fontSize: "13px", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
          Password (min 8 chars)
        </label>
        <input
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          disabled={loading}
          style={{
            width: "100%",
            padding: "9px 12px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            fontSize: "14px"
          }}
        />
      </div>

      <div>
        <label style={{ display: "block", fontSize: "13px", fontWeight: "600", color: "#334155", marginBottom: "4px" }}>
          Role
        </label>
        <select
          value={role}
          onChange={(e) => setRole(e.target.value)}
          disabled={loading}
          style={{
            width: "100%",
            padding: "9px 12px",
            borderRadius: "8px",
            border: "1px solid #cbd5e1",
            fontSize: "14px",
            backgroundColor: "#fff"
          }}
        >
          <option value="user">User (Standard Access)</option>
          <option value="analyst">Analyst (Data Analysis)</option>
          <option value="admin">Administrator</option>
        </select>
      </div>

      <button
        type="submit"
        disabled={loading}
        style={{
          width: "100%",
          padding: "11px",
          marginTop: "6px",
          borderRadius: "8px",
          backgroundColor: "#2563eb",
          color: "#ffffff",
          fontWeight: "600",
          fontSize: "15px",
          border: "none",
          cursor: loading ? "not-allowed" : "pointer",
          boxShadow: "0 2px 4px rgba(37,99,235,0.2)"
        }}
      >
        {loading ? "Registering..." : "Create Account"}
      </button>

      <div style={{ textAlign: "center", fontSize: "13px", color: "#64748b", marginTop: "4px" }}>
        Already have an account?{" "}
        <button
          type="button"
          onClick={onSwitchToLogin}
          style={{
            background: "none",
            border: "none",
            color: "#2563eb",
            fontWeight: "600",
            cursor: "pointer",
            padding: 0
          }}
        >
          Sign In
        </button>
      </div>
    </form>
  );
}

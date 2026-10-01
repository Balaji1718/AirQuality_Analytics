import React, { useState } from "react";
import LoginForm from "./LoginForm";
import RegisterForm from "./RegisterForm";

export default function AuthModal({ isOpen, onClose, initialMode = "login" }) {
  const [mode, setMode] = useState(initialMode);
  const [regSuccessMessage, setRegSuccessMessage] = useState("");

  if (!isOpen) return null;

  const handleRegisterSuccess = () => {
    setRegSuccessMessage("Registration successful! Please sign in with your credentials.");
    setMode("login");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "rgba(15, 23, 42, 0.5)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 2000,
        padding: "16px"
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "440px",
          backgroundColor: "#ffffff",
          borderRadius: "16px",
          boxShadow: "0 20px 40px rgba(15, 23, 42, 0.25)",
          border: "1px solid #dbe5f1",
          overflow: "hidden"
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "18px 24px",
          background: "linear-gradient(135deg, #eff6ff, #ecfeff)",
          borderBottom: "1px solid #e2e8f0"
        }}>
          <div>
            <h2 style={{ margin: 0, fontSize: "18px", fontWeight: "800", color: "#0f172a" }}>
              {mode === "login" ? "Sign In to BreatheSmart" : "Create Account"}
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: "#475569" }}>
              {mode === "login" ? "Access personalized air quality analytics" : "Join the air analytics community"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              background: "none",
              border: "none",
              fontSize: "24px",
              color: "#64748b",
              cursor: "pointer",
              padding: "0 4px",
              lineHeight: 1
            }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: "24px" }}>
          {regSuccessMessage && mode === "login" && (
            <div style={{
              backgroundColor: "#f0fdf4",
              border: "1px solid #bbf7d0",
              color: "#166534",
              padding: "10px 14px",
              borderRadius: "8px",
              fontSize: "13px",
              marginBottom: "16px"
            }}>
              {regSuccessMessage}
            </div>
          )}

          {mode === "login" ? (
            <LoginForm
              onSwitchToRegister={() => {
                setRegSuccessMessage("");
                setMode("register");
              }}
              onSuccess={onClose}
            />
          ) : (
            <RegisterForm
              onSwitchToLogin={() => setMode("login")}
              onSuccess={handleRegisterSuccess}
            />
          )}
        </div>
      </div>
    </div>
  );
}

import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "../../context/AuthContext";

export default function UserMenu() {
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  if (!user) return null;

  const roleBadgeColors = {
    admin: { bg: "#fee2e2", text: "#991b1b", border: "#fecaca" },
    analyst: { bg: "#fef3c7", text: "#92400e", border: "#fde68a" },
    user: { bg: "#e0f2fe", text: "#075985", border: "#bae6fd" }
  };

  const badgeStyle = roleBadgeColors[user.role] || roleBadgeColors.user;

  return (
    <div ref={menuRef} style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setMenuOpen(!menuOpen)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "6px 14px",
          borderRadius: "999px",
          border: "1px solid #cbd5e1",
          background: "#ffffff",
          cursor: "pointer",
          fontSize: "14px",
          fontWeight: "600",
          color: "#1e293b",
          boxShadow: "0 1px 3px rgba(0,0,0,0.06)"
        }}
      >
        <span style={{
          width: "24px",
          height: "24px",
          borderRadius: "50%",
          backgroundColor: "#2563eb",
          color: "#fff",
          display: "grid",
          placeItems: "center",
          fontSize: "12px",
          fontWeight: "700"
        }}>
          {user.name ? user.name.charAt(0).toUpperCase() : "U"}
        </span>
        <span>{user.name || user.email}</span>
        <span style={{ fontSize: "10px", color: "#64748b" }}>▼</span>
      </button>

      {menuOpen && (
        <div style={{
          position: "absolute",
          top: "calc(100% + 8px)",
          right: 0,
          width: "220px",
          backgroundColor: "#ffffff",
          borderRadius: "12px",
          boxShadow: "0 10px 25px rgba(15, 23, 42, 0.15)",
          border: "1px solid #e2e8f0",
          padding: "12px",
          zIndex: 1100,
          textAlign: "left"
        }}>
          <div style={{ borderBottom: "1px solid #f1f5f9", paddingBottom: "10px", marginBottom: "8px" }}>
            <div style={{ fontWeight: "700", fontSize: "14px", color: "#0f172a" }}>{user.name}</div>
            <div style={{ fontSize: "12px", color: "#64748b", wordBreak: "break-all" }}>{user.email}</div>
            <div style={{ marginTop: "6px" }}>
              <span style={{
                display: "inline-block",
                padding: "2px 8px",
                borderRadius: "4px",
                fontSize: "11px",
                fontWeight: "700",
                textTransform: "uppercase",
                backgroundColor: badgeStyle.bg,
                color: badgeStyle.text,
                border: `1px solid ${badgeStyle.border}`
              }}>
                Role: {user.role}
              </span>
            </div>
          </div>

          {/* Role-aware UI notification (frontend visibility indicator) */}
          {(user.role === "admin" || user.role === "analyst") && (
            <div style={{
              fontSize: "11px",
              color: "#475569",
              padding: "6px 8px",
              backgroundColor: "#f8fafc",
              borderRadius: "6px",
              marginBottom: "8px"
            }}>
              ✨ {user.role === "admin" ? "Admin privileges active" : "Analyst workspace active"}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              logout();
            }}
            style={{
              width: "100%",
              padding: "8px 12px",
              borderRadius: "6px",
              border: "none",
              backgroundColor: "#fef2f2",
              color: "#dc2626",
              fontWeight: "600",
              fontSize: "13px",
              cursor: "pointer",
              textAlign: "left"
            }}
          >
            Sign Out
          </button>
        </div>
      )}
    </div>
  );
}

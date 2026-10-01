import React from "react";
import { useAuth } from "../../context/AuthContext";
import UserMenu from "../auth/UserMenu";

export default function Header({ onOpenAuth }) {
  const { isAuthenticated, isLoading } = useAuth();

  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      position: "relative",
      marginBottom: "16px"
    }}>
      {/* Spacer to balance the layout and keep the title centered */}
      <div style={{ width: "120px" }} />

      <h1 className="main-title" style={{ margin: 0 }}>
        Air Quality Analytics
      </h1>

      <div style={{ width: "120px", display: "flex", justifyContent: "flex-end" }}>
        {isLoading ? (
          <div style={{ fontSize: "13px", color: "#94a3b8" }}>Loading...</div>
        ) : isAuthenticated ? (
          <UserMenu />
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            style={{
              padding: "8px 18px",
              borderRadius: "8px",
              border: "1px solid #2563eb",
              backgroundColor: "#2563eb",
              color: "#ffffff",
              fontSize: "14px",
              fontWeight: "600",
              cursor: "pointer",
              boxShadow: "0 2px 4px rgba(37,99,235,0.15)",
              transition: "background-color 0.2s"
            }}
          >
            Sign In
          </button>
        )}
      </div>
    </div>
  );
}

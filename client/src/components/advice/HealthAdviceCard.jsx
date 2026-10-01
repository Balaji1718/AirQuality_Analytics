import React from "react";

export default function HealthAdviceCard({
  isLoading,
  advice,
  error,
  notice
}) {
  return (
    <div className="advice-container">
      {isLoading && (
        <div className="advice-loading">
          <div className="loading-card">
            <h3 className="loading-header">
              <span className="robot-icon">🤖</span> Generating AI-powered advice<span className="bouncing-dots">
                <span className="dot">.</span>
                <span className="dot">.</span>
                <span className="dot">.</span>
              </span>
            </h3>
          </div>
        </div>
      )}

      {advice && !isLoading && (
        <div className="advice fade-in">
          <h3 className="advice-header">
            {advice.isAI ? (
              <>
                <span className="robot-icon">🤖</span> Health Advice (AI-powered)
              </>
            ) : (
              <>
                <span className="rule-icon">📋</span> Health Advice (Rule-based)
              </>
            )}
          </h3>
          <p>{advice.text}</p>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {!error && notice && <p style={{ color: "#8a5d00", marginTop: "8px" }}>{notice}</p>}
    </div>
  );
}

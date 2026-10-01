import React from "react";

export default function PollutantPills({
  availablePollutants,
  selectedPollutants,
  onTogglePollutant,
  onSelectAll,
  onClearAll
}) {
  return (
    <div className="pollutant-selector">
      <div className="pollutant-selector-title">Select Pollutants to Display:</div>
      <div className="pollutant-selector-actions">
        <button type="button" onClick={onSelectAll} className="selector-btn">All</button>
        <button type="button" onClick={onClearAll} className="selector-btn selector-btn-danger">None</button>
      </div>
      <div className="pollutant-selector-grid">
        {availablePollutants.map(pollutant => (
          <label key={pollutant} className={`pollutant-option ${selectedPollutants.includes(pollutant) ? "active" : ""}`}>
            <input
              type="checkbox"
              checked={selectedPollutants.includes(pollutant)}
              onChange={() => onTogglePollutant(pollutant)}
            />
            <span>{pollutant}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

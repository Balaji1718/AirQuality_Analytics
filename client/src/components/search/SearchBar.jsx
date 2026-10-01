import React from "react";

export default function SearchBar({
  city,
  onCityChange,
  onShow,
  isLoading,
  advancedFiltersOpen,
  onToggleAdvancedFilters,
  displaySuggestions
}) {
  return (
    <div className="search-bar-primary">
      <input
        type="text"
        list="country-suggestions"
        placeholder="Enter city or country (e.g., Delhi, Mumbai, Chennai, London, US)..."
        value={city}
        onChange={e => onCityChange(e.target.value)}
        onKeyDown={e => {
          if (e.key === "Enter") {
            e.preventDefault();
            onShow();
          }
        }}
      />
      <button 
        onClick={onShow} 
        className={`show-data-btn ${isLoading ? 'loading' : ''}`}
        disabled={isLoading}
      >
        {isLoading && <span className="spinner"></span>}
        Show Data
      </button>
      <button 
        type="button"
        className={`advanced-filters-toggle-btn ${advancedFiltersOpen ? 'active' : ''}`}
        onClick={onToggleAdvancedFilters}
      >
        ⚙️ {advancedFiltersOpen ? "Hide Filters" : "Advanced Filters"}
      </button>

      <datalist id="country-suggestions">
        {displaySuggestions.map(suggestion => (
          <option key={suggestion} value={suggestion} />
        ))}
      </datalist>
    </div>
  );
}

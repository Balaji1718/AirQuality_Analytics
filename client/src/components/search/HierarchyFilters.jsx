import React from "react";

export default function HierarchyFilters({
  isOpen,
  enableCountry,
  enableState,
  enableCity,
  countries,
  selectedCountry,
  countriesLoading,
  countriesError,
  onCountryChange,
  states,
  selectedState,
  statesLoading,
  statesError,
  onStateChange,
  cities,
  selectedCity,
  citiesLoading,
  citiesError,
  onCityChange,
  globalCountriesCount
}) {
  return (
    <>
      {isOpen && (
        <div className="advanced-filters-drawer">
          <div className="filter-select-group">
            {enableCountry && (
              <div className="filter-select-item">
                <label>Country Filter</label>
                <select
                  className="hierarchy-country-select"
                  value={selectedCountry}
                  onChange={onCountryChange}
                  disabled={countriesLoading}
                >
                  <option value="">Select country (optional)</option>
                  {countries.map(countryName => (
                    <option key={countryName} value={countryName}>{countryName}</option>
                  ))}
                </select>
              </div>
            )}
            {enableState && (
              <div className="filter-select-item">
                <label>State/Region Filter</label>
                <select
                  className="hierarchy-state-select"
                  value={selectedState}
                  onChange={onStateChange}
                  disabled={!selectedCountry || statesLoading}
                >
                  <option value="">Select state/region (optional)</option>
                  {states.map(stateName => (
                    <option key={stateName} value={stateName}>{stateName}</option>
                  ))}
                </select>
              </div>
            )}
            {enableCity && (
              <div className="filter-select-item">
                <label>City Filter</label>
                <select
                  className="hierarchy-city-select"
                  value={selectedCity}
                  onChange={onCityChange}
                  disabled={!selectedState || citiesLoading}
                >
                  <option value="">Select city (optional)</option>
                  {cities.map(cityName => (
                    <option key={cityName} value={cityName}>{cityName}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>
      )}

      {enableCountry && (
        <div style={{ marginTop: "8px", fontSize: "12px", color: "#64748b" }}>
          {countriesLoading
            ? "Loading supported countries from hierarchy API..."
            : countriesError || `Hierarchy countries loaded: ${countries.length}.`}
        </div>
      )}
      {enableState && selectedCountry && (
        <div style={{ marginTop: "4px", fontSize: "12px", color: "#64748b" }}>
          {statesLoading
            ? `Loading states for ${selectedCountry}...`
            : statesError || `States loaded for ${selectedCountry}: ${states.length}.`}
        </div>
      )}
      {enableCity && selectedState && (
        <div style={{ marginTop: "4px", fontSize: "12px", color: "#64748b" }}>
          {citiesLoading
            ? `Loading cities for ${selectedState}...`
            : citiesError || `Cities loaded for ${selectedState}: ${cities.length}.`}
        </div>
      )}
      {globalCountriesCount > 0 && (
        <div style={{ marginTop: "8px", fontSize: "12px", color: "#64748b" }}>
          Global country list loaded: {globalCountriesCount} countries.
        </div>
      )}
    </>
  );
}

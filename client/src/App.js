import React, { useState, useEffect, useMemo, useCallback } from "react";
import "./App.css";

// Utilities
import { getActualUnit } from "./utils/formatters";
import { getWHOStatus } from "./utils/whoStandards";
import { groupSnapshot, bucketBy } from "./utils/airQualityCalculators";

// API Service
import airQualityService from "./services/airQualityService";

// Layout Components
import Header from "./components/layout/Header";
import StatusBanners from "./components/layout/StatusBanners";

// Search Components
import SearchBar from "./components/search/SearchBar";
import HierarchyFilters from "./components/search/HierarchyFilters";
import DateFilters from "./components/search/DateFilters";

// Air Quality Components
import CurrentOverviewCard from "./components/airQuality/CurrentOverviewCard";
import PollutantPills from "./components/airQuality/PollutantPills";
import PollutantCards from "./components/airQuality/PollutantCards";
import PollutantTable from "./components/airQuality/PollutantTable";

// Advice Component
import HealthAdviceCard from "./components/advice/HealthAdviceCard";

// Assistant Component
import AssistantModal from "./components/assistant/AssistantModal";

// Auth Component
import AuthModal from "./components/auth/AuthModal";

const ENABLE_HIERARCHY_COUNTRY_DROPDOWN = process.env.REACT_APP_ENABLE_HIERARCHY_COUNTRY !== "false";
const ENABLE_HIERARCHY_STATE_DROPDOWN = ENABLE_HIERARCHY_COUNTRY_DROPDOWN && process.env.REACT_APP_ENABLE_HIERARCHY_STATE !== "false";
const ENABLE_HIERARCHY_CITY_DROPDOWN = ENABLE_HIERARCHY_STATE_DROPDOWN && process.env.REACT_APP_ENABLE_HIERARCHY_CITY !== "false";

const availablePollutants = ["PM25", "PM10", "NO2", "SO2", "O3", "CO", "T", "H", "NO", "P", "NH3"];

function App() {
  const [city, setCity] = useState("");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [autocompleteSuggestions, setAutocompleteSuggestions] = useState([]);
  const [fromYear, setFromYear] = useState("");
  const [toYear, setToYear] = useState("");
  const [fromMonth, setFromMonth] = useState("");
  const [toMonth, setToMonth] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [fromHour, setFromHour] = useState("");
  const [toHour, setToHour] = useState("");
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState("");
  const [chartMode, setChartMode] = useState("snapshot");
  const [advice, setAdvice] = useState(null);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [globalCountries, setGlobalCountries] = useState([]);
  const [hierarchyCountries, setHierarchyCountries] = useState([]);
  const [selectedHierarchyCountry, setSelectedHierarchyCountry] = useState("");
  const [hierarchyCountriesLoading, setHierarchyCountriesLoading] = useState(false);
  const [hierarchyCountriesError, setHierarchyCountriesError] = useState("");
  const [hierarchyStates, setHierarchyStates] = useState([]);
  const [selectedHierarchyState, setSelectedHierarchyState] = useState("");
  const [hierarchyStatesLoading, setHierarchyStatesLoading] = useState(false);
  const [hierarchyStatesError, setHierarchyStatesError] = useState("");
  const [hierarchyCities, setHierarchyCities] = useState([]);
  const [selectedHierarchyCity, setSelectedHierarchyCity] = useState("");
  const [hierarchyCitiesLoading, setHierarchyCitiesLoading] = useState(false);
  const [hierarchyCitiesError, setHierarchyCitiesError] = useState("");
  const [hierarchyTelemetry, setHierarchyTelemetry] = useState({
    countries: { success: 0, failure: 0 },
    states: { success: 0, failure: 0 },
    cities: { success: 0, failure: 0 }
  });
  const [statusBanners, setStatusBanners] = useState({ historical: null, liveMonitoring: null });
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInput, setAssistantInput] = useState("");
  const [assistantLoading, setAssistantLoading] = useState(false);
  const [assistantMessages, setAssistantMessages] = useState([
    {
      role: "assistant",
      content: "Ask me anything general or app-related about air quality trends, filters, and health recommendations.",
      source: "BreatheSmart Assistant"
    }
  ]);
  const [selectedPollutants, setSelectedPollutants] = useState(["PM10", "NO2", "O3"]);

  // Fetch status banners on page load
  useEffect(() => {
    const fetchStatusBanners = async () => {
      try {
        const historicalData = await airQualityService.fetchDataAvailability();
        const liveData = await airQualityService.fetchCollectionStatus();
        
        const commonRange = historicalData.data_availability?.common_data_range;
        const hasCommonData = commonRange && commonRange.total_days > 0;
        
        setStatusBanners({
          historical: {
            totalRecords: historicalData.data_availability?.overall_summary?.total_records || 0,
            earliestDate: hasCommonData ? commonRange.start_date : historicalData.data_availability?.overall_summary?.earliest_date,
            latestDate: hasCommonData ? commonRange.end_date : historicalData.data_availability?.overall_summary?.latest_date,
            citiesCount: historicalData.data_availability?.cities_available?.length || 0,
            commonDays: hasCommonData ? commonRange.total_days : 0,
            isCommonRange: hasCommonData
          },
          liveMonitoring: {
            status: liveData.status,
            description: liveData.description,
            nextCollection: liveData.nextCollection,
            capabilities: liveData.capabilities || []
          }
        });
      } catch (err) {
        console.error("Failed to fetch status banners:", err);
      }
    };
    
    fetchStatusBanners();
  }, []);

  // Load global countries database on mount
  useEffect(() => {
    const loadCountries = async () => {
      try {
        const response = await airQualityService.fetchCountries();
        if (response.countries) {
          setGlobalCountries(response.countries);
          console.log(`✅ Loaded ${response.countries.length} countries globally`);
        }
      } catch (err) {
        console.error("Failed to load countries:", err);
        setGlobalCountries([]);
      }
    };
    loadCountries();
  }, []);

  // Autocomplete search debouncing
  useEffect(() => {
    const trimmedCity = (city || "").trim();
    if (trimmedCity.length < 1) {
      setAutocompleteSuggestions([]);
      return;
    }

    const delayDebounceFn = setTimeout(async () => {
      try {
        const response = await airQualityService.searchHierarchy({
          q: trimmedCity,
          country: selectedHierarchyCountry || null,
          state: selectedHierarchyState || null,
          limit: 15
        });
        
        const suggestionsList = (response?.results || []).map(item => {
          if (item.type === 'city') {
            return item.state && item.state !== 'General Region'
              ? `${item.name}, ${item.state}, ${item.country}`
              : `${item.name}, ${item.country}`;
          }
          if (item.type === 'state') {
            return `${item.name}, ${item.country}`;
          }
          return item.name;
        });
        
        setAutocompleteSuggestions(Array.from(new Set(suggestionsList)));
      } catch (err) {
        console.error("Autocomplete search error:", err);
      }
    }, 300);

    return () => clearTimeout(delayDebounceFn);
  }, [city, selectedHierarchyCountry, selectedHierarchyState]);

  // Load hierarchy countries
  useEffect(() => {
    const loadHierarchyCountries = async () => {
      if (!ENABLE_HIERARCHY_COUNTRY_DROPDOWN) return;

      try {
        setHierarchyCountriesLoading(true);
        setHierarchyCountriesError("");
        const response = await airQualityService.fetchHierarchyCountries({ limit: 1000, offset: 0 });

        const countries = Array.isArray(response?.countries) ? response.countries : [];
        const names = Array.from(new Set(countries
          .map(country => (typeof country === "string" ? country : country?.name))
          .filter(Boolean)))
          .sort((a, b) => a.localeCompare(b));
        setHierarchyCountries(names);
      } catch (err) {
        console.error("Failed to load hierarchy countries:", err);
        setHierarchyCountries([]);
        setHierarchyCountriesError("Hierarchy countries are temporarily unavailable. Manual search remains active.");
      } finally {
        setHierarchyCountriesLoading(false);
      }
    };

    loadHierarchyCountries();
  }, []);

  // Load hierarchy states
  useEffect(() => {
    const loadHierarchyStates = async () => {
      if (!ENABLE_HIERARCHY_STATE_DROPDOWN) return;

      if (!selectedHierarchyCountry) {
        setHierarchyStates([]);
        setSelectedHierarchyState("");
        setHierarchyStatesError("");
        return;
      }

      try {
        setHierarchyStatesLoading(true);
        setHierarchyStatesError("");
        const response = await airQualityService.fetchHierarchyStates(selectedHierarchyCountry, { limit: 1000, offset: 0 });

        const states = Array.isArray(response?.states) ? response.states : [];
        const names = Array.from(new Set(states
          .map(state => (typeof state === "string" ? state : state?.name))
          .filter(Boolean)))
          .sort((a, b) => a.localeCompare(b));

        setHierarchyStates(names);
        setHierarchyTelemetry(prev => ({ ...prev, states: { ...prev.states, success: prev.states.success + 1 } }));
        setSelectedHierarchyState("");
      } catch (err) {
        console.error("Failed to load hierarchy states:", err);
        setHierarchyStates([]);
        setSelectedHierarchyState("");
        setHierarchyStatesError("State options are temporarily unavailable. Manual search remains active.");
        setHierarchyTelemetry(prev => ({ ...prev, states: { ...prev.states, failure: prev.states.failure + 1 } }));
      } finally {
        setHierarchyStatesLoading(false);
      }
    };

    loadHierarchyStates();
  }, [selectedHierarchyCountry]);

  useEffect(() => {
    console.debug('Hierarchy telemetry update:', hierarchyTelemetry);
  }, [hierarchyTelemetry]);

  // Load hierarchy cities
  useEffect(() => {
    const loadHierarchyCities = async () => {
      if (!ENABLE_HIERARCHY_CITY_DROPDOWN) return;

      if (!selectedHierarchyCountry || !selectedHierarchyState) {
        setHierarchyCities([]);
        setSelectedHierarchyCity("");
        setHierarchyCitiesError("");
        return;
      }

      try {
        setHierarchyCitiesLoading(true);
        setHierarchyCitiesError("");
        const response = await airQualityService.fetchHierarchyCities(selectedHierarchyCountry, selectedHierarchyState, { limit: 2000, offset: 0 });

        const cities = Array.isArray(response?.cities) ? response.cities : [];
        const names = Array.from(new Set(cities
          .map(c => (typeof c === "string" ? c : c?.name))
          .filter(Boolean))).sort((a, b) => a.localeCompare(b));

        setHierarchyCities(names);
        setSelectedHierarchyCity("");
        setHierarchyTelemetry(prev => ({ ...prev, cities: { ...prev.cities, success: prev.cities.success + 1 } }));
      } catch (err) {
        console.error("Failed to load hierarchy cities:", err);
        setHierarchyCities([]);
        setSelectedHierarchyCity("");
        setHierarchyCitiesError("City options are temporarily unavailable. Manual search remains active.");
        setHierarchyTelemetry(prev => ({ ...prev, cities: { ...prev.cities, failure: prev.cities.failure + 1 } }));
      } finally {
        setHierarchyCitiesLoading(false);
      }
    };

    loadHierarchyCities();
  }, [selectedHierarchyState, selectedHierarchyCountry]);

  const handleShow = async () => {
    try {
      setError("");
      setNotice("");
      setAdvice(null);
      setData(null);
      setIsLoading(true);

      let finalCity = city && city.trim() ? city.trim() : null;
      if (selectedHierarchyCity) {
        finalCity = selectedHierarchyCity;
      } else if (selectedHierarchyState) {
        finalCity = selectedHierarchyState;
      } else if (selectedHierarchyCountry) {
        finalCity = selectedHierarchyCountry;
      }

      if (!finalCity) {
        setError("Please enter a city or select a location");
        setIsLoading(false);
        return;
      }

      const currentYear = new Date().getFullYear();
      let validFromYear = null, validToYear = null;
      let validFromMonth = null, validToMonth = null;
      let validFromDay = null, validToDay = null;
      let validFromHour = null, validToHour = null;

      if (fromYear) {
        const fyear = parseInt(fromYear, 10);
        if (fyear >= 2000 && fyear <= currentYear) {
          validFromYear = fyear;
        } else {
          setError("From Year must be between 2000 and " + currentYear);
          setIsLoading(false);
          return;
        }
      }

      if (toYear) {
        const tyear = parseInt(toYear, 10);
        if (tyear >= 2000 && tyear <= currentYear) {
          validToYear = tyear;
        } else {
          setError("To Year must be between 2000 and " + currentYear);
          setIsLoading(false);
          return;
        }
      }

      if (validFromYear && validToYear && validFromYear > validToYear) {
        setError("From Year cannot be greater than To Year");
        setIsLoading(false);
        return;
      }

      if (fromMonth) {
        const fmonth = parseInt(fromMonth, 10);
        if (fmonth >= 1 && fmonth <= 12) {
          validFromMonth = fmonth;
        } else {
          setError("From Month must be between 1 and 12");
          setIsLoading(false);
          return;
        }
      }

      if (toMonth) {
        const tmonth = parseInt(toMonth, 10);
        if (tmonth >= 1 && tmonth <= 12) {
          validToMonth = tmonth;
        } else {
          setError("To Month must be between 1 and 12");
          setIsLoading(false);
          return;
        }
      }

      if (fromDay) {
        const fday = parseInt(fromDay, 10);
        if (fday >= 1 && fday <= 31) {
          validFromDay = fday;
        } else {
          setError("From Day must be between 1 and 31");
          setIsLoading(false);
          return;
        }
      }

      if (toDay) {
        const tday = parseInt(toDay, 10);
        if (tday >= 1 && tday <= 31) {
          validToDay = tday;
        } else {
          setError("To Day must be between 1 and 31");
          setIsLoading(false);
          return;
        }
      }

      const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
      if (fromHour && fromHour.trim()) {
        if (timeRegex.test(fromHour.trim())) {
          validFromHour = fromHour.trim();
        } else {
          setError("From Hour must be in HH:MM format (00:00 to 23:59)");
          setIsLoading(false);
          return;
        }
      }

      if (toHour && toHour.trim()) {
        if (timeRegex.test(toHour.trim())) {
          validToHour = toHour.trim();
        } else {
          setError("To Hour must be in HH:MM format (00:00 to 23:59)");
          setIsLoading(false);
          return;
        }
      }

      const body = {
        city: finalCity,
        country: selectedHierarchyCountry || null,
        state: selectedHierarchyState || null,
        fromYear: validFromYear,
        toYear: validToYear,
        fromMonth: validFromMonth,
        toMonth: validToMonth,
        fromDay: validFromDay,
        toDay: validToDay,
        fromHour: validFromHour,
        toHour: validToHour
      };

      const payload = await airQualityService.fetchHybridMeasurements(body);

      if (!payload) {
        setError("No data received from server");
        setIsLoading(false);
        return;
      }

      if (payload.empty) {
        const emptyResults = Array.isArray(payload.results) ? payload.results : [];
        const emptySnapshot = Array.isArray(payload.snapshot) ? payload.snapshot : [];
        setNotice(payload.fallbackMessage || payload.message || "No air quality data available for the selected location.");

        const firstCoord = (emptyResults || []).find(r => Array.isArray(r.coordinates) || (r && r.coordinates && r.coordinates.latitude)) || null;
        let resolvedCoordinates = payload.resolvedCoordinates || null;
        if (firstCoord) {
          if (Array.isArray(firstCoord.coordinates)) {
            resolvedCoordinates = { lat: firstCoord.coordinates[0], lon: firstCoord.coordinates[1] };
          } else if (firstCoord.coordinates && firstCoord.coordinates.latitude) {
            resolvedCoordinates = { lat: firstCoord.coordinates.latitude, lon: firstCoord.coordinates.longitude };
          }
        }

        setData({
          city: payload.city,
          resolvedLocation: payload.resolvedLocation || payload.city,
          resolvedCoordinates,
          providerLocation: payload.providerLocation || emptyResults[0]?.providerLocation || null,
          stationMetadata: payload.stationMetadata || emptyResults[0]?.stationMetadata || null,
          searchContext: payload.searchContext || null,
          empty: true,
          emptyMessage: payload.fallbackMessage || payload.message || "No air quality data available.",
          snapshot: emptySnapshot,
          measurements: emptyResults,
          results: emptyResults,
          from: payload.from,
          to: payload.to,
          apiInfo: payload.apiInfo || null,
          totalResults: 0,
          validResults: 0
        });
        setAdvice({
          text: payload.suggestion || "Try a nearby major city, the country name, or check back later when more stations are available.",
          source: "Fallback Advisory",
          isAI: false
        });
        setChartMode("snapshot");
        setIsLoading(false);
        return;
      }

      if (!payload.results || !Array.isArray(payload.results) || payload.results.length === 0) {
        setError("No air quality measurements found for the specified location and time range. Try a country, region/state, or local area.");
        setIsLoading(false);
        return;
      }

      const validResults = payload.results.filter(result => 
        result && 
        result.pollutant && 
        typeof result.value === 'number' && 
        !isNaN(result.value)
      );

      if (validResults.length === 0) {
        setError("Retrieved data is invalid or corrupted. Please try again.");
        setIsLoading(false);
        return;
      }

      const snapshot = groupSnapshot(validResults);
      
      if (!snapshot || snapshot.length === 0) {
        setError("Unable to process air quality data. Please try a different location or time range.");
        setIsLoading(false);
        return;
      }

      const firstCoordNonEmpty = (payload.results || payload.measurements || []).find(r => Array.isArray(r.coordinates) || (r && r.coordinates && r.coordinates.latitude)) || null;
      let resolvedCoordinatesNonEmpty = payload.resolvedCoordinates || null;
      if (firstCoordNonEmpty) {
        if (Array.isArray(firstCoordNonEmpty.coordinates)) {
          resolvedCoordinatesNonEmpty = { lat: firstCoordNonEmpty.coordinates[0], lon: firstCoordNonEmpty.coordinates[1] };
        } else if (firstCoordNonEmpty.coordinates && firstCoordNonEmpty.coordinates.latitude) {
          resolvedCoordinatesNonEmpty = { lat: firstCoordNonEmpty.coordinates.latitude, lon: firstCoordNonEmpty.coordinates.longitude };
        }
      }

      setData({ 
        city: payload.city,
        resolvedLocation: payload.resolvedLocation || payload.city,
        resolvedCoordinates: resolvedCoordinatesNonEmpty,
        providerLocation: payload.providerLocation || validResults[0]?.providerLocation || null,
        stationMetadata: payload.stationMetadata || validResults[0]?.stationMetadata || null,
        searchContext: payload.searchContext || null,
        empty: false,
        snapshot, 
        measurements: validResults,
        results: validResults,
        from: payload.from, 
        to: payload.to,
        apiInfo: payload.apiInfo,
        totalResults: payload.results.length,
        validResults: validResults.length
      });

      const hasDateFiltersActive = body.fromYear || body.toYear || body.fromMonth || body.toMonth || body.fromDay || body.toDay || body.fromHour || body.toHour;
      if (hasDateFiltersActive) {
        setChartMode("timeseries");
      } else {
        setChartMode("snapshot");
      }

      try {
        const adviceRes = await airQualityService.fetchInsights(payload.city, validResults);
        const adviceSource = adviceRes.source || "Health Advisory System";
        setAdvice({
          text: adviceRes.insights || "",
          source: adviceSource,
          isAI: /Groq|OpenRouter|OpenAI|AI/i.test(adviceSource)
        });
      } catch (err) {
        console.error("Advice generation failed:", err.message);
        setAdvice({
          text: `Air quality data is available for ${payload.city}, but advice generation is currently unavailable. Please use general outdoor precautions and check official alerts.`,
          source: "Fallback Advisory",
          isAI: false
        });
      }
      setIsLoading(false);
    } catch (err) {
      setError(err.response?.data?.error || "Failed to fetch data");
      setNotice("");
      setIsLoading(false);
    }
  };

  const handleAssistantSend = async () => {
    const question = assistantInput.trim();
    if (!question || assistantLoading) {
      return;
    }

    const hasDateFiltersActive = Boolean(fromYear || toYear || fromMonth || toMonth || fromDay || toDay || fromHour || toHour);
    const assistantContext = {
      city: city || data?.city || "",
      hasData: Boolean(data),
      hasDateFilters: hasDateFiltersActive,
      chartMode,
      selectedPollutants,
      recordCount: data?.totalResults || data?.validResults || 0,
      filters: {
        fromYear,
        toYear,
        fromMonth,
        toMonth,
        fromDay,
        toDay,
        fromHour,
        toHour
      }
    };

    setAssistantMessages(previous => [...previous, { role: "user", content: question }]);
    setAssistantInput("");
    setAssistantLoading(true);

    try {
      const response = await airQualityService.sendAssistantMessage(question, assistantContext);

      setAssistantMessages(previous => [...previous, {
        role: "assistant",
        content: response.answer || "I could not generate a response right now.",
        source: response.source || "BreatheSmart Assistant"
      }]);
    } catch (err) {
      setAssistantMessages(previous => [...previous, {
        role: "assistant",
        content: "Unable to reach the assistant at the moment. Please try again.",
        source: "BreatheSmart Assistant"
      }]);
    } finally {
      setAssistantLoading(false);
    }
  };

  // Memoized dynamic snapshot that updates based on current data and filters
  const snapshotSeries = useMemo(() => {
    if (!data) return [];
    let currentData = data.results || data.measurements || [];
    
    if (data.searchContext?.level !== 'country' && data.searchContext?.level !== 'region') {
      const primaryStationName = data.providerLocation || data.resolvedLocation;
      if (primaryStationName) {
        currentData = currentData.filter(r => 
          r.providerLocation === primaryStationName || 
          r.location === primaryStationName ||
          r.stationMetadata?.stationName === primaryStationName
        );
      }
    }

    if (currentData.length === 0) return data.snapshot || [];
    
    return groupSnapshot(currentData);
  }, [data]);

  const hasDateFilters = Boolean(fromYear || toYear || fromMonth || toMonth || fromDay || toDay || fromHour || toHour);
  const filterSummaryParts = [
    fromYear || toYear ? `Years ${fromYear || "Any"}-${toYear || "Any"}` : "",
    fromMonth || toMonth ? `Months ${fromMonth || "Any"}-${toMonth || "Any"}` : "",
    fromDay || toDay ? `Days ${fromDay || "Any"}-${toDay || "Any"}` : "",
    fromHour || toHour ? `Hours ${fromHour || "Any"}-${toHour || "Any"}` : ""
  ].filter(Boolean);
  const tableTimelineHeader = hasDateFilters
    ? `Data from filters${filterSummaryParts.length ? ` (${filterSummaryParts.join(" • ")})` : ""}`
    : "Current Data";
  const visiblePollutants = selectedPollutants.length ? selectedPollutants : availablePollutants;
  
  const snapshotLookup = useMemo(() => {
    return new Map(snapshotSeries.map(item => [item.pollutant, item]));
  }, [snapshotSeries]);
  
  // Memoized time series calculation
  const timeSeries = useMemo(() => {
    if (!data) return [];
    let bucketType = "hour";
    if (fromYear || toYear) {
      if (fromMonth || toMonth) {
        if (fromDay || toDay) {
          bucketType = "hour";
        } else {
          bucketType = "day";
        }
      } else {
        bucketType = "month";
      }
    }
    
    let resultsData = data.results || data.measurements || [];
    
    if (data.searchContext?.level !== 'country' && data.searchContext?.level !== 'region') {
      const primaryStationName = data.providerLocation || data.resolvedLocation;
      if (primaryStationName) {
        resultsData = resultsData.filter(r => 
          r.providerLocation === primaryStationName || 
          r.location === primaryStationName ||
          r.stationMetadata?.stationName === primaryStationName
        );
      }
    }

    return bucketBy(resultsData, bucketType);
  }, [data, fromYear, toYear, fromMonth, toMonth, fromDay, toDay]);
  
  // Memoized filtered data lookup from timeSeries
  const filteredDataLookup = useMemo(() => {
    const lookup = new Map();
    if (hasDateFilters && timeSeries.length > 0) {
      visiblePollutants.forEach(pollutant => {
        const dataPoints = timeSeries
          .filter(point => typeof point[pollutant] === "number")
          .map(point => ({
            value: point[pollutant],
            time: point.time
          }));
        
        if (dataPoints.length > 0) {
          const lastPoint = dataPoints[dataPoints.length - 1];
          const avgValue = dataPoints.reduce((sum, p) => sum + p.value, 0) / dataPoints.length;
          
          lookup.set(pollutant, {
            value: lastPoint.value,
            avgValue: avgValue,
            time: lastPoint.time,
            count: dataPoints.length
          });
        }
      });
    }
    return lookup;
  }, [hasDateFilters, timeSeries, visiblePollutants]);
  
  const getTableRowForPollutant = useCallback((pollutant) => {
    const originalMeasurement = data?.measurements?.find(m => m.pollutant?.toUpperCase() === pollutant) || null;
    
    if (hasDateFilters && filteredDataLookup.has(pollutant)) {
      const filteredRow = filteredDataLookup.get(pollutant);
      return {
        pollutant,
        snapshotRow: null,
        originalMeasurement,
        value: filteredRow.value ?? "N/A",
        unit: originalMeasurement ? getActualUnit(pollutant, originalMeasurement.unit) : "N/A",
        timeline: filteredRow.time ?? "N/A",
        status: getWHOStatus(pollutant, filteredRow.value, originalMeasurement?.unit)
      };
    }
    
    const snapshotRow = snapshotLookup.get(pollutant) || null;
    return {
      pollutant,
      snapshotRow,
      originalMeasurement,
      value: snapshotRow?.value ?? "N/A",
      unit: snapshotRow ? getActualUnit(pollutant, snapshotRow.unit) : "N/A",
      timeline: snapshotRow ? (snapshotRow.dateLocal || snapshotRow.dateUTC || originalMeasurement?.dateLocal || originalMeasurement?.dateUTC || "N/A") : "N/A",
      status: snapshotRow ? getWHOStatus(pollutant, snapshotRow.value, snapshotRow.unit) : null
    };
  }, [data, hasDateFilters, filteredDataLookup, snapshotLookup]);

  const togglePollutant = useCallback((pollutant) => {
    setSelectedPollutants(prev => (
      prev.includes(pollutant)
        ? prev.filter(p => p !== pollutant)
        : [...prev, pollutant]
    ));
  }, []);

  const selectAllPollutants = useCallback(() => {
    setSelectedPollutants([...availablePollutants]);
  }, []);

  const clearAllPollutants = useCallback(() => {
    setSelectedPollutants([]);
  }, []);

  const getPollutantChartData = useCallback((pollutant) => {
    const series = timeSeries
      .filter(point => typeof point[pollutant] === "number")
      .map(point => ({ time: point.time, value: point[pollutant] }));

    if (series.length > 0) {
      return series;
    }

    const latest = snapshotSeries.find(s => s.pollutant === pollutant);
    return latest ? [{ time: "Latest", value: latest.value }] : [];
  }, [timeSeries, snapshotSeries]);

  const chartCards = useMemo(() => {
    return visiblePollutants
      .map(pollutant => {
        const seriesData = getPollutantChartData(pollutant);
        if (!seriesData.length) {
          return null;
        }
        return { pollutant, seriesData };
      })
      .filter(Boolean);
  }, [visiblePollutants, getPollutantChartData]);

  const countryOptions = useMemo(() => {
    return Array.from(new Set(globalCountries.map(country => country.name))).sort((a, b) => a.localeCompare(b));
  }, [globalCountries]);

  const manualSearchSuggestions = useMemo(() => {
    if (selectedHierarchyCountry && selectedHierarchyState) {
      return Array.from(new Set(hierarchyCities.filter(Boolean))).sort((a, b) => a.localeCompare(b));
    }

    if (selectedHierarchyCountry) {
      return Array.from(new Set([
        selectedHierarchyCountry,
        ...hierarchyStates.filter(Boolean)
      ])).sort((a, b) => a.localeCompare(b));
    }

    return countryOptions;
  }, [selectedHierarchyCountry, selectedHierarchyState, hierarchyCities, hierarchyStates, countryOptions]);

  const displaySuggestions = city && city.trim() ? autocompleteSuggestions : manualSearchSuggestions;

  const handleHierarchyCountryChange = event => {
    const nextCountry = event.target.value;
    setSelectedHierarchyCountry(nextCountry);
    setSelectedHierarchyState("");
    setHierarchyStates([]);
    setSelectedHierarchyCity("");
    setHierarchyCities([]);
    setHierarchyStatesError("");
    setHierarchyTelemetry(prev => ({ ...prev, countries: { ...prev.countries, success: prev.countries.success } }));

    if (nextCountry) {
      setCity(nextCountry);
    }
  };

  const handleHierarchyStateChange = event => {
    const nextState = event.target.value;
    setSelectedHierarchyState(nextState);
    setSelectedHierarchyCity("");
    setHierarchyCities([]);

    if (nextState) {
      setCity(nextState);
    }
  };

  const handleHierarchyCityChange = event => {
    const nextCity = event.target.value;
    setSelectedHierarchyCity(nextCity);

    if (nextCity) {
      setCity(nextCity);
    }
  };

  return (
    <div className="main-container">
      {/* Header Section */}
      <div className="header-section">
        <Header onOpenAuth={() => setAuthModalOpen(true)} />
        <div className="search-container">
          <SearchBar
            city={city}
            onCityChange={setCity}
            onShow={handleShow}
            isLoading={isLoading}
            advancedFiltersOpen={advancedFiltersOpen}
            onToggleAdvancedFilters={() => setAdvancedFiltersOpen(!advancedFiltersOpen)}
            displaySuggestions={displaySuggestions}
          />

          <HierarchyFilters
            isOpen={advancedFiltersOpen}
            enableCountry={ENABLE_HIERARCHY_COUNTRY_DROPDOWN}
            enableState={ENABLE_HIERARCHY_STATE_DROPDOWN}
            enableCity={ENABLE_HIERARCHY_CITY_DROPDOWN}
            countries={hierarchyCountries}
            selectedCountry={selectedHierarchyCountry}
            countriesLoading={hierarchyCountriesLoading}
            countriesError={hierarchyCountriesError}
            onCountryChange={handleHierarchyCountryChange}
            states={hierarchyStates}
            selectedState={selectedHierarchyState}
            statesLoading={hierarchyStatesLoading}
            statesError={hierarchyStatesError}
            onStateChange={handleHierarchyStateChange}
            cities={hierarchyCities}
            selectedCity={selectedHierarchyCity}
            citiesLoading={hierarchyCitiesLoading}
            citiesError={hierarchyCitiesError}
            onCityChange={handleHierarchyCityChange}
            globalCountriesCount={globalCountries.length}
          />
        </div>
      </div>

      {/* Status Banners */}
      <StatusBanners statusBanners={statusBanners} />

      {/* Horizontal Date Filters */}
      <DateFilters
        fromYear={fromYear} setFromYear={setFromYear}
        toYear={toYear} setToYear={setToYear}
        fromMonth={fromMonth} setFromMonth={setFromMonth}
        toMonth={toMonth} setToMonth={setToMonth}
        fromDay={fromDay} setFromDay={setFromDay}
        toDay={toDay} setToDay={setToDay}
        fromHour={fromHour} setFromHour={setFromHour}
        toHour={toHour} setToHour={setToHour}
      />

      {/* Content Section */}
      <div className="content-section">
        <div className="chart-container">
          <h2>Pollutant Levels {data ? `in ${data.resolvedLocation || data.city}` : ""}</h2>

          {data && (
            <PollutantPills
              availablePollutants={availablePollutants}
              selectedPollutants={selectedPollutants}
              onTogglePollutant={togglePollutant}
              onSelectAll={selectAllPollutants}
              onClearAll={clearAllPollutants}
            />
          )}

          <PollutantCards
            chartCards={chartCards}
            isLoading={isLoading}
            data={data}
            city={city}
          />

          <CurrentOverviewCard data={data} />
        </div>

        <HealthAdviceCard
          isLoading={isLoading}
          advice={advice}
          error={error}
          notice={notice}
        />

        {/* Full-width Data Table Section */}
        <PollutantTable
          data={data}
          visiblePollutants={visiblePollutants}
          tableTimelineHeader={tableTimelineHeader}
          getTableRowForPollutant={getTableRowForPollutant}
        />
      </div>

      <button className="assistant-fab" onClick={() => setAssistantOpen(open => !open)} type="button">
        <span className="assistant-fab-icon">🤖</span>
        AI Assist
      </button>

      <AssistantModal
        isOpen={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        messages={assistantMessages}
        input={assistantInput}
        onInputChange={setAssistantInput}
        onSend={handleAssistantSend}
        isLoading={assistantLoading}
      />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}

export default App;

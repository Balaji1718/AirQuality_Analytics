import api from "./api";

export const airQualityService = {
  // Data availability and live collection status
  fetchDataAvailability: () => api.get("/api/data-availability").then(res => res.data),
  fetchCollectionStatus: () => api.get("/api/collection-status").then(res => res.data),
  
  // Countries list
  fetchCountries: () => api.get("/api/countries").then(res => res.data),

  // Hierarchy endpoints
  searchHierarchy: (params) => api.get("/api/hierarchy/search", { params }).then(res => res.data),
  fetchHierarchyCountries: (params = { limit: 1000, offset: 0 }) => 
    api.get("/api/hierarchy/countries", { params }).then(res => res.data),
  fetchHierarchyStates: (country, params = { limit: 1000, offset: 0 }) => 
    api.get(`/api/hierarchy/countries/${encodeURIComponent(country)}/states`, { params }).then(res => res.data),
  fetchHierarchyCities: (country, state, params = { limit: 2000, offset: 0 }) => 
    api.get(`/api/hierarchy/countries/${encodeURIComponent(country)}/states/${encodeURIComponent(state)}/cities`, { params }).then(res => res.data),

  // Core hybrid measurements
  fetchHybridMeasurements: (body) => api.post("/api/hybrid-measurements", body).then(res => res.data),

  // Health insights / advice
  fetchInsights: (city, data) => api.post("/api/insights", { city, data }).then(res => res.data),

  // AI Assistant chat
  sendAssistantMessage: (question, appContext) => api.post("/api/assistant", { question, appContext }).then(res => res.data)
};

export default airQualityService;

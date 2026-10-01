// Get pollutant explanations
export function getPollutantExplanation(pollutant) {
  const explanations = {
    'PM25': 'Fine particles from vehicle exhaust and smoke. Most dangerous for health - penetrates deep into lungs.',
    'PM10': 'Coarse particles from dust and pollen. Affects upper respiratory system and can worsen asthma.',
    'NO2': 'Nitrogen dioxide from car emissions and power plants. Causes lung irritation and breathing problems.',
    'O3': 'Ground-level ozone formed in sunlight. Causes chest pain, coughing, and throat irritation.',
    'SO2': 'Sulfur dioxide from coal burning and refineries. Leads to breathing difficulties and eye irritation.',
    'CO': 'Carbon monoxide from vehicle exhaust. Reduces oxygen delivery to organs - can be lethal.',
    'DEW': 'Dew point temperature when air becomes saturated with moisture. Affects pollutant dispersion.',
    'H': 'Relative humidity - moisture in air. Low humidity helps disperse pollutants more effectively.',
    'T': 'Air temperature measurement. Higher temperatures can increase ozone formation reactions.',
    'W': 'Wind speed - air movement rate. Higher wind speeds help disperse and clear pollutants.',
    'WG': 'Wind gust - sudden increases in wind speed. Can provide quick temporary air quality improvements.',
    'P': 'Atmospheric pressure. High pressure systems can trap pollutants close to ground level.',
    'BC': 'Black carbon from incomplete combustion. Contributes to respiratory problems and climate warming.',
    'NH3': 'Ammonia from agriculture and fertilizers. Causes eye and throat irritation at high levels.'
  };
  
  return explanations[pollutant] || 'Air quality measurement parameter.';
}

// WHO Air Quality Standards (µg/m³ for 24-hour average)
export function getWHOStatus(pollutant, value, unit) {
  const pollutantName = pollutant.toUpperCase();
  
  // Handle PM2.5 (WHO standards: Good <15, Moderate 15-35, Poor 35-55, Very Poor >55)
  if (pollutantName.includes('PM2') || pollutantName === 'PM25') {
    if (unit === 'µg/m³' || unit === 'µg/m3' || unit === 'ug/m3') {
      if (value <= 15) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 35) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      if (value <= 55) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    } else if (unit === 'AQI') {
      // AQI scale for PM2.5
      if (value <= 50) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 100) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      if (value <= 150) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    }
  }
  
  // Handle PM10 (WHO standards: Good <45, Moderate 45-75, Poor 75-150, Very Poor >150)
  if (pollutantName.includes('PM10')) {
    if (unit === 'µg/m³' || unit === 'µg/m3' || unit === 'ug/m3') {
      if (value <= 45) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 75) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      if (value <= 150) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    } else if (unit === 'AQI') {
      if (value <= 50) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 100) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      if (value <= 150) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    }
  }
  
  // Handle NO2 (WHO standards: Good <25, Moderate 25-50, Poor 50-100, Very Poor >100)
  if (pollutantName === 'NO2') {
    if (unit === 'µg/m³' || unit === 'µg/m3' || unit === 'ug/m3') {
      if (value <= 25) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 50) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      if (value <= 100) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    } else if (unit === 'AQI') {
      if (value <= 50) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 100) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    }
  }
  
  // Handle O3/Ozone
  if (pollutantName === 'O3' || pollutantName === 'OZONE') {
    if (unit === 'AQI') {
      if (value <= 50) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 100) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      if (value <= 150) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    }
  }
  
  // Handle SO2
  if (pollutantName === 'SO2') {
    if (unit === 'AQI') {
      if (value <= 50) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 100) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    }
  }
  
  // Handle CO
  if (pollutantName === 'CO') {
    if (unit === 'AQI') {
      if (value <= 50) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value <= 100) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
    }
  }
  
  // Handle environmental parameters (Temperature, Humidity, etc.)
  if (pollutantName === 'T' || pollutantName === 'TEMP' || pollutantName === 'TEMPERATURE') {
    if (unit === '°C' || unit === 'C') {
      if (value >= 20 && value <= 25) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value >= 15 && value <= 30) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      return { status: "Moderate", color: "#eab308", emoji: "😐" };
    }
  }
  
  if (pollutantName === 'H' || pollutantName === 'HUMIDITY') {
    if (unit === '%') {
      if (value >= 40 && value <= 60) return { status: "Good", color: "#22c55e", emoji: "😊" };
      if (value >= 30 && value <= 70) return { status: "Moderate", color: "#eab308", emoji: "😐" };
      return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
    }
  }
  
  // Default fallback for unknown pollutants
  if (value <= 25) return { status: "Good", color: "#22c55e", emoji: "😊" };
  if (value <= 50) return { status: "Moderate", color: "#eab308", emoji: "😐" };
  if (value <= 100) return { status: "Unhealthy for Sensitive", color: "#f97316", emoji: "😷" };
  return { status: "Unhealthy", color: "#ef4444", emoji: "😨" };
}

export const pollutantChartColors = {
  PM25: "#6366f1",
  PM10: "#22c55e",
  NO2: "#f97316",
  SO2: "#94a3b8",
  O3: "#f59e0b",
  CO: "#64748b",
  T: "#ef4444",
  H: "#0ea5e9",
  NO: "#8b5cf6",
  P: "#14b8a6",
  NH3: "#e11d48"
};

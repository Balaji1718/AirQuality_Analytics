// Convert AQI to actual pollutant units
export function getActualUnit(pollutant, unit) {
  if (unit !== "AQI") return unit;
  
  const unitMap = {
    'PM25': 'µg/m³',
    'PM10': 'µg/m³', 
    'NO2': 'µg/m³',
    'SO2': 'µg/m³',
    'O3': 'µg/m³',
    'CO': 'mg/m³',
    'DEW': '°C',
    'H': '%',
    'T': '°C',
    'W': 'm/s',
    'WG': 'm/s',
    'P': 'hPa',
    'BC': 'µg/m³',
    'NH3': 'µg/m³'
  };
  
  return unitMap[pollutant] || 'µg/m³';
}

// Format timestamp strings to DD/MM/YYYY HH:MM format
export function formatTimestamp(ts) {
  if (!ts) return "-";
  if (ts === "N/A" || ts === "Latest") return ts;
  
  const pad = (n) => String(n).padStart(2, '0');
  
  try {
    // Accept already-short labels
    if (typeof ts !== 'string') ts = String(ts);

    // Common bucket formats created by bucketBy: "YYYY-MM-DD HH:00", "YYYY-MM-DD", "YYYY-MM"
    const ymdHour = /^\d{4}-\d{2}-\d{2} \d{2}:00$/;
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    const ym = /^\d{4}-\d{2}$/;

    if (ymdHour.test(ts)) {
      const parts = ts.split(' ');
      const dateParts = parts[0].split('-');
      const timeParts = parts[1].split(':');
      const day = dateParts[2];
      const month = dateParts[1];
      const year = dateParts[0];
      const hour = timeParts[0];
      return `${day}/${month}/${year} ${hour}:00`;
    }
    if (ymd.test(ts)) {
      const parts = ts.split('-');
      const day = parts[2];
      const month = parts[1];
      const year = parts[0];
      return `${day}/${month}/${year}`;
    }
    if (ym.test(ts)) {
      const parts = ts.split('-');
      const month = parts[1];
      const year = parts[0];
      return `01/${month}/${year}`;
    }

    // Fallback: try parsing ISO or other date strings
    const d = new Date(ts);
    if (!isNaN(d)) {
      const day = pad(d.getUTCDate());
      const month = pad(d.getUTCMonth() + 1);
      const year = d.getUTCFullYear();
      const hour = pad(d.getUTCHours());
      const minute = pad(d.getUTCMinutes());
      
      // If time component is midnight, show date only
      if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0) {
        return `${day}/${month}/${year}`;
      }
      return `${day}/${month}/${year} ${hour}:${minute}`;
    }
  } catch (e) {
    // ignore and fall through
  }
  return ts; // last resort
}

// Formatter used by chart XAxis ticks and tooltip labels
export function formatTick(value) {
  if (!value && value !== 0) return '';
  if (value === 'Latest') return 'Latest';
  return formatTimestamp(value);
}

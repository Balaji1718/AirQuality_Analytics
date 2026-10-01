export function groupSnapshot(results) {
  if (!results || !Array.isArray(results) || results.length === 0) {
    return [];
  }
  
  const map = {};
  results.forEach(r => {
    // Validate required fields
    if (!r || !r.pollutant || typeof r.value !== 'number' || isNaN(r.value)) {
      return; // Skip invalid records
    }
    
    const key = r.pollutant.toUpperCase();
    if (!map[key]) {
      map[key] = { 
        sum: 0, 
        count: 0, 
        unit: r.unit || '' 
      };
    }
    map[key].sum += r.value;
    map[key].count += 1;
  });
  
  return Object.keys(map)
    .filter(k => map[k].count > 0) // Only include pollutants with valid data
    .map(k => ({ 
      pollutant: k, 
      value: +(map[k].sum / map[k].count).toFixed(2), 
      unit: map[k].unit 
    }))
    .sort((a, b) => a.pollutant.localeCompare(b.pollutant)); // Sort for consistency
}

export function bucketBy(results, bucketType) {
  if (!results || !Array.isArray(results) || results.length === 0) {
    return [];
  }
  
  const buckets = {};
  results.forEach(r => {
    // Validate record structure
    if (!r || !r.pollutant || typeof r.value !== 'number' || isNaN(r.value)) {
      return; // Skip invalid records
    }
    
    // Handle different date formats more robustly
    let dateStr = r.dateUTC || r.dateLocal || r.date;
    if (!dateStr) return; // Skip if no date
    
    // Convert date string to proper format if needed
    if (typeof dateStr === 'string' && !dateStr.includes('T') && !dateStr.includes('Z')) {
      // Handle "2025-09-29 14:00:00" format
      dateStr = dateStr.replace(' ', 'T') + 'Z';
    }
    
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return; // Skip invalid dates
    
    let key = "";
    if (bucketType === "hour") {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}-${String(d.getUTCDate()).padStart(2,"0")} ${String(d.getUTCHours()).padStart(2,"0")}:00`;
    } else if (bucketType === "day") {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}-${String(d.getUTCDate()).padStart(2,"0")}`;
    } else if (bucketType === "month") {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,"0")}`;
    } else {
      key = d.toISOString();
    }
    if (!buckets[key]) buckets[key] = {};
    if (!buckets[key][r.pollutant]) buckets[key][r.pollutant] = { sum: 0, count: 0 };
    buckets[key][r.pollutant].sum += r.value;
    buckets[key][r.pollutant].count += 1;
  });
  const result = Object.keys(buckets).sort().map(key => {
    const obj = { time: key };
    Object.keys(buckets[key]).forEach(p => {
      obj[p.toUpperCase()] = +(buckets[key][p].sum / buckets[key][p].count).toFixed(2);
    });
    return obj;
  });
  return result;
}

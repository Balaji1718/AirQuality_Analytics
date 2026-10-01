const axios = require("axios");
const path = require("path");
const fs = require("fs");
const NodeCache = require("node-cache");
const { pool, storeAirQualityData } = require('../db');
const { normalizePollutant, coerceNumber, normalizeLocation } = require('../utils/normalize');
const {
  validateLocationMatch,
  findIndianCity,
  getStandardCoordinates,
  isWithinIndiaBounds
} = require('../utils/locationValidator');

// In-memory cache with standard 5-minute TTL
const cache = new NodeCache({ stdTTL: 300 });

// Request configuration
const REQUEST_TIMEOUT = 15000;
const MAX_RESULTS_PER_API = 200;

const OPENAQ_API = process.env.OPENAQ_API || "https://api.openaq.org/v3";
const HEADERS = process.env.OPENAQ_API_KEY ? { "X-API-Key": process.env.OPENAQ_API_KEY } : {};

const API_SOURCES = {
  openaq: {
    name: "OpenAQ",
    baseUrl: "https://api.openaq.org/v3",
    headers: HEADERS,
    coverage: "primary"
  },
  waqi: {
    name: "World Air Quality Index",
    baseUrl: "https://api.waqi.info",
    token: process.env.WAQI_TOKEN || "demo",
    coverage: "11000+ stations worldwide"
  },
  openweather: {
    name: "OpenWeatherMap Air Pollution",
    baseUrl: "https://api.openweathermap.org/data/2.5/air_pollution",
    token: process.env.OPENWEATHER_API_KEY,
    coverage: "global coordinates"
  }
};

// Load global countries database
let globalCountriesDatabase = [];
let countryCoverageMap = {};
let regionalCoverageMap = {};

try {
  const countriesPath = path.join(__dirname, '..', 'countries_193.json');
  if (fs.existsSync(countriesPath)) {
    const countriesData = JSON.parse(fs.readFileSync(countriesPath, 'utf8'));
    globalCountriesDatabase = countriesData.countries || [];
  }

  const coveragePath = path.join(__dirname, '..', 'coverage_map.json');
  if (fs.existsSync(coveragePath)) {
    countryCoverageMap = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
  }

  const regionalCoveragePath = path.join(__dirname, '..', 'regional_coverage.json');
  if (fs.existsSync(regionalCoveragePath)) {
    regionalCoverageMap = JSON.parse(fs.readFileSync(regionalCoveragePath, 'utf8'));
  }
} catch (err) {
  console.error('⚠️ Could not load global countries database in airQualityService:', err.message);
}

// OpenAQ locations cache
let locationsCache = { ts: 0, data: [] };

async function loadLocations() {
  const now = Date.now();
  if (locationsCache.data.length && now - locationsCache.ts < 24 * 3600 * 1000) {
    return locationsCache.data;
  }
  const res = await axios.get(`${OPENAQ_API}/locations?limit=1000`, { headers: HEADERS });
  const raw = res.data.results || [];
  const normalized = raw.map(loc => {
    try {
      if (loc && loc.country && typeof loc.country === 'string') {
        loc.country = { name: loc.country };
      }
    } catch (e) {
      // ignore individual normalization errors
    }
    return loc;
  });
  locationsCache = { ts: now, data: normalized };
  return locationsCache.data;
}

function normalizeSearchText(value = "") {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getLocationCountryName(loc) {
  try {
    if (!loc || !loc.country) return '';
    if (typeof loc.country === 'string') return loc.country;
    if (typeof loc.country.name === 'string' && loc.country.name.trim()) return loc.country.name;
    if (typeof loc.country.code === 'string' && loc.country.code.trim()) return loc.country.code;
    return '';
  } catch (e) {
    return '';
  }
}

async function findLocationsByCity(cityName) {
  console.log(`🔍 Finding locations for: ${cityName}`);
  try {
    const locations = await loadLocations();
    const lowerCity = cityName.trim().toLowerCase();

    const countryMappings = {
      'america': 'United States',
      'us': 'United States',
      'usa': 'United States',
      'united states': 'United States',
      'united states of america': 'United States',
      'uk': 'United Kingdom',
      'britain': 'United Kingdom',
      'england': 'United Kingdom',
      'oz': 'Australia',
      'aus': 'Australia',
      'in': 'India',
      'cn': 'China',
      'br': 'Brazil',
      'mx': 'Mexico'
    };

    const mapped = countryMappings[lowerCity];
    if (mapped) {
      const countryLocations = locations.filter(loc => getLocationCountryName(loc).toLowerCase() === mapped.toLowerCase());
      if (countryLocations.length > 0) {
        return countryLocations;
      }
    }

    const directCountry = locations.filter(loc => getLocationCountryName(loc).toLowerCase().includes(lowerCity));
    if (directCountry.length > 0) {
      return directCountry;
    }

    let cityMatches = locations.filter(loc => {
      const locName = (loc.name || '').toLowerCase();
      const locLocality = (loc.locality || '').toLowerCase();
      return locName.includes(lowerCity) || locLocality.includes(lowerCity);
    });
    if (cityMatches.length > 0) {
      return cityMatches;
    }

    cityMatches = locations.filter(loc => {
      const full = `${loc.name || ''} ${loc.locality || ''} ${getLocationCountryName(loc) || ''}`.toLowerCase();
      return full.includes(lowerCity);
    });
    if (cityMatches.length > 0) {
      return cityMatches;
    }

    const suggestions = locations.filter(loc => {
      const c = loc.country?.name;
      return ['United States', 'India', 'China', 'United Kingdom', 'Canada', 'Australia'].includes(c);
    });
    return suggestions;
  } catch (err) {
    console.error(`❌ Error finding locations for ${cityName}:`, err.message);
    return [];
  }
}

function findCountryByQuery(query = "") {
  const normalized = normalizeSearchText(query);
  if (!normalized) return null;

  const aliases = {
    usa: 'United States',
    us: 'United States',
    america: 'United States',
    'united states of america': 'United States',
    uk: 'United Kingdom',
    britain: 'United Kingdom',
    england: 'United Kingdom',
    uae: 'United Arab Emirates',
    drc: 'Democratic Republic of Congo',
    russia: 'Russia',
    southkorea: 'South Korea',
    northkorea: 'North Korea',
    ivorycoast: "Cote d'Ivoire"
  };

  const aliasMatch = aliases[normalized.replace(/\s+/g, '')] || aliases[normalized];
  if (aliasMatch) {
    const country = globalCountriesDatabase.find(c => normalizeSearchText(c.name) === normalizeSearchText(aliasMatch));
    if (country) return country;
  }

  let exact = globalCountriesDatabase.find(c =>
    normalizeSearchText(c.name) === normalized ||
    normalizeSearchText(c.iso2 || '') === normalized ||
    normalizeSearchText(c.iso3 || '') === normalized
  );
  if (exact) return exact;

  exact = globalCountriesDatabase.find(c => normalizeSearchText(c.name).includes(normalized));
  return exact || null;
}

function classifySearchIntent(query) {
  const norm = query.toLowerCase().trim();

  // 1. Station check (evaluated first)
  const stationKeywords = [
    'cpcb', 'dpcc', 'spcb', 'aqms', 'monitor', 'station', 'university', 'school',
    'technological', 'institute', 'hospital', 'airport', 'residential', 'industrial',
    'high school', 'metro'
  ];
  const isStation = stationKeywords.some(keyword => norm.includes(keyword)) || norm.startsWith('@');
  if (isStation) {
    return { level: 'station', resolvedName: query };
  }

  // 2. Country check
  const country = findCountryByQuery(norm);
  if (country) {
    return { level: 'country', entity: country, resolvedName: country.name };
  }

  // 3. State/Region check
  const stateKeys = [
    'karnataka', 'tamil nadu', 'maharashtra', 'delhi', 'west bengal', 'telangana', 
    'rajasthan', 'uttar pradesh', 'haryana', 'gujarat', 'bihar', 'texas', 
    'california', 'new york', 'illinois', 'florida', 'washington', 'ontario', 
    'british columbia', 'quebec'
  ];
  const matchedState = stateKeys.find(state => norm === state || norm.includes(state));
  if (matchedState) {
    const resolvedState = matchedState.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
    return { level: 'region', entity: resolvedState, resolvedName: resolvedState };
  }

  // 4. City check
  const indianCity = findIndianCity(norm);
  if (indianCity) {
    return { level: 'city', entity: indianCity, resolvedName: indianCity.canonical };
  }

  // 5. Locality check
  const knownLocalities = ['hebbal', 'velachery', 'royapuram', 'arumbakkam', 'sion', 'jadavpur', 'hadapsar', 'mundka', 'narela'];
  const isLocality = knownLocalities.some(loc => norm.includes(loc));
  if (isLocality) {
    return { level: 'locality', resolvedName: query };
  }

  return { level: 'city', resolvedName: query };
}

async function buildHierarchicalSearchContext(rawQuery = "") {
  const query = (rawQuery || '').trim();
  if (!query) {
    return {
      query,
      level: 'city',
      country: null,
      state: null,
      apiQueries: [],
      displayLabel: ''
    };
  }

  const norm = query.toLowerCase();
  
  // 1. Station check (evaluated first)
  const stationKeywords = [
    'cpcb', 'dpcc', 'spcb', 'aqms', 'monitor', 'station', 'university', 'school',
    'technological', 'institute', 'hospital', 'airport', 'residential', 'industrial',
    'high school', 'metro'
  ];
  const isStation = stationKeywords.some(keyword => norm.includes(keyword)) || norm.startsWith('@');
  if (isStation) {
    return {
      query,
      level: 'station',
      country: null,
      regionCandidates: [],
      apiQueries: [query],
      displayLabel: query
    };
  }

  const parts = query.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    return {
      query,
      level: 'city',
      country: null,
      state: null,
      apiQueries: [query],
      displayLabel: query
    };
  }

  try {
    const COUNTRY_ALIASES = {
      usa: 'United States', us: 'United States', america: 'United States',
      'united states of america': 'United States',
      uk: 'United Kingdom', britain: 'United Kingdom', england: 'United Kingdom',
      uae: 'United Arab Emirates', emirates: 'United Arab Emirates',
      russia: 'Russia', russianfederation: 'Russia',
      southkorea: 'South Korea', korea: 'South Korea',
      northkorea: 'North Korea',
      drc: 'Democratic Republic of Congo',
      ivorycoast: "Cote d'Ivoire",
      deutschland: 'Germany', allemagne: 'Germany',
      españa: 'Spain', espana: 'Spain',
      brasil: 'Brazil',
      inde: 'India', bharat: 'India',
      nihon: 'Japan', nippon: 'Japan',
      zhongguo: 'China',
    };

    const resolveDbCountry = async (name) => {
      const normalized = name.toLowerCase().trim().replace(/\s+/g, '');
      const aliasResolved = COUNTRY_ALIASES[normalized] || COUNTRY_ALIASES[name.toLowerCase().trim()] || name;
      const countryQuery = await pool.query(
        'SELECT * FROM aqi_countries WHERE LOWER(country_name) = LOWER($1) OR LOWER(iso2) = LOWER($1) OR LOWER(iso3) = LOWER($1) LIMIT 1',
        [aliasResolved]
      );
      if (countryQuery.rowCount > 0) return countryQuery.rows[0];
      const fallback = await pool.query(
        'SELECT * FROM aqi_countries WHERE LOWER(country_name) = LOWER($1) OR LOWER(iso2) = LOWER($1) OR LOWER(iso3) = LOWER($1) LIMIT 1',
        [name]
      );
      return fallback.rowCount > 0 ? fallback.rows[0] : null;
    };

    const resolveDbState = async (name, countryId = null) => {
      let queryStr = `
        SELECT s.*, c.country_name, c.iso2 
        FROM aqi_states s 
        JOIN aqi_countries c ON s.country_id = c.id 
        WHERE LOWER(s.state_name) = LOWER($1) OR LOWER(s.state_code) = LOWER($1)
      `;
      const params = [name];
      if (countryId) {
        queryStr += ' AND s.country_id = $2';
        params.push(countryId);
      }
      queryStr += ' LIMIT 1';
      const stateQuery = await pool.query(queryStr, params);
      return stateQuery.rowCount > 0 ? stateQuery.rows[0] : null;
    };

    const getPreferredRegions = async (countryId, countryName) => {
      const statesQuery = await pool.query(
        'SELECT state_name FROM aqi_states WHERE country_id = $1 ORDER BY city_count DESC LIMIT 8',
        [countryId]
      );
      let preferredRegions = statesQuery.rows.map(r => r.state_name);
      if (preferredRegions.length === 0) {
        const regionalData = regionalCoverageMap[countryName] || null;
        const regions = regionalData?.regions ? Object.entries(regionalData.regions) : [];
        preferredRegions = regions.map(([regionName]) => regionName).slice(0, 8);
      }
      return preferredRegions;
    };

    const getStateCities = async (stateId) => {
      const citiesQuery = await pool.query(
        'SELECT city_name FROM aqi_cities WHERE state_id = $1 ORDER BY population DESC, importance_rank DESC LIMIT 8',
        [stateId]
      );
      return citiesQuery.rows.map(r => r.city_name);
    };

    // CASE 1: Single query part
    if (parts.length === 1) {
      const p = parts[0];

      const dbCountry = await resolveDbCountry(p);
      if (dbCountry) {
        const preferredRegions = await getPreferredRegions(dbCountry.id, dbCountry.country_name);
        const apiQueries = preferredRegions.length > 0
          ? preferredRegions.map(region => `${region}, ${dbCountry.country_name}`)
          : [dbCountry.country_name];

        return {
          query,
          level: 'country',
          country: { name: dbCountry.country_name, iso2: dbCountry.iso2, id: dbCountry.id },
          regionCandidates: preferredRegions,
          apiQueries,
          displayLabel: dbCountry.country_name
        };
      }

      const dbState = await resolveDbState(p);
      if (dbState) {
        const stateCities = await getStateCities(dbState.id);
        const apiQueries = stateCities.length > 0
          ? stateCities.map(city => `${city}, ${dbState.state_name}, ${dbState.country_name}`)
          : [`${dbState.state_name}, ${dbState.country_name}`, dbState.state_name];

        return {
          query,
          level: 'region',
          country: { name: dbState.country_name, iso2: dbState.iso2, id: dbState.country_id },
          state: dbState.state_name,
          regionCandidates: [dbState.state_name],
          apiQueries,
          displayLabel: `${dbState.state_name}, ${dbState.country_name}`
        };
      }

      const knownLocalities = ['hebbal', 'velachery', 'royapuram', 'arumbakkam', 'sion', 'jadavpur', 'hadapsar', 'mundka', 'narela'];
      const matchedLocality = knownLocalities.find(loc => norm.includes(loc));
      if (matchedLocality) {
        const localityToCity = {
          'hebbal': 'Bengaluru',
          'velachery': 'Chennai',
          'royapuram': 'Chennai',
          'arumbakkam': 'Chennai',
          'sion': 'Mumbai',
          'jadavpur': 'Kolkata',
          'hadapsar': 'Pune',
          'mundka': 'Delhi',
          'narela': 'Delhi'
        };
        const cityName = localityToCity[matchedLocality];
        const cityQuery = await pool.query(
          `SELECT ci.*, s.state_name, c.country_name, c.iso2 
           FROM aqi_cities ci 
           LEFT JOIN aqi_states s ON ci.state_id = s.id 
           JOIN aqi_countries c ON ci.country_id = c.id 
           WHERE LOWER(ci.city_name) = LOWER($1) 
           LIMIT 1`,
          [cityName]
        );
        if (cityQuery.rowCount > 0) {
          const row = cityQuery.rows[0];
          return {
            query,
            level: 'locality',
            country: { name: row.country_name, iso2: row.iso2, id: row.country_id },
            state: row.state_name,
            city: row.city_name,
            apiQueries: [`${query}, ${row.city_name}, ${row.country_name}`, `${query}, ${row.country_name}`, query],
            displayLabel: `${query}, ${row.city_name}, ${row.country_name}`
          };
        }
      }

      const cityQuery = await pool.query(
        `SELECT ci.*, s.state_name, c.country_name, c.iso2 
         FROM aqi_cities ci 
         LEFT JOIN aqi_states s ON ci.state_id = s.id 
         JOIN aqi_countries c ON ci.country_id = c.id 
         WHERE LOWER(ci.city_name) = LOWER($1) 
         ORDER BY 
           CASE WHEN c.country_name = 'India' THEN 1 ELSE 2 END,
           ci.importance_rank DESC NULLS LAST, 
           ci.population DESC NULLS LAST 
         LIMIT 1`,
        [p]
      );
      if (cityQuery.rowCount > 0) {
        const row = cityQuery.rows[0];
        const displayLabel = row.state_name && row.state_name !== 'General Region'
          ? `${row.city_name}, ${row.state_name}, ${row.country_name}`
          : `${row.city_name}, ${row.country_name}`;

        const apiQueries = [];
        if (row.state_name && row.state_name !== 'General Region') {
          apiQueries.push(`${row.city_name}, ${row.state_name}, ${row.country_name}`);
        }
        apiQueries.push(`${row.city_name}, ${row.country_name}`);
        apiQueries.push(row.city_name);

        return {
          query,
          level: 'city',
          country: { name: row.country_name, iso2: row.iso2, id: row.country_id },
          state: row.state_name,
          apiQueries,
          displayLabel
        };
      }
    }

    // CASE 2: Two query parts
    if (parts.length === 2) {
      const dbCountry = await resolveDbCountry(parts[1]);
      if (dbCountry) {
        const dbState = await resolveDbState(parts[0], dbCountry.id);
        if (dbState) {
          const stateCities = await getStateCities(dbState.id);
          const apiQueries = stateCities.length > 0
            ? stateCities.map(city => `${city}, ${dbState.state_name}, ${dbCountry.country_name}`)
            : [`${dbState.state_name}, ${dbCountry.country_name}`, dbState.state_name];

          return {
            query,
            level: 'region',
            country: { name: dbCountry.country_name, iso2: dbCountry.iso2, id: dbCountry.id },
            state: dbState.state_name,
            regionCandidates: [dbState.state_name],
            apiQueries,
            displayLabel: `${dbState.state_name}, ${dbCountry.country_name}`
          };
        }

        const cityQuery = await pool.query(
          `SELECT ci.*, s.state_name, c.country_name, c.iso2 
           FROM aqi_cities ci 
           LEFT JOIN aqi_states s ON ci.state_id = s.id 
           JOIN aqi_countries c ON ci.country_id = c.id 
           WHERE LOWER(ci.city_name) = LOWER($1) AND ci.country_id = $2 
           ORDER BY ci.importance_rank DESC NULLS LAST, ci.population DESC NULLS LAST 
           LIMIT 1`,
          [parts[0], dbCountry.id]
        );
        if (cityQuery.rowCount > 0) {
          const row = cityQuery.rows[0];
          const displayLabel = row.state_name && row.state_name !== 'General Region'
            ? `${row.city_name}, ${row.state_name}, ${row.country_name}`
            : `${row.city_name}, ${row.country_name}`;

          const apiQueries = [];
          if (row.state_name && row.state_name !== 'General Region') {
            apiQueries.push(`${row.city_name}, ${row.state_name}, ${row.country_name}`);
          }
          apiQueries.push(`${row.city_name}, ${row.country_name}`);
          apiQueries.push(row.city_name);

          return {
            query,
            level: 'city',
            country: { name: row.country_name, iso2: row.iso2, id: row.country_id },
            state: row.state_name,
            apiQueries,
            displayLabel
          };
        }
      }

      const dbState = await resolveDbState(parts[1]);
      if (dbState) {
        const cityQuery = await pool.query(
          `SELECT ci.*, s.state_name, c.country_name, c.iso2 
           FROM aqi_cities ci 
           LEFT JOIN aqi_states s ON ci.state_id = s.id 
           JOIN aqi_countries c ON ci.country_id = c.id 
           WHERE LOWER(ci.city_name) = LOWER($1) AND ci.state_id = $2 
           ORDER BY ci.importance_rank DESC NULLS LAST, ci.population DESC NULLS LAST 
           LIMIT 1`,
          [parts[0], dbState.id]
        );
        if (cityQuery.rowCount > 0) {
          const row = cityQuery.rows[0];
          const displayLabel = row.state_name && row.state_name !== 'General Region'
            ? `${row.city_name}, ${row.state_name}, ${row.country_name}`
            : `${row.city_name}, ${row.country_name}`;

          const apiQueries = [];
          if (row.state_name && row.state_name !== 'General Region') {
            apiQueries.push(`${row.city_name}, ${row.state_name}, ${row.country_name}`);
          }
          apiQueries.push(`${row.city_name}, ${row.country_name}`);
          apiQueries.push(row.city_name);

          return {
            query,
            level: 'city',
            country: { name: row.country_name, iso2: row.iso2, id: row.country_id },
            state: row.state_name,
            apiQueries,
            displayLabel
          };
        }
      }
    }

    // CASE 3: Three or more query parts
    if (parts.length >= 3) {
      const dbCountry = await resolveDbCountry(parts[parts.length - 1]);
      if (dbCountry) {
        const dbState = await resolveDbState(parts[parts.length - 2], dbCountry.id);
        if (dbState) {
          const cityQuery = await pool.query(
            `SELECT ci.*, s.state_name, c.country_name, c.iso2 
             FROM aqi_cities ci 
             LEFT JOIN aqi_states s ON ci.state_id = s.id 
             JOIN aqi_countries c ON ci.country_id = c.id 
             WHERE LOWER(ci.city_name) = LOWER($1) AND ci.state_id = $2 AND ci.country_id = $3 
             ORDER BY ci.importance_rank DESC NULLS LAST, ci.population DESC NULLS LAST 
             LIMIT 1`,
            [parts[0], dbState.id, dbCountry.id]
          );
          if (cityQuery.rowCount > 0) {
            const row = cityQuery.rows[0];
            const displayLabel = `${row.city_name}, ${row.state_name}, ${row.country_name}`;
            const apiQueries = [
              `${row.city_name}, ${row.state_name}, ${row.country_name}`,
              `${row.city_name}, ${row.country_name}`,
              row.city_name
            ];

            return {
              query,
              level: 'city',
              country: { name: row.country_name, iso2: row.iso2, id: row.country_id },
              state: row.state_name,
              apiQueries,
              displayLabel
            };
          }
        }
      }
    }
  } catch (err) {
    console.error('⚠️ Database context resolution failed, falling back to local matches:', err.message);
  }

  // Fallback to local files if database lookup was unsuccessful
  const queryCity = findIndianCity(query);
  return {
    query,
    level: 'city',
    country: queryCity ? { name: 'India', iso2: 'IN' } : null,
    state: queryCity?.state || null,
    apiQueries: queryCity ? [`${queryCity.canonical}, India`, queryCity.canonical] : [query],
    displayLabel: queryCity ? `${queryCity.canonical}, India` : query
  };
}

function getMeasurementCoordinates(item) {
  if (!item) return null;
  if (item.coordinates) {
    if (Array.isArray(item.coordinates)) {
      return { lat: coerceNumber(item.coordinates[0]), lon: coerceNumber(item.coordinates[1]) };
    }
    if (typeof item.coordinates === 'object') {
      return {
        lat: coerceNumber(item.coordinates.latitude ?? item.coordinates.lat),
        lon: coerceNumber(item.coordinates.longitude ?? item.coordinates.lon ?? item.coordinates.lng)
      };
    }
  }
  if (item.latitude !== undefined && item.longitude !== undefined) {
    return { lat: coerceNumber(item.latitude), lon: coerceNumber(item.longitude) };
  }
  return null;
}

function buildResolvedLocationMetadata(results, searchContext, fallbackQuery, source) {
  const first = (results || []).find(item => item && (item.location || item.city || item.country || item.providerLocation)) || {};
  const location = first.providerLocation || first.location || '';
  const city = first.city || '';
  const country = first.country || searchContext.country?.name || '';
  const state = first.state || searchContext.state || '';
  const coordinates = getMeasurementCoordinates(first);

  const candidateLabel = normalizeLocation(
    [first.providerLocation || location || city || searchContext.displayLabel || fallbackQuery, state, country]
      .filter(Boolean)
      .join(', ')
  );

  return {
    resolvedLocation: searchContext.level === 'country'
      ? (searchContext.displayLabel || candidateLabel || fallbackQuery)
      : (candidateLabel || searchContext.displayLabel || fallbackQuery),
    resolvedCoordinates: coordinates,
    providerLocation: location || null,
    stationMetadata: first.stationMetadata || null,
    searchContext: {
      level: searchContext.level,
      country: searchContext.country?.name || country || null,
      state: state || null,
      regionCandidates: searchContext.regionCandidates || [],
      matchedRegion: searchContext.matchedRegion || null,
      queryCandidates: searchContext.apiQueries || [],
      source: source || null,
    },
  };
}

function groupSnapshot(results) {
  if (!Array.isArray(results) || results.length === 0) return [];

  const stationsMap = new Map();
  results.forEach(r => {
    const stationKey = r.providerLocation || r.location || 'Unknown Station';
    if (!stationsMap.has(stationKey)) {
      stationsMap.set(stationKey, []);
    }
    stationsMap.get(stationKey).push(r);
  });

  const stationEntries = Array.from(stationsMap.entries());
  let targetResults = results;

  if (stationEntries.length > 1) {
    stationEntries.sort((a, b) => {
      const aConf = a[1][0]?.stationMetadata?.confidence || 0;
      const bConf = b[1][0]?.stationMetadata?.confidence || 0;
      if (bConf !== aConf) return bConf - aConf;
      return b[1].length - a[1].length;
    });
    targetResults = stationEntries[0][1];
    console.log(`📊 groupSnapshot: detected ${stationEntries.length} stations. Using primary station "${stationEntries[0][0]}" to prevent averaging unrelated stations.`);
  }

  const map = {};
  targetResults.forEach(r => {
    const key = normalizePollutant(r.pollutant);
    if (!key) return;
    if (!map[key]) map[key] = { sum: 0, count: 0, unit: r.unit };
    map[key].sum += r.value;
    map[key].count += 1;
  });
  return Object.keys(map).map(k => ({ pollutant: k, value: +(map[k].sum / map[k].count).toFixed(2), unit: map[k].unit }));
}

function getUnitForPollutant(parameter) {
  const units = {
    'pm25': 'µg/m³',
    'pm10': 'µg/m³',
    'no2': 'µg/m³',
    'so2': 'µg/m³',
    'o3': 'µg/m³',
    'co': 'mg/m³'
  };
  return units[parameter] || 'µg/m³';
}

function parseTimeString(t) {
  if (!t) return { hours: 0, minutes: 0 };
  const parts = t.split(":");
  const h = parseInt(parts[0], 10) || 0;
  const m = parseInt(parts[1], 10) || 0;
  return { hours: h, minutes: m };
}

async function getCoordinatesForCity(cityName) {
  try {
    const geoUrl = `http://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(cityName)}&limit=1&appid=${process.env.OPENWEATHER_API_KEY || 'demo'}`;
    const response = await axios.get(geoUrl);
    if (response.data && response.data.length > 0) {
      return {
        lat: response.data[0].lat,
        lon: response.data[0].lon,
        country: response.data[0].country,
        state: response.data[0].state || null,
        name: response.data[0].name || null
      };
    }
  } catch (err) {
    console.log('Geocoding failed:', err.message);
  }
  
  const cityCoords = {
    'delhi': { lat: 28.6139, lon: 77.2090, country: 'IN' },
    'mumbai': { lat: 19.0760, lon: 72.8777, country: 'IN' },
    'chennai': { lat: 13.0827, lon: 80.2707, country: 'IN' },
    'bangalore': { lat: 12.9716, lon: 77.5946, country: 'IN' },
    'kolkata': { lat: 22.5726, lon: 88.3639, country: 'IN' },
    'hyderabad': { lat: 17.3850, lon: 78.4867, country: 'IN' },
    'pune': { lat: 18.5204, lon: 73.8567, country: 'IN' },
    'moscow': { lat: 55.7558, lon: 37.6176, country: 'RU' },
    'tehran': { lat: 35.6892, lon: 51.3890, country: 'IR' },
    'seoul': { lat: 37.5665, lon: 126.9780, country: 'KR' },
    'caracas': { lat: 10.4806, lon: -66.9036, country: 'VE' },
    'havana': { lat: 23.1136, lon: -82.3666, country: 'CU' },
    'beirut': { lat: 33.8938, lon: 35.5018, country: 'LB' },
    'damascus': { lat: 33.5138, lon: 36.2765, country: 'SY' },
    'salem': { lat: 11.6643, lon: 78.1460, country: 'IN', state: 'Tamil Nadu', name: 'Salem' },
    'tirunelveli': { lat: 8.7139, lon: 77.7567, country: 'IN', state: 'Tamil Nadu', name: 'Tirunelveli' }
  };
  
  const cityKey = cityName.toLowerCase().trim();
  return cityCoords[cityKey] || null;
}

async function fetchFromWAQI(cityName, targetCountry = null, targetState = null) {
  try {
    console.log(`🔍 Using WAQI search endpoint for station discovery: ${cityName}`);
    const searchUrl = `${API_SOURCES.waqi.baseUrl}/search/?keyword=${encodeURIComponent(cityName)}&token=${API_SOURCES.waqi.token}`;
    const searchResponse = await axios.get(searchUrl);
    
    let stationsToFetch = [];
    if (searchResponse.data && searchResponse.data.status === "ok" && Array.isArray(searchResponse.data.data)) {
      stationsToFetch = searchResponse.data.data;
    }
    
    if (stationsToFetch.length === 0) {
      console.log(`⚠️ No stations found via search, falling back to direct feed lookup for ${cityName}`);
      const directUrl = `${API_SOURCES.waqi.baseUrl}/feed/${encodeURIComponent(cityName)}/?token=${API_SOURCES.waqi.token}`;
      const directResponse = await axios.get(directUrl);
      if (directResponse.data && directResponse.data.status === "ok" && directResponse.data.data) {
        stationsToFetch = [directResponse.data.data];
      }
    }
    
    if (stationsToFetch.length === 0) {
      return { success: false, error: 'No stations found from WAQI API' };
    }
    
    const maxStationsToFetch = 5;
    const topStations = stationsToFetch.slice(0, maxStationsToFetch);
    const results = [];
    
    const fetchPromises = topStations.map(async (stationInfo) => {
      try {
        const feedId = stationInfo.uid !== undefined ? `@${stationInfo.uid}` : stationInfo.idx !== undefined ? `@${stationInfo.idx}` : null;
        let url;
        if (feedId) {
          url = `${API_SOURCES.waqi.baseUrl}/feed/${feedId}/?token=${API_SOURCES.waqi.token}`;
        } else if (stationInfo.city?.name) {
          url = `${API_SOURCES.waqi.baseUrl}/feed/${encodeURIComponent(stationInfo.city.name)}/?token=${API_SOURCES.waqi.token}`;
        } else if (stationInfo.station?.name) {
          url = `${API_SOURCES.waqi.baseUrl}/feed/${encodeURIComponent(stationInfo.station.name)}/?token=${API_SOURCES.waqi.token}`;
        } else {
          return;
        }
        
        const response = await axios.get(url);
        if (response.data && response.data.status === "ok" && response.data.data) {
          const data = response.data.data;
          const stationName = data.city?.name || stationInfo.station?.name || `Station ${stationInfo.uid || stationInfo.idx}`;
          const stationGeo = data.city?.geo || stationInfo.station?.geo || null;
          
          const locationValidation = validateLocationMatch(
            cityName,
            stationName,
            stationGeo ? { lat: stationGeo[0], lon: stationGeo[1] } : null,
            null,
            targetCountry,
            targetState
          );
          
          if (!locationValidation.isValid) {
            console.log(`❌ WAQI location mismatch for ${cityName} against station "${stationName}": ${locationValidation.reason}`);
            return;
          }
          
          const stationId = data.idx || stationInfo.uid || stationInfo.idx || 'Unknown';
          const coordinatesObj = locationValidation.normalized.coordinates;
          const coordinatesArr = coordinatesObj ? [coordinatesObj.lat, coordinatesObj.lon] : null;
          
          const stationMetadata = {
            stationId: stationId,
            stationName: stationName,
            coordinates: coordinatesObj,
            confidence: locationValidation.confidence
          };
          
          if (data.iaqi) {
            Object.keys(data.iaqi).forEach(pollutant => {
              if (data.iaqi[pollutant] && data.iaqi[pollutant].v !== undefined) {
                const value = data.iaqi[pollutant].v;
                if (value >= 0 && value <= 500) {
                  results.push({
                    pollutant: pollutant,
                    parameter: pollutant,
                    value: value,
                    unit: 'AQI',
                    dateUTC: data.time?.s || new Date().toISOString(),
                    dateLocal: data.time?.s || new Date().toISOString(),
                    location: `${locationValidation.normalized.city}, ${locationValidation.normalized.country}`,
                    providerLocation: stationName,
                    stationMetadata: stationMetadata,
                    city: locationValidation.normalized.city,
                    coordinates: coordinatesArr,
                    source: 'WAQI',
                    validation: {
                      confidence: locationValidation.confidence,
                      method: 'keyword_search'
                    }
                  });
                }
              }
            });
          }
        }
      } catch (feedErr) {
        console.log(`Failed fetching details for WAQI station ${stationInfo.uid || stationInfo.idx}: ${feedErr.message}`);
      }
    });
    
    await Promise.all(fetchPromises);
    
    if (results.length === 0) {
      return { success: false, error: 'No valid pollutant data found' };
    }
    
    const firstWithCoords = results.find(r => r.coordinates);
    const coordinates = firstWithCoords ? { lat: firstWithCoords.coordinates[0], lon: firstWithCoords.coordinates[1] } : null;
    
    return {
      success: true,
      source: 'WAQI',
      city: cityName,
      results: results,
      coordinates: coordinates
    };
  } catch (err) {
    console.log(`❌ WAQI API failed for ${cityName}:`, err.message);
    return { success: false, error: err.message };
  }
}

async function fetchFromOpenWeather(cityName, targetCountry = null, targetState = null) {
  try {
    if (!process.env.OPENWEATHER_API_KEY) {
      return { success: false, error: 'OpenWeather API key not configured' };
    }
    
    const standardCoords = getStandardCoordinates(cityName);
    let coords = standardCoords;
    
    if (!coords) {
      coords = await getCoordinatesForCity(cityName);
    }
    
    if (!coords) {
      return { success: false, error: 'Could not get coordinates for city' };
    }
    
    if (!isWithinIndiaBounds(coords.lat, coords.lon) && standardCoords) {
      console.log(`⚠️ OpenWeather coordinates outside India bounds for ${cityName}, using standard coordinates`);
      coords = standardCoords;
    }
    
    const url = `${API_SOURCES.openweather.baseUrl}?lat=${coords.lat}&lon=${coords.lon}&appid=${process.env.OPENWEATHER_API_KEY}`;
    console.log(`🌤️ Fetching OpenWeather data for ${cityName} at ${coords.lat}, ${coords.lon}`);
    
    const response = await axios.get(url);
    
    if (response.data && response.data.list && response.data.list.length > 0) {
      const data = response.data.list[0];
      
      let resolvedCountry = targetCountry;
      let resolvedState = targetState;
      
      if (!resolvedCountry && coords.country) {
        const countryObj = findCountryByQuery(coords.country);
        resolvedCountry = countryObj ? countryObj.name : coords.country;
      }
      if (!resolvedState && coords.state) {
        resolvedState = coords.state;
      }

      const locationValidation = validateLocationMatch(
        cityName, 
        coords.name || cityName, 
        coords,
        null,
        resolvedCountry,
        resolvedState
      );
      
      if (!locationValidation.isValid) {
        console.log(`❌ OpenWeather location validation failed for ${cityName}: ${locationValidation.reason}`);
        return { 
          success: false, 
          error: `Location validation failed: ${locationValidation.reason}`,
          validation: locationValidation
        };
      }
      
      console.log(`✅ OpenWeather location validated for ${cityName} (confidence: ${locationValidation.confidence.toFixed(2)})`);
      
      const results = [];
      
      if (data.components) {
        Object.keys(data.components).forEach(pollutant => {
          const value = data.components[pollutant];
          if (value !== undefined && value >= 0) {
            const normalizedPollutant = pollutant.toString().toLowerCase().replace(/[^a-z0-9]/g, '');
            const unit = normalizedPollutant === 'co' ? 'mg/m³' : 'µg/m³';
            
            const maxValues = { pm25: 1000, pm10: 1000, no2: 500, so2: 500, co: 100, o3: 500 };
            const maxValue = maxValues[normalizedPollutant] || 1000;
            
            if (value <= maxValue) {
              const displayLocation = `${locationValidation.normalized.city}, ${locationValidation.normalized.state ? locationValidation.normalized.state + ', ' : ''}${locationValidation.normalized.country}`;
              results.push({
                pollutant: normalizedPollutant,
                parameter: normalizedPollutant,
                value: value,
                unit: unit,
                dateUTC: new Date(data.dt * 1000).toISOString(),
                dateLocal: new Date(data.dt * 1000).toISOString(),
                location: displayLocation,
                providerLocation: `${displayLocation} (OpenWeather)`,
                stationMetadata: {
                  stationId: `OW_${locationValidation.normalized.city}_${coords.lat}_${coords.lon}`,
                  stationName: `${displayLocation} (OpenWeather)`,
                  coordinates: coords,
                  confidence: locationValidation.confidence
                },
                city: locationValidation.normalized.city,
                coordinates: [coords.lat, coords.lon],
                source: 'OpenWeather',
                validation: {
                  confidence: locationValidation.confidence,
                  method: standardCoords ? 'standard_coordinates' : 'geocoding'
                }
              });
            } else {
              console.log(`⚠️ Skipping invalid ${normalizedPollutant} value: ${value} > ${maxValue}`);
            }
          }
        });
      }
      
      if (results.length === 0) {
        return { success: false, error: 'No valid pollutant data found' };
      }
      
      return {
        success: true,
        source: 'OpenWeather',
        city: locationValidation.normalized.city,
        country: locationValidation.normalized.country,
        state: locationValidation.normalized.state,
        coordinates: [coords.lat, coords.lon],
        results: results
      };
    }
    
    return { success: false, error: 'No data returned from OpenWeather' };
  } catch (err) {
    console.log(`❌ OpenWeather API failed for ${cityName}:`, err.message);
    return { success: false, error: err.message };
  }
}

function filterRecentData(results, maxYearsBack = 2) {
  const cutoffDate = new Date();
  cutoffDate.setFullYear(cutoffDate.getFullYear() - maxYearsBack);
  
  const filtered = results.filter(item => {
    if (!item.dateUTC && !item.dateLocal) return false;
    
    const itemDate = new Date(item.dateUTC || item.dateLocal);
    return !isNaN(itemDate.getTime()) && itemDate >= cutoffDate;
  });
  
  if (filtered.length < 10 && results.length > 10) {
    const olderCutoff = new Date();
    olderCutoff.setFullYear(olderCutoff.getFullYear() - 5);
    
    return results.filter(item => {
      if (!item.dateUTC && !item.dateLocal) return false;
      const itemDate = new Date(item.dateUTC || item.dateLocal);
      return !isNaN(itemDate.getTime()) && itemDate >= olderCutoff;
    });
  }
  
  return filtered;
}

function generateOfflineData(city) {
  const defaultPollutants = [
    { pollutant: 'pm25', value: 45.2, unit: 'µg/m³' },
    { pollutant: 'pm10', value: 85.5, unit: 'µg/m³' },
    { pollutant: 'no2', value: 28.4, unit: 'µg/m³' },
    { pollutant: 'so2', value: 12.1, unit: 'µg/m³' },
    { pollutant: 'co', value: 1.2, unit: 'mg/m³' },
    { pollutant: 'o3', value: 65.8, unit: 'µg/m³' }
  ];
  return {
    success: true,
    city: city,
    data: defaultPollutants.map(p => ({
      ...p,
      dateUTC: new Date().toISOString(),
      location: city,
      source: 'Offline Generated'
    }))
  };
}

// ==================== SERVICE METHODS ====================

async function getHybridMeasurements(body = {}) {
  const cityName = (body.city || body.state || body.country || "").trim();
  if (!cityName) {
    const error = new Error("city is required");
    error.statusCode = 400;
    throw error;
  }

  const searchContext = await buildHierarchicalSearchContext(cityName);
  if (body.country && !searchContext.country) {
    searchContext.country = findCountryByQuery(body.country);
  }
  if (body.state && !searchContext.state) {
    searchContext.state = body.state;
  }
  const queryCandidates = searchContext.apiQueries && searchContext.apiQueries.length
    ? searchContext.apiQueries
    : [cityName];

  const cacheKey = `measurements_${cityName}_${JSON.stringify(body)}`;
  const cachedResult = cache.get(cacheKey);
  
  if (cachedResult) {
    console.log(`✅ Cache hit for ${cityName}`);
    return {
      ...cachedResult,
      cached: true,
      cacheTimestamp: new Date().toISOString()
    };
  }
  
  console.log(`🔄 Cache miss for ${cityName}, checking database first...`);

  const currentYear = new Date().getFullYear();
  let fromYear = null, toYear = null;
  let fromMonth = null, toMonth = null;
  let fromDay = null, toDay = null;
  let fromHourStr = null, toHourStr = null;

  if (body.fromYear) {
    const fy = parseInt(body.fromYear, 10);
    if (fy >= 2000 && fy <= currentYear) fromYear = fy;
  }
  if (body.toYear) {
    const ty = parseInt(body.toYear, 10);
    if (ty >= 2000 && ty <= currentYear) toYear = ty;
  }

  if (body.fromMonth) {
    const fm = parseInt(body.fromMonth, 10);
    if (fm >= 1 && fm <= 12) fromMonth = fm;
  }
  if (body.toMonth) {
    const tm = parseInt(body.toMonth, 10);
    if (tm >= 1 && tm <= 12) toMonth = tm;
  }

  if (body.fromDay) {
    const fd = parseInt(body.fromDay, 10);
    if (fd >= 1 && fd <= 31) fromDay = fd;
  }
  if (body.toDay) {
    const td = parseInt(body.toDay, 10);
    if (td >= 1 && td <= 31) toDay = td;
  }

  const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
  if (body.fromHour && typeof body.fromHour === 'string' && timeRegex.test(body.fromHour.trim())) {
    fromHourStr = body.fromHour.trim();
  }
  if (body.toHour && typeof body.toHour === 'string' && timeRegex.test(body.toHour.trim())) {
    toHourStr = body.toHour.trim();
  }

  let start = new Date();
  let end = new Date();

  if (fromYear) {
    const fm = fromMonth ? (fromMonth - 1) : 0;
    const fd = fromDay || 1;
    const ft = parseTimeString(fromHourStr || "00:00");
    const testDate = new Date(Date.UTC(fromYear, fm, fd, ft.hours, ft.minutes, 0));
    if (!isNaN(testDate.getTime())) {
      start = testDate;
    } else {
      start = new Date(Date.UTC(fromYear, 0, 1, 0, 0, 0));
    }
  } else {
    start = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  }

  if (toYear) {
    const tm = toMonth ? (toMonth - 1) : 11;
    const td = toDay || 31;
    const tt = parseTimeString(toHourStr || "23:59");
    const testDate = new Date(Date.UTC(toYear, tm, td, tt.hours, tt.minutes, 59));
    if (!isNaN(testDate.getTime())) {
      end = testDate;
    } else {
      end = new Date(Date.UTC(toYear, 11, 31, 23, 59, 59));
    }
  } else {
    end = new Date();
  }

  const date_from = start.toISOString();
  const date_to = end.toISOString();

  let results = [];
  let successfulSource = null;
  let allErrors = [];

  // Database check first
  try {
    const dbQuery = `
      SELECT * FROM air_quality_data 
      WHERE LOWER(city) = LOWER($1) 
        AND recorded_at >= $2 
        AND recorded_at <= $3
      ORDER BY recorded_at DESC 
      LIMIT 100
    `;
    const dbResult = await pool.query(dbQuery, [cityName, date_from, date_to]);
    
    if (dbResult.rows.length > 0) {
      console.log(`✅ Found ${dbResult.rows.length} records in database for ${cityName}`);
      const dbResults = [];
      dbResult.rows.forEach(row => {
        const baseResult = {
          dateUTC: row.recorded_at.toISOString(),
          dateLocal: row.recorded_at.toISOString(),
          location: `${row.city}, ${row.country}`,
          providerLocation: `${row.city} Monitoring Station`,
          city: row.city,
          country: row.country,
          coordinates: [row.latitude, row.longitude],
          source: 'Database',
          stationMetadata: {
            stationId: `DB_${row.id}`,
            stationName: `${row.city} Historical Station`,
            coordinates: { lat: row.latitude, lon: row.longitude },
            confidence: 0.95
          }
        };

        if (row.pm25 !== null) dbResults.push({ ...baseResult, pollutant: 'pm25', parameter: 'pm25', value: parseFloat(row.pm25), unit: 'µg/m³' });
        if (row.pm10 !== null) dbResults.push({ ...baseResult, pollutant: 'pm10', parameter: 'pm10', value: parseFloat(row.pm10), unit: 'µg/m³' });
        if (row.no2 !== null) dbResults.push({ ...baseResult, pollutant: 'no2', parameter: 'no2', value: parseFloat(row.no2), unit: 'µg/m³' });
        if (row.so2 !== null) dbResults.push({ ...baseResult, pollutant: 'so2', parameter: 'so2', value: parseFloat(row.so2), unit: 'µg/m³' });
        if (row.co !== null) dbResults.push({ ...baseResult, pollutant: 'co', parameter: 'co', value: parseFloat(row.co), unit: 'mg/m³' });
        if (row.o3 !== null) dbResults.push({ ...baseResult, pollutant: 'o3', parameter: 'o3', value: parseFloat(row.o3), unit: 'µg/m³' });
      });

      if (dbResults.length > 0) {
        results.push(...dbResults);
        successfulSource = 'Database';
      }
    }
  } catch (dbError) {
    console.log(`🔄 Database query failed: ${dbError.message}`);
    allErrors.push(`Database: ${dbError.message}`);
  }

  // 1. Try OpenAQ
  if (results.length === 0) {
    try {
      console.log(`Trying OpenAQ for ${searchContext.displayLabel}...`);
      let locations = [];

      if (searchContext.level === 'country' && searchContext.country?.name) {
        const allLocations = await loadLocations();
        locations = allLocations
          .filter(loc => normalizeSearchText(getLocationCountryName(loc) || '') === normalizeSearchText(searchContext.country.name))
          .sort((a, b) => (b.sensors?.length || 0) - (a.sensors?.length || 0))
          .slice(0, 12);
      } else {
        for (const candidate of queryCandidates.slice(0, 3)) {
          const found = await findLocationsByCity(candidate);
          if (found && found.length > 0) {
            locations = found;
            break;
          }
        }
      }
      
      if (locations.length > 0) {
        let allResults = [];
        const sensorPromises = [];
        const maxSensors = 3;
        
        for (const location of locations.slice(0, 2)) {
          for (const sensor of (location.sensors || []).slice(0, maxSensors)) {
            let url = `${OPENAQ_API}/sensors/${sensor.id}/measurements?limit=${MAX_RESULTS_PER_API}&sort=desc`;
            
            if (fromYear || toYear) {
              url += `&datetime_from=${encodeURIComponent(date_from)}&datetime_to=${encodeURIComponent(date_to)}`;
            }
            
            sensorPromises.push(
              axios.get(url, { 
                headers: HEADERS,
                timeout: REQUEST_TIMEOUT
              }).then(response => {
                const locationValidation = validateLocationMatch(
                  cityName,
                  location.name,
                  location.coordinates ? { lat: location.coordinates.latitude, lon: location.coordinates.longitude } : null,
                  null,
                  getLocationCountryName(location)
                );
                
                if (!locationValidation.isValid) {
                  console.log(`❌ OpenAQ location mismatch for ${cityName} against location "${location.name}": ${locationValidation.reason}`);
                  return { success: true, location: location.name, data: [] };
                }
                
                return {
                  success: true,
                  location: location.name,
                  data: (response.data.results || []).map(r => ({
                    pollutant: r.parameter?.name || 'unknown',
                    value: r.value,
                    unit: r.parameter?.units || '',
                    dateLocal: r.period?.datetimeTo?.local,
                    dateUTC: r.period?.datetimeTo?.utc,
                    location: location.name,
                    providerLocation: location.name,
                    country: getLocationCountryName(location),
                    coordinates: location.coordinates ? [coerceNumber(location.coordinates.latitude), coerceNumber(location.coordinates.longitude)] : null,
                    stationMetadata: {
                      stationId: location.id,
                      stationName: location.name,
                      coordinates: location.coordinates ? { lat: coerceNumber(location.coordinates.latitude), lon: coerceNumber(location.coordinates.longitude) } : null,
                      confidence: locationValidation.confidence
                    },
                    source: 'OpenAQ'
                  }))
                };
              }).catch(err => ({
                success: false,
                error: err.message
              }))
            );
          }
        }
        
        const sensorResults = await Promise.allSettled(sensorPromises);
        sensorResults.forEach(result => {
          if (result.status === 'fulfilled' && result.value.success) {
            allResults = allResults.concat(result.value.data);
          }
        });
        
        if (allResults.length > 0) {
          successfulSource = 'OpenAQ';
          results.push(...allResults);
        }
      }
    } catch (openaqErr) {
      allErrors.push(`OpenAQ: ${openaqErr.message}`);
      console.log('OpenAQ failed:', openaqErr.message);
    }
  }

  // 2. Try WAQI
  if (results.length === 0) {
    console.log(`Trying WAQI for ${searchContext.displayLabel}...`);
    for (const candidate of queryCandidates.slice(0, 5)) {
      const waqiResult = await fetchFromWAQI(candidate, searchContext.country?.name, searchContext.state);
      if (waqiResult.success && waqiResult.results.length > 0) {
        successfulSource = 'WAQI';
        results.push(...waqiResult.results.map(r => ({
          ...r,
          location: r.location || candidate
        })));

        if (fromYear && fromYear < new Date().getFullYear()) {
          console.log(`⚠️ User requested ${fromYear} data, but WAQI only provides current data`);
        }
        break;
      }
      allErrors.push(`WAQI(${candidate}): ${waqiResult.error}`);
    }
  }

  // 3. Try OpenWeather
  if (results.length === 0) {
    console.log(`Trying OpenWeather for ${searchContext.displayLabel}...`);
    for (const candidate of queryCandidates.slice(0, 6)) {
      const owResult = await fetchFromOpenWeather(candidate, searchContext.country?.name, searchContext.state);
      if (owResult.success && owResult.results.length > 0) {
        successfulSource = 'OpenWeather';
        results.push(...owResult.results.map(r => ({
          ...r,
          location: r.location || candidate
        })));
        if (searchContext.level !== 'country') break;
        if (results.length >= 36) break;
      } else {
        allErrors.push(`OpenWeather(${candidate}): ${owResult.error}`);
      }
    }

    if (results.length === 0 && searchContext.country?.name) {
      const fallbackOw = await fetchFromOpenWeather(searchContext.country.name, searchContext.country?.name, searchContext.state);
      if (fallbackOw.success && fallbackOw.results.length > 0) {
        successfulSource = 'OpenWeather';
        results.push(...fallbackOw.results.map(r => ({
          ...r,
          location: r.location || `${searchContext.country.name} (country fallback)`
        })));
      }
    }
  }

  // 4. Return results or friendly empty state
  if (results.length === 0) {
    const fallbackMessage = `No air quality data available for "${cityName}" from OpenAQ, WAQI, or OpenWeather.`;
    return {
      empty: true,
      message: fallbackMessage,
      fallbackMessage: fallbackMessage,
      attemptedSources: ['OpenAQ', 'WAQI', 'OpenWeather'],
      errors: allErrors,
      resolvedLocation: searchContext?.displayLabel || cityName,
      searchContext: {
        level: searchContext?.level || 'unknown',
        country: searchContext?.country?.name || null,
        regionCandidates: searchContext?.regionCandidates || []
      },
      suggestion: "Try a nearby major city, the country name, or check back later when more stations are available."
    };
  }

  // Enhanced rule-based advice with multiple pollutants
  let localAdvice = "";
  let adviceSource = "Rule-based";
  
  try {
    if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "demo" && results.length > 0) {
      const prompt = `You are an air quality health expert. Provide a practical health advisory (2-3 sentences) for ${cityName} based on this air quality data from ${successfulSource}: ${JSON.stringify(results.slice(0, 15))}. Focus on actionable recommendations for residents.`;
      const requestBody = { contents: [{ parts: [{ text: prompt }] }] };
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const response = await axios.post(geminiUrl, requestBody, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 10000
      });
      if (response.data?.candidates?.[0]?.content?.parts?.[0]?.text) {
        localAdvice = response.data.candidates[0].content.parts[0].text.trim();
        adviceSource = "Gemini AI";
      } else {
        throw new Error('No AI response received');
      }
    } else {
      throw new Error('Gemini AI not available');
    }
  } catch (aiError) {
    const pm25 = results.filter(r => r.pollutant === "pm25" || r.pollutant === "pm2.5").map(r => r.value);
    const pm10 = results.filter(r => r.pollutant === "pm10").map(r => r.value);
    const no2 = results.filter(r => r.pollutant === "no2").map(r => r.value);
    
    const avgPm25 = pm25.length ? pm25.reduce((a,b)=>a+b,0)/pm25.length : null;
    const avgPm10 = pm10.length ? pm10.reduce((a,b)=>a+b,0)/pm10.length : null;
    const avgNo2 = no2.length ? no2.reduce((a,b)=>a+b,0)/no2.length : null;
    
    let level = "good";
    let concerns = [];
    
    if (avgPm25 !== null) {
      if (avgPm25 >= 150) { level = "very unhealthy"; concerns.push("PM2.5 extremely high"); }
      else if (avgPm25 >= 55) { level = "unhealthy"; concerns.push("PM2.5 high"); }
      else if (avgPm25 >= 35) { level = "moderate"; concerns.push("PM2.5 elevated"); }
    }
    
    if (avgPm10 !== null && avgPm10 >= 150) {
      level = level === "good" ? "moderate" : level;
      concerns.push("PM10 elevated");
    }
    
    if (avgNo2 !== null && avgNo2 >= 100) {
      level = level === "good" ? "moderate" : level;
      concerns.push("NO2 elevated");
    }
    
    if (level === "very unhealthy") {
      localAdvice = `Air quality in ${cityName} is very poor (${concerns.join(", ")}). Avoid all outdoor activities, stay indoors with windows closed, and use air purifiers if available.`;
    } else if (level === "unhealthy") {
      localAdvice = `Air quality in ${cityName} is unhealthy (${concerns.join(", ")}). Limit outdoor activities, especially for children and sensitive individuals. Consider wearing N95 masks outdoors.`;
    } else if (level === "moderate") {
      localAdvice = `Air quality in ${cityName} is moderate (${concerns.join(", ")}). Generally acceptable, but sensitive individuals should consider limiting prolonged outdoor activities.`;
    } else {
      const pollutantCount = results.length;
      const sources = [...new Set(results.map(r => r.source))];
      localAdvice = `Air quality in ${cityName} appears good based on ${pollutantCount} measurements from ${sources.join(" and ")} monitoring. Safe for outdoor activities.`;
    }
  }

  const userRequestedHistoricalData = fromYear && fromYear < new Date().getFullYear();
  const filteredResults = userRequestedHistoricalData ? results : filterRecentData(results);
  const finalResults = filteredResults.length > 0 ? filteredResults : results.slice(0, 300);
  const dataQualityNote = finalResults.length !== results.length ? 
    ` (${results.length - filteredResults.length} older records filtered for better visualization)` : 
    (filteredResults.length === 0 && results.length > 0)
      ? ` (no recent records available; showing latest available historical measurements)`
      : userRequestedHistoricalData ? ` (showing historical data from ${fromYear})` : "";

  // STATION-FIRST PRESERVATION: Group results by physical station
  const stationsMap = new Map();
  finalResults.forEach(r => {
    const stationKey = r.providerLocation || r.location || 'Unknown Station';
    if (!stationsMap.has(stationKey)) {
      stationsMap.set(stationKey, []);
    }
    stationsMap.get(stationKey).push(r);
  });

  const stations = Array.from(stationsMap.entries()).map(([name, stationResults]) => {
    const first = stationResults[0];
    return {
      stationId: first.stationMetadata?.stationId || first.stationMetadata?.locationId || name,
      resolvedLocation: name,
      coordinates: first.coordinates,
      stationMetadata: first.stationMetadata,
      snapshot: groupSnapshot(stationResults),
      measurements: stationResults
    };
  }).sort((a, b) => (b.stationMetadata?.confidence || 0) - (a.stationMetadata?.confidence || 0));

  const resolution = buildResolvedLocationMetadata(finalResults, searchContext, cityName, successfulSource);
  
  const primaryStation = stations[0] || { snapshot: [], resolvedLocation: cityName, stationMetadata: null, coordinates: null, measurements: [] };

  let resolvedLocation = primaryStation.resolvedLocation || resolution.resolvedLocation;
  let resolvedCoordinates = primaryStation.coordinates || resolution.resolvedCoordinates;
  let providerLocation = primaryStation.providerLocation || resolution.providerLocation || primaryStation.resolvedLocation || null;
  let snapshot = primaryStation.snapshot;

  if (searchContext.level === 'country' || searchContext.level === 'region') {
    resolvedLocation = searchContext.displayLabel;
    providerLocation = `Aggregated ${searchContext.level === 'country' ? 'Country' : 'State'} Overview`;
    snapshot = groupSnapshot(finalResults);
    if (searchContext.level === 'country' && searchContext.country?.coordinates) {
      resolvedCoordinates = searchContext.country.coordinates;
    }
  }

  const responseData = {
    city: cityName,
    resolvedLocation: resolvedLocation,
    resolvedCoordinates: resolvedCoordinates,
    providerLocation: providerLocation,
    stationMetadata: primaryStation.stationMetadata || resolution.stationMetadata,
    searchContext: resolution.searchContext,
    from: date_from,
    to: date_to,
    source: successfulSource,
    count: finalResults.length,
    results: finalResults,
    measurements: finalResults,
    snapshot: snapshot,
    localAdvice: localAdvice,
    apiInfo: {
      primarySource: successfulSource,
      adviceSource: adviceSource,
      availableSources: Object.keys(API_SOURCES),
      note: `Data from ${successfulSource} API${successfulSource === 'WAQI' || successfulSource === 'OpenWeather' ? ' (current data only)' : ` (${date_from.split('T')[0]} to ${date_to.split('T')[0]})`} 📅, advice from ${adviceSource}${dataQualityNote}`,
      resolution: `Resolved as ${searchContext.level}-level query${searchContext.country?.name ? ` in ${searchContext.country.name}` : ''}`
    },
    stations: stations
  };

  cache.set(cacheKey, responseData);
  console.log(`💾 Cached result for ${cityName}`);

  return responseData;
}

async function getCurrentData(city, limitStations = 20) {
  if (!city) {
    const error = new Error("City parameter is required");
    error.statusCode = 400;
    throw error;
  }

  console.log(`🔄 Fetching current data for ${city}...`);

  const synonyms = {
    'america': 'United States',
    'usa': 'United States',
    'us': 'United States',
    'united states of america': 'United States',
    'uk': 'United Kingdom',
    'great britain': 'United Kingdom',
    'britain': 'United Kingdom',
    'oz': 'Australia',
    'aus': 'Australia'
  };

  const lowerCity = city.trim().toLowerCase();
  const resolvedQuery = synonyms[lowerCity] || city;

  const locations = await findLocationsByCity(resolvedQuery);
  if (!locations || locations.length === 0) {
    const allLocs = await loadLocations();
    const countryCounts = {};
    allLocs.forEach(l => {
      const c = l.country?.name || 'Unknown';
      countryCounts[c] = (countryCounts[c] || 0) + 1;
    });
    const topCountries = Object.entries(countryCounts).sort((a,b)=>b[1]-a[1]).slice(0,10).map(c=>({ country: c[0], stations: c[1] }));
    return {
      success: false,
      message: `No monitoring locations found for ${city}`,
      suggestion: `Try a country name like 'United States' or search specific cities.`,
      top_countries: topCountries
    };
  }

  const stations = locations.slice(0, Math.min(locations.length, parseInt(limitStations)));
  let allResults = [];
  const BATCH_SIZE = 5;

  const fetchMeasurementsForStation = async (loc) => {
    try {
      if (loc.id) {
        const url = `${OPENAQ_API}/measurements?location_id=${encodeURIComponent(loc.id)}&limit=50&sort=desc`;
        const resp = await axios.get(url, { headers: HEADERS, timeout: REQUEST_TIMEOUT });
        const results = (resp.data.results || []).map(r => ({
          pollutant: (r.parameter || '').toString(),
          value: r.value,
          unit: r.unit || getUnitForPollutant((r.parameter||'').toLowerCase()),
          dateUTC: r.date?.utc || r.lastUpdated || null,
          location: loc.name || loc.locality || loc.id,
          source: 'OpenAQ'
        }));
        return results;
      }

      const url = `${OPENAQ_API}/measurements?location=${encodeURIComponent(loc.name || loc.locality || '')}&limit=50&sort=desc`;
      const resp = await axios.get(url, { headers: HEADERS, timeout: REQUEST_TIMEOUT });
      return (resp.data.results || []).map(r => ({
        pollutant: (r.parameter || '').toString(),
        value: r.value,
        unit: r.unit || getUnitForPollutant((r.parameter||'').toLowerCase()),
        dateUTC: r.date?.utc || r.lastUpdated || null,
        location: loc.name || loc.locality || 'unknown',
        source: 'OpenAQ'
      }));
    } catch (e) {
      console.log(`Failed fetching measurements for ${loc.name || loc.id}: ${e.message}`);
      return [];
    }
  };

  for (let i = 0; i < stations.length; i += BATCH_SIZE) {
    const batch = stations.slice(i, i + BATCH_SIZE);
    const batchPromises = batch.map(loc => fetchMeasurementsForStation(loc));
    const settled = await Promise.allSettled(batchPromises);
    for (const s of settled) {
      if (s.status === 'fulfilled' && Array.isArray(s.value) && s.value.length) {
        allResults.push(...s.value);
      }
    }
    await new Promise(r => setTimeout(r, 120));
  }

  let successfulSource = allResults.length > 0 ? 'OpenAQ' : null;
  if (allResults.length === 0) {
    try {
      const waqiQuery = resolvedQuery || city;
      let waqiResult = await fetchFromWAQI(waqiQuery);

      if ((!waqiResult || !waqiResult.success || !waqiResult.results?.length) && waqiQuery !== city) {
        waqiResult = await fetchFromWAQI(city);
      }

      if (waqiResult && waqiResult.success && waqiResult.results && waqiResult.results.length) {
        allResults.push(...waqiResult.results);
        successfulSource = 'WAQI';
      }
    } catch (waqiErr) {
      console.log('WAQI fallback failed:', waqiErr.message);
    }
  }

  if (allResults.length === 0) {
    try {
      const owQuery = resolvedQuery || city;
      let owResult = await fetchFromOpenWeather(owQuery);

      if ((!owResult || !owResult.success || !owResult.results?.length) && owQuery !== city) {
        owResult = await fetchFromOpenWeather(city);
      }

      if ((!owResult || !owResult.success || !owResult.results?.length) && stations.length > 0) {
        const coordCandidate = stations.find(s => s.coordinates?.latitude && s.coordinates?.longitude);
        if (coordCandidate) {
          const lat = coordCandidate.coordinates.latitude;
          const lon = coordCandidate.coordinates.longitude;
          const url = `${API_SOURCES.openweather.baseUrl}?lat=${lat}&lon=${lon}&appid=${process.env.OPENWEATHER_API_KEY}`;
          const response = await axios.get(url, { timeout: REQUEST_TIMEOUT });
          const data = response.data?.list?.[0];
          if (data?.components) {
            owResult = {
              success: true,
              source: 'OpenWeather',
              results: Object.entries(data.components).map(([pollutant, value]) => ({
                pollutant,
                value,
                unit: pollutant === 'co' ? 'mg/m³' : 'µg/m³',
                dateUTC: new Date((data.dt || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
                location: `${coordCandidate.name || city}, ${coordCandidate.country?.name || ''}`.trim(),
                source: 'OpenWeather'
              }))
            };
          }
        }
      }

      if (owResult && owResult.success && owResult.results && owResult.results.length) {
        allResults.push(...owResult.results);
        successfulSource = 'OpenWeather';
      }
    } catch (owErr) {
      console.log('OpenWeather fallback failed:', owErr.message);
    }
  }

  if (allResults.length === 0) {
    try {
      const client = await pool.connect();
      const countryLike = resolvedQuery || city;
      const dbQuery = `SELECT * FROM air_quality_data WHERE LOWER(city) LIKE LOWER($1) OR LOWER(country) LIKE LOWER($2) ORDER BY recorded_at DESC LIMIT 200`;
      const dbRes = await client.query(dbQuery, [`%${city}%`, `%${countryLike}%`]);
      client.release();

      if (dbRes && dbRes.rows && dbRes.rows.length > 0) {
        const formatted = dbRes.rows.flatMap(row => {
          return ['pm25','pm10','no2','so2','o3','co'].map(p => {
            return row[p] !== null && row[p] !== undefined ? {
              pollutant: p,
              value: parseFloat(row[p]),
              unit: getUnitForPollutant(p),
              dateUTC: row.recorded_at,
              location: `${row.city}, ${row.country}`,
              source: row.data_source || 'database'
            } : null;
          }).filter(Boolean);
        });

        if (formatted.length > 0) {
          const normalized = formatted.map(r => ({
            pollutant: normalizePollutant(r.pollutant),
            value: coerceNumber(r.value),
            unit: r.unit,
            dateUTC: r.dateUTC,
            location: normalizeLocation(r.location),
            source: r.source
          }));

          return {
            success: true,
            city: city,
            source: 'Database (historical)',
            timestamp: new Date().toISOString(),
            count: normalized.length,
            current_data: normalized,
            measurements: normalized,
            results: normalized,
            snapshot: groupSnapshot(normalized),
            message: `Returning most recent historical data for ${city} / ${countryLike}`
          };
        }
      }
    } catch (dbErr) {
      console.log('DB fallback failed:', dbErr.message);
    }

    const offline = generateOfflineData(resolvedQuery || city);
    if (offline?.success && offline.data?.length) {
      const normalizedOffline = offline.data
        .map(r => ({
          pollutant: normalizePollutant((r.pollutant || '').toString()),
          value: coerceNumber(r.value),
          unit: r.unit || getUnitForPollutant((r.pollutant||'').toLowerCase()),
          dateUTC: r.dateUTC || new Date().toISOString(),
          location: normalizeLocation(r.location || `${city}`),
          source: r.source || 'Offline Generated'
        }))
        .filter(r => r.pollutant && r.value !== null && r.value !== undefined);

      return {
        success: true,
        city,
        source: 'Offline Generated',
        timestamp: new Date().toISOString(),
        count: normalizedOffline.length,
        current_data: normalizedOffline,
        measurements: normalizedOffline,
        results: normalizedOffline,
        snapshot: groupSnapshot(normalizedOffline),
        message: `Fallback offline data generated for ${city}`,
        note: 'Generated output because live and historical sources were unavailable.'
      };
    }

    return {
      city,
      source: 'Fallback',
      timestamp: new Date().toISOString(),
      count: 0,
      current_data: [],
      measurements: [],
      results: [],
      snapshot: [],
      message: `No data could be generated for ${city}`
    };
  }

  const normalized = allResults
    .map(r => ({
      pollutant: normalizePollutant((r.pollutant || '').toString()),
      value: coerceNumber(r.value),
      unit: r.unit || getUnitForPollutant((r.pollutant||'').toLowerCase()),
      dateUTC: r.dateUTC || r.date || null,
      location: normalizeLocation(r.location || r.station || 'unknown'),
      source: r.source || successfulSource || 'OpenAQ'
    }))
    .filter(r => r.pollutant && r.value !== null && r.value !== undefined);

  return {
    success: true,
    city: city,
    source: successfulSource || 'OpenAQ',
    timestamp: new Date().toISOString(),
    count: normalized.length,
    current_data: normalized,
    measurements: normalized,
    results: normalized,
    snapshot: groupSnapshot(normalized),
    message: `Aggregated fresh data from ${successfulSource || 'OpenAQ'}`
  };
}

async function getDataAvailability() {
  const client = await pool.connect();
  try {
    const dateRangeQuery = `
      SELECT 
        MIN(DATE(recorded_at)) as earliest_date,
        MAX(DATE(recorded_at)) as latest_date,
        COUNT(*) as total_records
      FROM air_quality_data
    `;
    const dateRangeResult = await client.query(dateRangeQuery);
    
    const cityDataQuery = `
      SELECT 
        city, 
        COUNT(*) as record_count,
        MIN(DATE(recorded_at)) as earliest_date,
        MAX(DATE(recorded_at)) as latest_date,
        array_agg(DISTINCT data_source) as sources
      FROM air_quality_data 
      GROUP BY city 
      ORDER BY record_count DESC
    `;
    const cityDataResult = await client.query(cityDataQuery);
    
    const pollutantQuery = `
      SELECT 
        COUNT(CASE WHEN pm25 IS NOT NULL THEN 1 END) as pm25_count,
        COUNT(CASE WHEN pm10 IS NOT NULL THEN 1 END) as pm10_count,
        COUNT(CASE WHEN no2 IS NOT NULL THEN 1 END) as no2_count,
        COUNT(CASE WHEN so2 IS NOT NULL THEN 1 END) as so2_count,
        COUNT(CASE WHEN o3 IS NOT NULL THEN 1 END) as o3_count,
        COUNT(CASE WHEN co IS NOT NULL THEN 1 END) as co_count
      FROM air_quality_data
    `;
    const pollutantResult = await client.query(pollutantQuery);

    const commonRangeQuery = `
      WITH city_dates AS (
        SELECT city, DATE(recorded_at) as date_only
        FROM air_quality_data
        GROUP BY city, DATE(recorded_at)
      ),
      dates_with_count AS (
        SELECT date_only, COUNT(DISTINCT city) as city_count
        FROM city_dates
        GROUP BY date_only
        HAVING COUNT(DISTINCT city) = 6
      )
      SELECT 
        MIN(date_only) as common_start_date,
        MAX(date_only) as common_end_date,
        COUNT(*) as common_days
      FROM dates_with_count
    `;
    const commonRangeResult = await client.query(commonRangeQuery);

    const overall = dateRangeResult.rows[0];
    const cityData = cityDataResult.rows;
    const pollutantData = pollutantResult.rows[0];
    const commonRange = commonRangeResult.rows[0];

    const availability = {
      overall_summary: {
        total_records: parseInt(overall.total_records) || 0,
        earliest_date: overall.earliest_date ? overall.earliest_date.toISOString().split('T')[0] : null,
        latest_date: overall.latest_date ? overall.latest_date.toISOString().split('T')[0] : null,
        date_range_days: overall.earliest_date && overall.latest_date ? 
          Math.ceil((new Date(overall.latest_date) - new Date(overall.earliest_date)) / (1000 * 60 * 60 * 24)) + 1 : 0
      },
      common_data_range: {
        start_date: commonRange.common_start_date ? commonRange.common_start_date.toISOString().split('T')[0] : null,
        end_date: commonRange.common_end_date ? commonRange.common_end_date.toISOString().split('T')[0] : null,
        total_days: parseInt(commonRange.common_days) || 0,
        description: commonRange.common_days > 0 ? 
          `${commonRange.common_days} days where all 6 cities have data` : 
          "No dates where all 6 cities have data available"
      },
      cities_available: cityData.map(city => ({
        city: city.city,
        record_count: parseInt(city.record_count),
        date_range: {
          from: city.earliest_date ? city.earliest_date.toISOString().split('T')[0] : null,
          to: city.latest_date ? city.latest_date.toISOString().split('T')[0] : null
        },
        data_sources: city.sources
      })),
      pollutants_coverage: {
        pm25: parseInt(pollutantData.pm25_count) || 0,
        pm10: parseInt(pollutantData.pm10_count) || 0,
        no2: parseInt(pollutantData.no2_count) || 0,
        so2: parseInt(pollutantData.so2_count) || 0,
        o3: parseInt(pollutantData.o3_count) || 0,
        co: parseInt(pollutantData.co_count) || 0
      },
      valid_date_format: "YYYY-MM-DD",
      example_query: `/api/historical?city=Delhi&date_from=${overall.earliest_date ? overall.earliest_date.toISOString().split('T')[0] : '2025-10-29'}&date_to=${overall.latest_date ? overall.latest_date.toISOString().split('T')[0] : '2025-10-30'}&limit=50`,
      supported_cities: cityData.map(c => c.city),
      date_range_info: {
        status: overall.earliest_date && overall.latest_date && overall.earliest_date.toISOString().split('T')[0] === overall.latest_date.toISOString().split('T')[0] ? 
          "Single day available" : "Multi-day range available",
        recommendation: overall.earliest_date && overall.latest_date ? 
          `Use dates from ${overall.earliest_date.toISOString().split('T')[0]} to ${overall.latest_date.toISOString().split('T')[0]} for best results` :
          "Historical data collection in progress"
      },
      last_updated: new Date().toISOString()
    };

    return {
      success: true,
      data_availability: availability,
      message: "Historical data availability information"
    };
  } finally {
    client.release();
  }
}

async function getValidDates(city) {
  if (!city) {
    const error = new Error("City parameter is required");
    error.statusCode = 400;
    throw error;
  }

  const client = await pool.connect();
  try {
    const validDatesQuery = `
      SELECT DISTINCT 
        DATE(recorded_at) as date,
        COUNT(*) as record_count,
        array_agg(DISTINCT data_source) as sources,
        MIN(recorded_at) as earliest_time,
        MAX(recorded_at) as latest_time
      FROM air_quality_data 
      WHERE LOWER(city) LIKE LOWER($1)
      GROUP BY DATE(recorded_at) 
      ORDER BY date DESC
      LIMIT 30
    `;
    
    const validDatesResult = await client.query(validDatesQuery, [`%${city}%`]);

    const validDates = validDatesResult.rows.map(row => ({
      date: row.date.toISOString().split('T')[0],
      record_count: parseInt(row.record_count),
      sources: row.sources,
      time_range: {
        earliest: row.earliest_time,
        latest: row.latest_time
      }
    }));

    return {
      success: true,
      city: city,
      valid_dates: validDates,
      example_queries: validDates.slice(0, 3).map(vd => ({
        date: vd.date,
        single_day: `/api/historical?city=${city}&date_from=${vd.date}&date_to=${vd.date}`,
        with_limit: `/api/historical?city=${city}&date_from=${vd.date}&date_to=${vd.date}&limit=10`
      })),
      date_format_help: {
        format: "YYYY-MM-DD",
        examples: validDates.slice(0, 5).map(vd => vd.date)
      },
      message: `${validDates.length} valid dates found for ${city}`
    };
  } finally {
    client.release();
  }
}

async function getHistoricalData(queryObj = {}) {
  const { city, country, date_from, date_to, hour_from, hour_to, limit = 100 } = queryObj;

  if (!city) {
    const error = new Error("City parameter is required for historical data");
    error.statusCode = 400;
    throw error;
  }

  let query = 'SELECT * FROM air_quality_data WHERE 1=1';
  const values = [];
  let paramCount = 0;

  paramCount++;
  query += ` AND LOWER(city) LIKE LOWER($${paramCount})`;
  values.push(`%${city}%`);

  if (country) {
    paramCount++;
    query += ` AND LOWER(country) LIKE LOWER($${paramCount})`;
    values.push(`%${country}%`);
  }

  if (date_from) {
    paramCount++;
    query += ` AND DATE(recorded_at) >= $${paramCount}`;
    values.push(date_from);
  }

  if (date_to) {
    paramCount++;
    query += ` AND DATE(recorded_at) <= $${paramCount}`;
    values.push(date_to);
  }

  if (hour_from !== undefined) {
    paramCount++;
    query += ` AND EXTRACT(HOUR FROM recorded_at) >= $${paramCount}`;
    values.push(parseInt(hour_from));
  }

  if (hour_to !== undefined) {
    paramCount++;
    query += ` AND EXTRACT(HOUR FROM recorded_at) <= $${paramCount}`;
    values.push(parseInt(hour_to));
  }

  query += ` ORDER BY recorded_at DESC LIMIT $${paramCount + 1}`;
  values.push(parseInt(limit));

  const client = await pool.connect();
  try {
    const result = await client.query(query, values);

    const formattedData = result.rows.map(row => ({
      id: row.id,
      city: row.city,
      country: row.country,
      coordinates: row.latitude && row.longitude ? [row.latitude, row.longitude] : null,
      pollutants: {
        pm25: row.pm25,
        pm10: row.pm10,
        no2: row.no2,
        so2: row.so2,
        o3: row.o3,
        co: row.co
      },
      weather: {
        temperature: row.temperature,
        humidity: row.humidity
      },
      timestamp: row.recorded_at,
      recorded_hour: row.recorded_hour,
      source: row.data_source
    }));

    const summary = {
      total_records: result.rows.length,
      date_range: result.rows.length > 0 ? {
        from: result.rows[result.rows.length - 1].recorded_at,
        to: result.rows[0].recorded_at
      } : null,
      cities: [...new Set(result.rows.map(r => r.city))],
      pollutants_available: []
    };

    const pollutantFields = ['pm25', 'pm10', 'no2', 'so2', 'o3', 'co'];
    pollutantFields.forEach(field => {
      if (result.rows.some(row => row[field] !== null)) {
        summary.pollutants_available.push(field);
      }
    });

    const availabilityQuery = `
      SELECT 
        MIN(DATE(recorded_at)) as earliest_available,
        MAX(DATE(recorded_at)) as latest_available,
        COUNT(*) as total_city_records
      FROM air_quality_data 
      WHERE LOWER(city) LIKE LOWER($1)
    `;
    const availabilityResult = await client.query(availabilityQuery, [`%${city}%`]);
    const availability = availabilityResult.rows[0];

    const measurements = [];
    formattedData.forEach(record => {
      if (record.pollutants) {
        Object.entries(record.pollutants).forEach(([parameter, value]) => {
          if (value !== null && value !== undefined) {
            measurements.push({
              pollutant: parameter,
              parameter: parameter,
              value: parseFloat(value),
              unit: getUnitForPollutant(parameter),
              dateUTC: record.timestamp,
              location: `${record.city}, ${record.country || 'India'}`,
              city: record.city,
              coordinates: record.coordinates
            });
          }
        });
      }
    });

    return {
      success: true,
      city: city,
      filters_applied: { city, country, date_from, date_to, hour_from, hour_to },
      summary: summary,
      data_availability: {
        city_earliest_date: availability.earliest_available,
        city_latest_date: availability.latest_available,
        total_city_records: parseInt(availability.total_city_records) || 0,
        valid_date_format: "YYYY-MM-DD",
        date_examples: [
          availability.earliest_available ? availability.earliest_available.toISOString().split('T')[0] : null,
          availability.latest_available ? availability.latest_available.toISOString().split('T')[0] : null
        ],
        query_tip: `Use date_from=${availability.earliest_available ? availability.earliest_available.toISOString().split('T')[0] : 'YYYY-MM-DD'}&date_to=${availability.latest_available ? availability.latest_available.toISOString().split('T')[0] : 'YYYY-MM-DD'} for full range`
      },
      historical_data: formattedData,
      measurements: measurements,
      results: measurements,
      message: `Historical data from Neon PostgreSQL database (${availability.earliest_available ? availability.earliest_available.toISOString().split('T')[0] : 'No data'} to ${availability.latest_available ? availability.latest_available.toISOString().split('T')[0] : 'No data'})`
    };
  } finally {
    client.release();
  }
}

async function searchCity(name = "") {
  const knownCity = findIndianCity(name);
  if (knownCity) {
    console.log(`📍 City search: ${name} -> ${knownCity.canonical}`);
  }
  
  const matched = await findLocationsByCity(name);
  if (matched.length === 0) {
    const error = new Error(`No validated locations found matching "${name}"`);
    error.statusCode = 404;
    error.suggestion = knownCity ? `Try searching for "${knownCity.canonical}"` : null;
    throw error;
  }
  
  const validatedMatches = matched.filter(loc => 
    loc.validation?.isValid && loc.validation?.confidence >= 0.6
  );
  
  return { 
    matchedCity: name,
    knownCity: knownCity?.canonical || null,
    locations: validatedMatches.slice(0, 10).map(loc => ({
      id: loc.id,
      name: loc.name,
      country: loc.country?.name,
      coordinates: loc.coordinates,
      validation: {
        confidence: loc.validation?.confidence,
        reason: loc.validation?.reason
      }
    })),
    validation: {
      totalFound: matched.length,
      validated: validatedMatches.length,
      highConfidence: validatedMatches.filter(l => l.validation?.confidence >= 0.8).length
    }
  };
}

async function getAirLegacy(city = "") {
  const locations = await findLocationsByCity(city);
  if (locations.length === 0) {
    const error = new Error(`No locations found for "${city}"`);
    error.statusCode = 404;
    throw error;
  }

  const location = locations[0];
  let allResults = [];
  for (const sensor of location.sensors || []) {
    try {
      const url = `${OPENAQ_API}/sensors/${sensor.id}/measurements?limit=20&sort=desc`;
      const response = await axios.get(url, { headers: HEADERS });
      
      const sensorResults = (response.data.results || []).map(r => ({
        pollutant: r.parameter?.name || 'unknown',
        value: r.value,
        unit: r.parameter?.units || '',
        dateUTC: r.period?.datetimeTo?.utc,
        dateLocal: r.period?.datetimeTo?.local,
        location: location.name
      }));
      
      allResults = allResults.concat(sensorResults);
    } catch (sensorErr) {
      console.log(`Failed to fetch data for sensor ${sensor.id}:`, sensorErr.message);
    }
  }
  
  if (allResults.length === 0) {
    const error = new Error(`No measurements found for "${city}"`);
    error.statusCode = 404;
    throw error;
  }
  return { city: city, source: "sensors", results: allResults, locationName: location.name };
}

async function getMeasurements(body = {}) {
  const cityName = (body.city || "").trim();
  if (!cityName) {
    const error = new Error("city is required");
    error.statusCode = 400;
    throw error;
  }

  const cacheKey = `measurements_v2_${cityName}_${JSON.stringify(body)}`;
  const cachedResult = cache.get(cacheKey);
  if (cachedResult) {
    return cachedResult;
  }

  const locations = await findLocationsByCity(cityName);
  if (locations.length === 0) {
    const error = new Error(`No locations found for "${cityName}"`);
    error.statusCode = 404;
    throw error;
  }

  const currentYear = new Date().getFullYear();
  let fromYear = null, toYear = null;
  let fromMonth = null, toMonth = null;
  let fromDay = null, toDay = null;
  let fromHourStr = null, toHourStr = null;

  if (body.fromYear) {
    const fy = parseInt(body.fromYear, 10);
    if (fy >= 2000 && fy <= currentYear) fromYear = fy;
  }
  if (body.toYear) {
    const ty = parseInt(body.toYear, 10);
    if (ty >= 2000 && ty <= currentYear) toYear = ty;
  }

  if (body.fromMonth) {
    const fm = parseInt(body.fromMonth, 10);
    if (fm >= 1 && fm <= 12) fromMonth = fm;
  }
  if (body.toMonth) {
    const tm = parseInt(body.toMonth, 10);
    if (tm >= 1 && tm <= 12) toMonth = tm;
  }

  if (body.fromDay) {
    const fd = parseInt(body.fromDay, 10);
    if (fd >= 1 && fd <= 31) fromDay = fd;
  }
  if (body.toDay) {
    const td = parseInt(body.toDay, 10);
    if (td >= 1 && td <= 31) toDay = td;
  }

  const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
  if (body.fromHour && typeof body.fromHour === 'string' && timeRegex.test(body.fromHour.trim())) {
    fromHourStr = body.fromHour.trim();
  }
  if (body.toHour && typeof body.toHour === 'string' && timeRegex.test(body.toHour.trim())) {
    toHourStr = body.toHour.trim();
  }

  let start = new Date();
  let end = new Date();

  if (fromYear) {
    const fm = fromMonth ? (fromMonth - 1) : 0;
    const fd = fromDay || 1;
    const ft = parseTimeString(fromHourStr || "00:00");
    const testDate = new Date(Date.UTC(fromYear, fm, fd, ft.hours, ft.minutes, 0));
    if (!isNaN(testDate.getTime())) {
      start = testDate;
    } else {
      start = new Date(Date.UTC(fromYear, 0, 1, 0, 0, 0));
    }
  } else {
    start = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  }

  if (toYear) {
    const tm = toMonth ? (toMonth - 1) : 11;
    const td = toDay || 31;
    const tt = parseTimeString(toHourStr || "23:59");
    const testDate = new Date(Date.UTC(toYear, tm, td, tt.hours, tt.minutes, 59));
    if (!isNaN(testDate.getTime())) {
      end = testDate;
    } else {
      end = new Date(Date.UTC(toYear, 11, 31, 23, 59, 59));
    }
  } else {
    end = new Date();
  }

  const date_from = start.toISOString();
  const date_to = end.toISOString();

  let allResults = [];
  const maxLocationsToFetch = 3;
  const maxSensorsPerLocation = 4;
  const sensorPromises = [];

  for (const location of locations.slice(0, maxLocationsToFetch)) {
    for (const sensor of (location.sensors || []).slice(0, maxSensorsPerLocation)) {
      let url = `${OPENAQ_API}/sensors/${sensor.id}/measurements?limit=100&sort=desc`;
      if (fromYear || toYear) {
        url += `&datetime_from=${encodeURIComponent(date_from)}&datetime_to=${encodeURIComponent(date_to)}`;
      }

      sensorPromises.push(
        axios.get(url, { headers: HEADERS, timeout: REQUEST_TIMEOUT })
          .then(response => {
            return (response.data.results || []).map(r => ({
              pollutant: r.parameter?.name || 'unknown',
              value: r.value,
              unit: r.parameter?.units || '',
              dateLocal: r.period?.datetimeTo?.local,
              dateUTC: r.period?.datetimeTo?.utc,
              location: location.name,
              source: 'OpenAQ'
            }));
          })
          .catch(err => {
            console.log(`Failed sensor ${sensor.id}: ${err.message}`);
            return [];
          })
      );
    }
  }

  const settled = await Promise.allSettled(sensorPromises);
  settled.forEach(s => {
    if (s.status === 'fulfilled' && Array.isArray(s.value)) {
      allResults.push(...s.value);
    }
  });

  const finalResults = allResults.length > 0 ? filterRecentData(allResults) : [];
  const responseData = {
    city: cityName,
    from: date_from,
    to: date_to,
    count: finalResults.length,
    results: finalResults,
    snapshot: groupSnapshot(finalResults)
  };

  cache.set(cacheKey, responseData);
  return responseData;
}

module.exports = {
  // Service functions
  getHybridMeasurements,
  getCurrentData,
  getDataAvailability,
  getValidDates,
  getHistoricalData,
  searchCity,
  getAirLegacy,
  getMeasurements,

  // Shared utilities & helpers
  cache,
  API_SOURCES,
  OPENAQ_API,
  HEADERS,
  loadLocations,
  findLocationsByCity,
  findCountryByQuery,
  classifySearchIntent,
  buildHierarchicalSearchContext,
  getLocationCountryName,
  getCoordinatesForCity,
  fetchFromWAQI,
  fetchFromOpenWeather,
  groupSnapshot,
  getUnitForPollutant,
  filterRecentData,
  generateOfflineData,
  normalizeSearchText,
  getMeasurementCoordinates,
  buildResolvedLocationMetadata
};

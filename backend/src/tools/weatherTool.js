import { env } from '../config/env.js';

const REQUEST_TIMEOUT_MS = 8000;

const WEATHER_CODE_LABELS = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Depositing rime fog',
  51: 'Light drizzle',
  53: 'Moderate drizzle',
  55: 'Dense drizzle',
  61: 'Slight rain',
  63: 'Moderate rain',
  65: 'Heavy rain',
  71: 'Slight snow',
  80: 'Slight rain showers',
  81: 'Moderate rain showers',
  82: 'Violent rain showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with slight hail',
  99: 'Thunderstorm with heavy hail',
};

function describeWeatherCode(code) {
  return WEATHER_CODE_LABELS[code] ?? `Weather code ${code}`;
}

async function fetchJsonWithTimeout(url, signal) {
  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combinedSignal = signal ? AbortSignal.any([timeoutSignal, signal]) : timeoutSignal;

  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: combinedSignal,
  });

  if (!response.ok) {
    throw new Error(`Open-Meteo request failed with HTTP ${response.status}`);
  }

  return response.json();
}

async function geocodeLocation(rawLocation, signal) {
  const searchName = async (name) => {
    const url = new URL(`${env.OPEN_METEO_GEOCODING_URL}/search`);
    url.searchParams.set('name', name);
    url.searchParams.set('count', '5');
    url.searchParams.set('language', 'en');
    url.searchParams.set('format', 'json');
    const data = await fetchJsonWithTimeout(url, signal);
    return Array.isArray(data?.results) ? data.results : [];
  };

  let results = await searchName(rawLocation);
  let regionHint = '';

  if (results.length === 0 && rawLocation.includes(',')) {
    const parts = rawLocation
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      regionHint = parts.slice(1).join(' ').toLowerCase();
      results = await searchName(parts[0]);
    }
  }

  if (results.length === 0) {
    return null;
  }

  // Prefer matches matching any region hint (e.g. "Telangana", "Andhra Pradesh") and India
  const scored = results
    .map((item) => {
      let score = 0;
      if (item.country_code === 'IN') score += 10;
      const adminText = `${item.admin1 || ''} ${item.admin2 || ''} ${item.country || ''}`.toLowerCase();
      if (regionHint && adminText.includes(regionHint)) score += 20;
      return { item, score };
    })
    .sort((a, b) => b.score - a.score);

  return {
    selected: scored[0].item,
    alternatives: scored.slice(1, 3).map((entry) => ({
      name: entry.item.name,
      admin1: entry.item.admin1 || null,
      country: entry.item.country || null,
    })),
  };
}

export async function runWeatherTool({ location, days }, { signal } = {}) {
  if (signal?.aborted) {
    throw signal.reason || new DOMException('The operation was aborted', 'AbortError');
  }

  const geocoded = await geocodeLocation(location, signal);

  if (!geocoded) {
    return {
      found: false,
      queryLocation: location,
      message: `Could not resolve location "${location}" via Open-Meteo geocoding. Please try a nearby town or district name in English.`,
    };
  }

  if (signal?.aborted) {
    throw signal.reason || new DOMException('The operation was aborted', 'AbortError');
  }

  const place = geocoded.selected;
  const forecastUrl = new URL(`${env.OPEN_METEO_BASE_URL}/forecast`);
  forecastUrl.searchParams.set('latitude', String(place.latitude));
  forecastUrl.searchParams.set('longitude', String(place.longitude));
  forecastUrl.searchParams.set(
    'current',
    'temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m',
  );
  forecastUrl.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
  );
  forecastUrl.searchParams.set('timezone', 'auto');
  forecastUrl.searchParams.set('forecast_days', String(days));

  const forecast = await fetchJsonWithTimeout(forecastUrl, signal);
  const current = forecast?.current || {};
  const daily = forecast?.daily || {};
  const dates = Array.isArray(daily.time) ? daily.time : [];

  const dailyForecast = dates.map((date, idx) => ({
    date,
    condition: describeWeatherCode(daily.weather_code?.[idx]),
    tempMaxC: daily.temperature_2m_max?.[idx] ?? null,
    tempMinC: daily.temperature_2m_min?.[idx] ?? null,
    precipitationSumMm: daily.precipitation_sum?.[idx] ?? null,
    precipitationProbabilityMaxPct: daily.precipitation_probability_max?.[idx] ?? null,
    windSpeedMaxKmh: daily.wind_speed_10m_max?.[idx] ?? null,
  }));

  return {
    found: true,
    source: 'Open-Meteo Geocoding & Weather Forecast API',
    resolvedLocation: {
      name: place.name,
      admin1: place.admin1 || null,
      admin2: place.admin2 || null,
      country: place.country || null,
      latitude: place.latitude,
      longitude: place.longitude,
      timezone: forecast?.timezone || place.timezone || null,
    },
    alternativeMatches: geocoded.alternatives,
    current: {
      time: current.time || null,
      condition: describeWeatherCode(current.weather_code),
      temperatureC: current.temperature_2m ?? null,
      relativeHumidityPct: current.relative_humidity_2m ?? null,
      precipitationMm: current.precipitation ?? null,
      windSpeedKmh: current.wind_speed_10m ?? null,
    },
    dailyForecast,
  };
}

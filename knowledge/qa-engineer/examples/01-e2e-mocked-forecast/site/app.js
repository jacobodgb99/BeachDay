// Minimal Beach Day page used by the QA examples. Calls Open-Meteo from the browser (D-001).
const B = { lat: 25.7907, lon: -80.13 };
const FORECAST = `https://api.open-meteo.com/v1/forecast?latitude=${B.lat}&longitude=${B.lon}` +
  `&hourly=temperature_2m,uv_index&daily=uv_index_max&temperature_unit=fahrenheit&timezone=America%2FNew_York&forecast_days=2`;
const MARINE = `https://marine-api.open-meteo.com/v1/marine?latitude=${B.lat}&longitude=${B.lon}` +
  `&hourly=wave_height&length_unit=imperial&timezone=America%2FNew_York&forecast_days=2&cell_selection=sea`;
const $ = (id) => document.getElementById(id);

function todayInMiami(now = new Date()) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function load() {
  $("status").textContent = "Loading forecast…";
  $("error").hidden = true;
  try {
    const [f, m] = await Promise.all([getJson(FORECAST), getJson(MARINE)]);
    const day = todayInMiami();
    const i = f.hourly.time.indexOf(`${day}T12:00`);
    const j = m.hourly.time.indexOf(`${day}T12:00`);
    const d = f.daily.time.indexOf(day);
    if (i < 0 || d < 0) throw new Error("today not in forecast");
    $("air").textContent = `${Math.round(f.hourly.temperature_2m[i])} °F`;
    const wave = j < 0 ? null : m.hourly.wave_height[j];
    $("waves").textContent = wave == null ? "No wave data" : `${wave.toFixed(1)} ft`;
    $("uv").textContent = String(Math.round(f.daily.uv_index_max[d]));
    $("today").hidden = false;
    $("status").textContent = `Forecast for ${day} loaded.`;
  } catch (e) {
    $("today").hidden = true;
    $("error").hidden = false;
    $("status").textContent = "";
    $("error-msg").textContent = navigator.onLine
      ? "Couldn't load the forecast. Check again in a minute."
      : "You're offline. Connect to load the forecast.";
  }
}
$("retry").addEventListener("click", load);
load();

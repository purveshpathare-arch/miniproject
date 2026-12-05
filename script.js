const API_KEY = "f3292b850923444daaa205759262511";

const cityInput = document.getElementById("cityInput");
const searchBtn = document.getElementById("searchBtn");
const message = document.getElementById("message");
const weatherCard = document.getElementById("weatherCard");
const weatherIcon = document.getElementById("weatherIcon");
const weatherPlaceholderIcon = document.getElementById("weatherPlaceholderIcon");
const locationBadge = document.getElementById("locationBadge");
const daytimePill = document.getElementById("daytimePill");
const daytimeText = document.getElementById("daytimeText");
const highLowEl = document.getElementById("highLow");
const unitButtons = document.querySelectorAll(".unit-btn");
const cityChips = document.querySelectorAll(".chip");

let currentUnit = "C";
let lastWeatherData = null;

// Search button functionality
searchBtn.addEventListener("click", () => getWeather());

// Search using Enter key
cityInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        getWeather();
    }
});

// Quick city chip clicks
cityChips.forEach((chip) => {
    chip.addEventListener("click", () => {
        const city = chip.dataset.city;
        cityInput.value = city;
        getWeather(city);
    });
});

// Unit toggle (°C / °F)
unitButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
        const selectedUnit = btn.dataset.unit;
        if (selectedUnit === currentUnit) return;

        currentUnit = selectedUnit;
        unitButtons.forEach((b) => {
            const isActive = b.dataset.unit === currentUnit;
            b.classList.toggle("active", isActive);
            b.setAttribute("aria-pressed", String(isActive));
        });

        if (lastWeatherData) {
            renderWeather(lastWeatherData);
        } else {
            document.getElementById("temperature").textContent = `--°${currentUnit}`;
            document.getElementById("feelsLike").textContent = `--°${currentUnit}`;
            document.getElementById("wind").textContent = currentUnit === "C" ? "-- km/h" : "-- mph";
        }
    });
});

function setStatus(text, type = "") {
    message.textContent = text;
    message.className = "status-banner";
    if (type && text) {
        message.classList.add(type);
    }
}

function updateActiveChip(cityName) {
    const normalized = cityName.trim().toLowerCase();
    cityChips.forEach((chip) => {
        chip.classList.toggle("active", chip.dataset.city.toLowerCase() === normalized);
    });
}

function formatLocalTime(localtime) {
    if (!localtime) return "";
    const parsed = new Date(localtime.replace(" ", "T"));
    if (Number.isNaN(parsed.getTime())) return localtime;

    const datePart = parsed.toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric"
    });
    const timePart = parsed.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit"
    });
    return `${datePart} · ${timePart}`;
}

function applyWeatherTheme(conditionCode, isDay) {
    const body = document.body;
    const themeClasses = [
        "theme-default",
        "theme-clear-day",
        "theme-clear-night",
        "theme-cloudy",
        "theme-rain",
        "theme-storm",
        "theme-snow"
    ];
    body.classList.remove(...themeClasses);

    const stormCodes = [1087, 1273, 1276, 1279, 1282];
    const snowCodes = [1066, 1069, 1072, 1114, 1117, 1204, 1207, 1210, 1213, 1216, 1219, 1222, 1225, 1237, 1249, 1252, 1255, 1258, 1261, 1264];
    const rainCodes = [1063, 1150, 1153, 1168, 1171, 1180, 1183, 1186, 1189, 1192, 1195, 1198, 1201, 1240, 1243, 1246];
    const cloudyCodes = [1003, 1006, 1009, 1030, 1135, 1147];

    if (stormCodes.includes(conditionCode)) {
        body.classList.add("theme-storm");
    } else if (snowCodes.includes(conditionCode)) {
        body.classList.add("theme-snow");
    } else if (rainCodes.includes(conditionCode)) {
        body.classList.add("theme-rain");
    } else if (cloudyCodes.includes(conditionCode)) {
        body.classList.add("theme-cloudy");
    } else if (conditionCode === 1000) {
        body.classList.add(isDay ? "theme-clear-day" : "theme-clear-night");
    } else {
        body.classList.add("theme-default");
    }
}

async function getWeather(overrideCity) {
    const city = (overrideCity ?? cityInput.value).trim();

    if (city === "") {
        setStatus("Please enter a city name to check the weather.", "is-error");
        cityInput.focus();
        return;
    }

    setStatus(`Fetching live forecast for ${city}...`, "is-loading");
    weatherCard.classList.add("is-loading");
    searchBtn.disabled = true;
    searchBtn.querySelector(".btn-label").textContent = "Searching...";
    updateActiveChip(city);

    try {
        const url = `https://api.weatherapi.com/v1/forecast.json?key=${API_KEY}&q=${encodeURIComponent(city)}&days=3&aqi=no&alerts=no`;
        const response = await fetch(url);
        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error?.message || "Unable to fetch weather data.");
        }

        lastWeatherData = data;
        renderWeather(data);
        setStatus("");
    } catch (error) {
        const errorText =
            error.message === "No matching location found."
                ? "City not found. Please check the spelling or try another location."
                : error.message;
        setStatus(errorText, "is-error");
    } finally {
        weatherCard.classList.remove("is-loading");
        searchBtn.disabled = false;
        searchBtn.querySelector(".btn-label").textContent = "Search";
    }
}

function renderWeather(data) {
    const isMetric = currentUnit === "C";
    const temp = isMetric ? Math.round(data.current.temp_c) : Math.round(data.current.temp_f);
    const feelsLike = isMetric ? Math.round(data.current.feelslike_c) : Math.round(data.current.feelslike_f);
    const windSpeed = isMetric
        ? `${data.current.wind_kph} km/h`
        : `${data.current.wind_mph} mph`;
    const visibility = isMetric
        ? `${data.current.vis_km} km`
        : `${data.current.vis_miles} mi`;

    const todayForecast = data.forecast?.forecastday?.[0]?.day;
    const highTemp = todayForecast
        ? (isMetric ? Math.round(todayForecast.maxtemp_c) : Math.round(todayForecast.maxtemp_f))
        : null;
    const lowTemp = todayForecast
        ? (isMetric ? Math.round(todayForecast.mintemp_c) : Math.round(todayForecast.mintemp_f))
        : null;

    weatherCard.classList.remove("is-empty");
    locationBadge.textContent = data.location.region
        ? `${data.location.region}, ${data.location.country}`
        : data.location.country;

    document.getElementById("city").textContent = data.location.name;
    document.getElementById("date").textContent = formatLocalTime(data.location.localtime);

    const isDay = data.current.is_day === 1;
    daytimePill.hidden = false;
    daytimePill.classList.toggle("is-night", !isDay);
    daytimeText.textContent = isDay ? "Daytime" : "Nighttime";

    weatherIcon.src = "https:" + data.current.condition.icon;
    weatherIcon.alt = data.current.condition.text;
    weatherIcon.hidden = false;
    weatherPlaceholderIcon.hidden = true;

    document.getElementById("temperature").textContent = `${temp}°${currentUnit}`;
    document.getElementById("condition").textContent = data.current.condition.text;

    if (highTemp !== null && lowTemp !== null) {
        highLowEl.hidden = false;
        highLowEl.textContent = `H: ${highTemp}°${currentUnit} · L: ${lowTemp}°${currentUnit}`;
    }

    document.getElementById("feelsLike").textContent = `${feelsLike}°${currentUnit}`;
    document.getElementById("humidity").textContent = `${data.current.humidity}%`;
    document.getElementById("wind").textContent = windSpeed;
    document.getElementById("visibility").textContent = visibility;

    applyWeatherTheme(data.current.condition.code, isDay);
    updateActiveChip(data.location.name);
    displayForecast(data.forecast.forecastday);
}

function displayForecast(days) {
    const forecastContainer = document.getElementById("forecastContainer");
    forecastContainer.innerHTML = "";

    const isMetric = currentUnit === "C";

    days.forEach((day, index) => {
        const date = new Date(day.date + "T00:00:00");
        const dayName =
            index === 0
                ? "Today"
                : index === 1
                    ? "Tomorrow"
                    : date.toLocaleDateString("en-US", { weekday: "short" });
        const shortDate = date.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric"
        });

        const maxTemp = isMetric ? Math.round(day.day.maxtemp_c) : Math.round(day.day.maxtemp_f);
        const minTemp = isMetric ? Math.round(day.day.mintemp_c) : Math.round(day.day.mintemp_f);
        const rainChance = day.day.daily_chance_of_rain;

        const card = document.createElement("article");
        card.className = "forecast-card";

        const dayRow = document.createElement("div");
        dayRow.className = "forecast-day-row";

        const heading = document.createElement("span");
        heading.className = "forecast-day-name";
        heading.textContent = dayName;

        const dateLabel = document.createElement("span");
        dateLabel.className = "forecast-date-label";
        dateLabel.textContent = shortDate;

        dayRow.append(heading, dateLabel);

        const icon = document.createElement("img");
        icon.src = "https:" + day.day.condition.icon;
        icon.alt = day.day.condition.text;

        const condition = document.createElement("p");
        condition.className = "forecast-condition";
        condition.textContent = day.day.condition.text;

        const rainBadge = document.createElement("span");
        rainBadge.className = "forecast-rain";
        rainBadge.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path>
            </svg>
            <span>${rainChance}% rain</span>
        `;

        const temps = document.createElement("div");
        temps.className = "forecast-temps";

        const maxEl = document.createElement("span");
        maxEl.className = "temp-max";
        maxEl.textContent = `${maxTemp}°`;

        const minEl = document.createElement("span");
        minEl.className = "temp-min";
        minEl.textContent = `${minTemp}°`;

        temps.append(maxEl, minEl);

        card.append(dayRow, icon, condition, rainBadge, temps);
        forecastContainer.appendChild(card);
    });
}

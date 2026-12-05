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

    const alertCityInput = document.getElementById("alertCity");
    if (alertCityInput && !alertCityInput.dataset.edited) {
        alertCityInput.value = data.location.name;
    }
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

// --- SMS Weather & Rain Alerts ---
const smsAlertForm = document.getElementById("smsAlertForm");
const alertPhoneInput = document.getElementById("alertPhone");
const alertCityInput = document.getElementById("alertCity");
const alertTypeSelect = document.getElementById("alertType");
const rainThresholdSelect = document.getElementById("rainThreshold");
const dailyTimeInput = document.getElementById("dailyTime");
const thresholdField = document.getElementById("thresholdField");
const dailyTimeField = document.getElementById("dailyTimeField");
const sendNowCheckbox = document.getElementById("sendNowCheckbox");
const subscribeBtn = document.getElementById("subscribeBtn");
const smsStatus = document.getElementById("smsStatus");
const smsProviderBadge = document.getElementById("smsProviderBadge");
const subscriptionsList = document.getElementById("subscriptionsList");
const smsLogsList = document.getElementById("smsLogsList");

const isFileProtocol = window.location.protocol === "file:";

function setSmsStatus(text, type = "") {
    smsStatus.textContent = text;
    smsStatus.className = "status-banner";
    if (type && text) {
        smsStatus.classList.add(type);
    }
}

function updateAlertFieldVisibility() {
    const mode = alertTypeSelect.value;
    thresholdField.hidden = mode === "daily";
    dailyTimeField.hidden = mode === "rain";
}

alertCityInput.addEventListener("input", () => {
    alertCityInput.dataset.edited = alertCityInput.value.trim() ? "true" : "";
});

alertTypeSelect.addEventListener("change", updateAlertFieldVisibility);

function updateProviderBadge(provider) {
    smsProviderBadge.className = "provider-badge";
    if (provider === "twilio") {
        smsProviderBadge.textContent = "Twilio SMS Live";
        smsProviderBadge.classList.add("is-live");
    } else if (provider === "fast2sms") {
        smsProviderBadge.textContent = "Fast2SMS Live";
        smsProviderBadge.classList.add("is-live");
    } else if (provider === "dry-run") {
        smsProviderBadge.textContent = "Dry-Run Mode (Configure .env for carrier SMS)";
        smsProviderBadge.classList.add("is-dry-run");
    } else {
        smsProviderBadge.textContent = "Backend Offline";
        smsProviderBadge.classList.add("is-offline");
    }
}

function formatAlertSummary(sub) {
    if (sub.alert_type === "rain") {
        return `Rain/storm >= ${sub.rain_threshold}%`;
    }
    if (sub.alert_type === "daily") {
        return `Daily forecast at ${sub.daily_time}`;
    }
    return `Rain >= ${sub.rain_threshold}% + Daily at ${sub.daily_time}`;
}

function renderSubscriptions(subscriptions) {
    subscriptionsList.innerHTML = "";
    if (!subscriptions || subscriptions.length === 0) {
        const empty = document.createElement("p");
        empty.className = "muted-empty";
        empty.textContent = "No SMS alerts configured yet.";
        subscriptionsList.appendChild(empty);
        return;
    }

    subscriptions.forEach((sub) => {
        const item = document.createElement("div");
        item.className = "sub-item";

        const top = document.createElement("div");
        top.className = "sub-top";

        const info = document.createElement("div");
        const title = document.createElement("div");
        title.className = "sub-title";
        title.textContent = `${sub.city} · ${sub.masked_phone}`;

        const meta = document.createElement("div");
        meta.className = "sub-meta";
        meta.textContent = `${formatAlertSummary(sub)} (°${sub.unit})`;

        info.append(title, meta);

        const actions = document.createElement("div");
        actions.className = "sub-actions";

        const testBtn = document.createElement("button");
        testBtn.type = "button";
        testBtn.className = "mini-btn";
        testBtn.textContent = "Test SMS";
        testBtn.addEventListener("click", () => handleTestAlert(sub.id, testBtn));

        const removeBtn = document.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "mini-btn danger";
        removeBtn.textContent = "Remove";
        removeBtn.addEventListener("click", () => handleDeleteAlert(sub.id, removeBtn));

        actions.append(testBtn, removeBtn);
        top.append(info, actions);
        item.appendChild(top);
        subscriptionsList.appendChild(item);
    });
}

function renderSmsLogs(logs) {
    smsLogsList.innerHTML = "";
    if (!logs || logs.length === 0) {
        const empty = document.createElement("p");
        empty.className = "muted-empty";
        empty.textContent = "Sent and simulated SMS messages will appear here.";
        smsLogsList.appendChild(empty);
        return;
    }

    logs.forEach((log) => {
        const item = document.createElement("div");
        item.className = "log-item";

        const header = document.createElement("div");
        header.className = "log-header";

        const left = document.createElement("span");
        left.textContent = `${log.masked_phone} · ${log.created_at}`;

        const tag = document.createElement("span");
        tag.className = `log-tag ${log.status}`;
        tag.textContent = `${log.provider} · ${log.status}`;

        header.append(left, tag);

        const body = document.createElement("p");
        body.className = "log-body";
        body.textContent = log.message;

        item.append(header, body);
        smsLogsList.appendChild(item);
    });
}

async function loadAlerts() {
    if (isFileProtocol) {
        updateProviderBadge("offline");
        setSmsStatus(
            "Run 'python server.py' and open http://localhost:8000 to enable SMS alerts and background rain checks.",
            "is-error"
        );
        return;
    }

    try {
        const response = await fetch("/api/alerts");
        if (!response.ok) throw new Error("Backend unavailable");
        const data = await response.json();
        updateProviderBadge(data.provider);
        renderSubscriptions(data.subscriptions);
        renderSmsLogs(data.logs);
    } catch {
        updateProviderBadge("offline");
        setSmsStatus(
            "SMS backend is offline. Start it with 'python server.py' and reload http://localhost:8000.",
            "is-error"
        );
    }
}

async function handleTestAlert(subId, button) {
    button.disabled = true;
    button.textContent = "Sending...";
    setSmsStatus("Checking live forecast and sending SMS...", "is-loading");

    try {
        const response = await fetch(`/api/alerts/${subId}/test`, { method: "POST" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Failed to send SMS.");

        if (data.status === "dry-run") {
            setSmsStatus(
                `Dry-run SMS logged (${data.detail}). Add Twilio or Fast2SMS keys in .env for real phone delivery.`,
                "is-success"
            );
        } else if (data.status === "sent") {
            setSmsStatus(`SMS sent via ${data.provider}!`, "is-success");
        } else {
            setSmsStatus(`SMS delivery failed (${data.provider}): ${data.detail}`, "is-error");
        }
        await loadAlerts();
    } catch (error) {
        setSmsStatus(error.message, "is-error");
    } finally {
        button.disabled = false;
        button.textContent = "Test SMS";
    }
}

async function handleDeleteAlert(subId, button) {
    button.disabled = true;
    try {
        const response = await fetch(`/api/alerts/${subId}`, { method: "DELETE" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not remove subscription.");
        setSmsStatus("SMS alert removed.", "is-success");
        await loadAlerts();
    } catch (error) {
        setSmsStatus(error.message, "is-error");
        button.disabled = false;
    }
}

smsAlertForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isFileProtocol) {
        setSmsStatus(
            "Open this app via http://localhost:8000 (after running 'python server.py') to save SMS alerts.",
            "is-error"
        );
        return;
    }

    const phone = alertPhoneInput.value.trim();
    const city = alertCityInput.value.trim();

    subscribeBtn.disabled = true;
    subscribeBtn.querySelector("span").textContent = "Saving...";
    setSmsStatus("Validating city and saving SMS alert...", "is-loading");

    try {
        const response = await fetch("/api/alerts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                phone,
                city,
                alert_type: alertTypeSelect.value,
                rain_threshold: Number(rainThresholdSelect.value),
                daily_time: dailyTimeInput.value || "07:30",
                unit: currentUnit,
                send_now: sendNowCheckbox.checked
            })
        });

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || "Unable to save SMS alert.");
        }

        const note = data.notification;
        if (note && note.status === "dry-run") {
            setSmsStatus(
                `Subscribed ${data.masked_phone} for ${data.city}. Dry-run SMS logged locally — add Twilio or Fast2SMS keys in .env to deliver real SMS.`,
                "is-success"
            );
        } else if (note && note.status === "sent") {
            setSmsStatus(
                `Subscribed ${data.masked_phone} for ${data.city} and sent check-in SMS via ${note.provider}!`,
                "is-success"
            );
        } else if (note && note.status === "failed") {
            setSmsStatus(
                `Subscribed ${data.masked_phone} for ${data.city}, but SMS delivery failed: ${note.detail}`,
                "is-error"
            );
        } else {
            setSmsStatus(`SMS alerts enabled for ${data.city} (${data.masked_phone}).`, "is-success");
        }

        alertPhoneInput.value = "";
        await loadAlerts();
    } catch (error) {
        setSmsStatus(error.message, "is-error");
    } finally {
        subscribeBtn.disabled = false;
        subscribeBtn.querySelector("span").textContent = "Enable SMS Alerts";
    }
});

updateAlertFieldVisibility();
loadAlerts();

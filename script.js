
const API_KEY = "f3292b850923444daaa205759262511";

const cityInput = document.getElementById("cityInput");
const searchBtn = document.getElementById("searchBtn");
const message = document.getElementById("message");

// Search button functionality
searchBtn.addEventListener("click", getWeather);

// Search using Enter key
cityInput.addEventListener("keypress", function(event) {
    if (event.key === "Enter") {
        getWeather();
    }
});

async function getWeather() {

    const city = cityInput.value.trim();

    if (city === "") {
        message.textContent = "Please enter a city name!";
        return;
    }

    message.textContent = "Loading weather data...";
    searchBtn.disabled = true;
    searchBtn.textContent = "Loading...";

    try {

        const url =
        `https://api.weatherapi.com/v1/forecast.json?key=${API_KEY}&q=${encodeURIComponent(city)}&days=3&aqi=no&alerts=no`;

        const response = await fetch(url);

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.error?.message || "Unable to fetch weather data."
            );
        }

        // Display current weather
        document.getElementById("city").textContent =
            `${data.location.name}, ${data.location.country}`;

        document.getElementById("date").textContent =
            data.location.localtime;

        document.getElementById("temperature").textContent =
            `${data.current.temp_c}°C`;

        document.getElementById("condition").textContent =
            data.current.condition.text;

        document.getElementById("weatherIcon").src =
            "https:" + data.current.condition.icon;

        document.getElementById("feelsLike").textContent =
            `${data.current.feelslike_c}°C`;

        document.getElementById("humidity").textContent =
            `${data.current.humidity}%`;

        document.getElementById("wind").textContent =
            `${data.current.wind_kph} km/h`;

        document.getElementById("visibility").textContent =
            `${data.current.vis_km} km`;

        // Display forecast
        displayForecast(data.forecast.forecastday);

        message.textContent = "";

    } catch (error) {

        message.textContent =
            error.message === "No matching location found."
            ? "City not found. Please try another location."
            : error.message;

    } finally {

        searchBtn.disabled = false;
        searchBtn.textContent = "Search";

    }
}

// Display 3-day forecast
function displayForecast(days) {

    const forecastContainer =
        document.getElementById("forecastContainer");

    forecastContainer.innerHTML = "";

    days.forEach(day => {

        const date = new Date(day.date + "T00:00:00");

        const dayName = date.toLocaleDateString("en-US", {
            weekday: "short"
        });

        const card = document.createElement("div");

        card.className = "forecast-card";

        const heading = document.createElement("h3");
        heading.textContent = dayName;

        const icon = document.createElement("img");
        icon.src = "https:" + day.day.condition.icon;
        icon.alt = day.day.condition.text;

        const condition = document.createElement("p");
        condition.textContent = day.day.condition.text;

        const temperature = document.createElement("h3");
        temperature.textContent =
            `${day.day.maxtemp_c}° / ${day.day.mintemp_c}°C`;

        card.append(heading, icon, condition, temperature);

        forecastContainer.appendChild(card);

    });
}

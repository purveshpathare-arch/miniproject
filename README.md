# WeatherNow

Weather forecast web app powered by WeatherAPI.com with an integrated Python SMS alert server for upcoming rain, storms, and daily weather summaries.

## Running Locally

1. Start the backend server (uses Python 3 standard library — no extra packages required):
   ```powershell
   python server.py
   ```
2. Open [http://localhost:8000](http://localhost:8000) in your browser.

## Enabling Real SMS Delivery

By default, the server runs in **Dry-Run Mode** and writes outgoing SMS messages to `sms_outbox.log` (and shows them in the **Recent SMS Activity** panel).

To send real SMS messages to mobile numbers:
1. Copy `.env.example` to `.env`.
2. Add credentials for **either** Twilio (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`) **or** Fast2SMS (`FAST2SMS_API_KEY`).
3. Restart `python server.py`.

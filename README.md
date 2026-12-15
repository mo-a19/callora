# Callora — AI Voice Receptionist

Callora answers business phone calls 24/7, answers questions from the
business's own information, books appointments, takes messages, and
transfers urgent calls to a human. Every call becomes a transcript,
summary and follow-up task in the dashboard.

## What's inside

- Premium landing page with a live demo call (speak with your microphone
  via the Web Speech API, tap a suggestion chip, or type like a caller)
- Login: sign up with your own workspace, login/logout, sessions,
  one-click Demo Owner / Demo Staff, staff restrictions, forgot
  password (simulated token), profile and password change
- Live demo call: waveform, timer, mute, keypad, hands-free
  auto-listen, live interim transcript, booking into real open slots,
  insurance answers with sources, emergency/human transfer, messages,
  end-of-call summary saved to the Calls inbox
- Knowledge base: website-link import (Netlify Function), Q&A,
  teach-the-AI unanswered queue, test playground with voice
- Dashboard KPIs/charts/heatmap, calls inbox, calendar, messages/tasks,
  agent setup (voice/greeting/skills/guardrails/hours/EN-ES), phone
  setup, analytics, plans with minutes meter, notifications, reset

## Run locally

```bash
cd callora-code
python3 -m http.server 8000
# open http://localhost:8000
```

Microphone listening needs Chrome/Edge/Safari and mic permission.
Website import needs the Netlify deployment (server function); locally
it fails honestly and offers paste-text instead.

## Deploy on Netlify (drag and drop)

1. Unzip `callora-code.zip`.
2. Go to app.netlify.com → Add new site → Deploy manually.
3. Drag the unzipped `callora-code` folder (not the zip).
4. Publish directory is `.` (already set in `netlify.toml`),
   functions are in `netlify/functions`.
5. Rename the site to `mo-callora` (Site configuration → Change site name).

## Push to GitHub

```bash
cd callora-code
git init
git add .
git commit -m "Callora AI Voice Receptionist"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/callora.git
git push -u origin main
```

Then in Netlify: Import existing project → GitHub → pick the repo.
Build command: leave empty. Publish directory: `.`

## Honest demo limits

This public build is static HTML/CSS/JS. Data is fictional (dental
clinic seed) and stored in the visitor's browser localStorage only —
not shared between visitors. The phone call is simulated in the
browser (real microphone speech recognition, simulated telephony).
Passwords are SHA-256 hashed in the browser for demo purposes only.
Payments, SMS reminders, number provisioning and reset emails are
simulated and labelled in the UI.

## Production version

- Real phone number: Twilio (Voice) with a webhook to your server
- Voice AI: Vapi, Retell AI, or OpenAI Realtime (speech-to-text,
  LLM, text-to-speech in real time)
- Backend: Next.js API routes + Supabase (Auth, Postgres, Storage)
- Payments: Stripe. SMS reminders: Twilio.

Environment variables (server only, never in code or chat):

```
TWILIO_ACCOUNT_SID=
TWILIO_AUTH_TOKEN=
TWILIO_PHONE_NUMBER=+1...
VAPI_API_KEY=            # or RETELL_API_KEY / OPENAI_API_KEY
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
STRIPE_SECRET_KEY=
```

Never share API keys or passwords in chat. Paste them only into
Netlify/Vercel environment variable settings yourself.

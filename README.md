# Proxima Centauri Consultant — Modern Website & Live Query Server

A redesigned, responsive website for **Proxima Centauri Consultant** paired with a **Node.js + Express** live query backend.

## Features

- **Modern Multi-Page Website**:
  - `index.html` — Hero with instant live query card, Trust Strip, 7 Service cards, Tata AIA Opportunities, Why Choose Us, IRDA Internship Program, Core Values, and full Live Consultation section.
  - `about.html` — Company overview, 25+ years experience, Vision & Mission, Why Choose Us, and Core Values.
  - `services.html` — Interactive category filters and detailed breakdowns of all 7 services + Career/Internship options with 1-click service-preselected consultation requests.
  - `contact.html` — Office details, calling/email/WhatsApp links, Live Consultation form, and Whitefield Bangalore map embed.
  - `admin.html` — **Staff Live Desk** featuring real-time Server-Sent Events (SSE) updates, audio alert chime, status tracking (`New`, `In Progress`, `Contacted`, `Closed`), advisor notes, WhatsApp quick-reply, and CSV export.
- **Node.js + Express Live Query Backend (`server.js`)**:
  - `POST /api/inquiries` validates inputs, blocks spam via honeypot + IP rate limiting, assigns a reference ID (`PCC-YYYYMMDD-XXXX`), persists to `data/inquiries.json`, broadcasts live via SSE, dispatches SMTP emails via `nodemailer` to `support@proximacentauri.in` (plus optional auto-reply to the client), and triggers optional Slack/Discord/Zapier/n8n webhooks.

## Quick Setup

1. **Install Node.js** (v18 or newer) from [https://nodejs.org/](https://nodejs.org/) (or `winget install OpenJS.NodeJS.LTS`).
2. **Install dependencies**:
   ```bash
   npm install
   ```
3. **Configure environment variables**:
   - Copy `.env.example` to `.env`.
   - Set `ADMIN_PASSWORD` to a strong passcode for `/admin.html`.
   - Fill in `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`, and `MAIL_TO=support@proximacentauri.in` for live email delivery.
4. **Start the server**:
   ```bash
   npm start
   ```
5. Open:
   - Website: `http://localhost:3000`
   - Staff Live Desk: `http://localhost:3000/admin.html`

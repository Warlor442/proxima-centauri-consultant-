'use strict';

require('dotenv').config();

const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const nodemailer = require('nodemailer');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'proximacentauri-admin-2026';
const MAIL_TO = process.env.MAIL_TO || 'support@proximacentauri.in';
const MAIL_FROM = process.env.MAIL_FROM || process.env.SMTP_USER || 'no-reply@proximacentauri.in';
const SEND_CLIENT_AUTO_REPLY = String(process.env.SEND_CLIENT_AUTO_REPLY || 'true').toLowerCase() === 'true';
const WEBHOOK_URL = (process.env.WEBHOOK_URL || '').trim();

const DATA_DIR = path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'inquiries.json');

/* ---------- Security & Body Parsing ---------- */
app.set('trust proxy', 1);
app.use(
  helmet({
    contentSecurityPolicy: false // Allows Google Fonts, FontAwesome & Google Maps embed cleanly
  })
);
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

// Block direct HTTP access to server/config/data files
const BLOCKED_PREFIXES = ['/data', '/node_modules', '/.env', '/server.js', '/package.json', '/package-lock.json', '/.git'];
app.use((req, res, next) => {
  const lower = req.path.toLowerCase();
  if (BLOCKED_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(prefix + '/'))) {
    return res.status(404).send('Not Found');
  }
  return next();
});

app.use(express.static(__dirname, { extensions: ['html'] }));

/* ---------- Serialized JSON Storage ---------- */
let writeQueue = Promise.resolve();

async function ensureDataFile() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  try {
    await fsp.access(DATA_FILE, fs.constants.F_OK);
  } catch {
    await fsp.writeFile(DATA_FILE, '[]', 'utf8');
  }
}

async function readInquiries() {
  await ensureDataFile();
  const raw = await fsp.readFile(DATA_FILE, 'utf8');
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function withWriteLock(fn) {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => {});
  return run;
}

async function writeInquiries(list) {
  await ensureDataFile();
  const tmpFile = `${DATA_FILE}.${process.pid}.tmp`;
  await fsp.writeFile(tmpFile, JSON.stringify(list, null, 2), 'utf8');
  await fsp.rename(tmpFile, DATA_FILE);
}

/* ---------- Rate Limiter (In-Memory per IP) ---------- */
const rateBuckets = new Map();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_REQUESTS = 12;

function isRateLimited(ip) {
  const now = Date.now();
  const bucket = rateBuckets.get(ip) || [];
  const recent = bucket.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX_REQUESTS) {
    rateBuckets.set(ip, recent);
    return true;
  }
  recent.push(now);
  rateBuckets.set(ip, recent);
  return false;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of rateBuckets.entries()) {
    const recent = bucket.filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length === 0) rateBuckets.delete(ip);
    else rateBuckets.set(ip, recent);
  }
}, 5 * 60 * 1000).unref();

/* ---------- Helpers ---------- */
function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateReferenceId() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `PCC-${y}${m}${d}-${rand}`;
}

function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function createTransporter() {
  if (!isSmtpConfigured()) return null;
  const port = Number(process.env.SMTP_PORT) || 465;
  const secure =
    process.env.SMTP_SECURE !== undefined
      ? String(process.env.SMTP_SECURE).toLowerCase() === 'true'
      : port === 465;

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
}

function verifyAdminKey(provided) {
  if (!provided || typeof provided !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(ADMIN_PASSWORD, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  const headerKey = req.get('x-admin-key') || '';
  const queryKey = typeof req.query.key === 'string' ? req.query.key : '';
  if (!verifyAdminKey(headerKey || queryKey)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Invalid admin passcode.' });
  }
  return next();
}

/* ---------- Real-time SSE Clients ---------- */
const sseClients = new Set();

function broadcastInquiryEvent(eventName, payload) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const clientRes of sseClients) {
    try {
      clientRes.write(data);
    } catch {
      sseClients.delete(clientRes);
    }
  }
}

/* ---------- Email & Webhook Dispatch ---------- */
async function sendEmailNotifications(inquiry) {
  const transporter = createTransporter();
  if (!transporter) {
    return { emailSent: false, reason: 'SMTP credentials not configured in .env' };
  }

  const adminHtml = `
    <div style="font-family:Arial,sans-serif;max-width:620px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0b2545;color:#ffffff;padding:20px 24px;">
        <h2 style="margin:0;font-size:18px;">New Live Website Query — ${escapeHtml(inquiry.referenceId)}</h2>
        <p style="margin:6px 0 0;color:#bae6fd;font-size:13px;">Received from ${escapeHtml(inquiry.sourcePage)} at ${escapeHtml(inquiry.createdAt)}</p>
      </div>
      <div style="padding:24px;background:#ffffff;color:#1e293b;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          <tr><td style="padding:8px 0;font-weight:bold;width:160px;">Name:</td><td style="padding:8px 0;">${escapeHtml(inquiry.name)}</td></tr>
          <tr><td style="padding:8px 0;font-weight:bold;">Email:</td><td style="padding:8px 0;"><a href="mailto:${escapeHtml(inquiry.email)}">${escapeHtml(inquiry.email)}</a></td></tr>
          <tr><td style="padding:8px 0;font-weight:bold;">Phone / WhatsApp:</td><td style="padding:8px 0;"><a href="tel:${escapeHtml(inquiry.phone)}">${escapeHtml(inquiry.phone)}</a></td></tr>
          <tr><td style="padding:8px 0;font-weight:bold;">Service Topic:</td><td style="padding:8px 0;"><strong>${escapeHtml(inquiry.service)}</strong></td></tr>
          <tr><td style="padding:8px 0;font-weight:bold;">Preferred Contact:</td><td style="padding:8px 0;">${escapeHtml(inquiry.contactPreference)}</td></tr>
        </table>
        <div style="margin-top:16px;padding:14px;background:#f8fafc;border-left:4px solid #249ee4;border-radius:6px;">
          <strong style="display:block;margin-bottom:6px;">Client Message:</strong>
          <div style="white-space:pre-wrap;line-height:1.5;">${escapeHtml(inquiry.message)}</div>
        </div>
      </div>
    </div>
  `;

  await transporter.sendMail({
    from: MAIL_FROM,
    to: MAIL_TO,
    replyTo: inquiry.email,
    subject: `[Live Query ${inquiry.referenceId}] ${inquiry.service} — ${inquiry.name}`,
    text: [
      `New Live Query (${inquiry.referenceId})`,
      `Name: ${inquiry.name}`,
      `Email: ${inquiry.email}`,
      `Phone: ${inquiry.phone}`,
      `Service: ${inquiry.service}`,
      `Preferred Mode: ${inquiry.contactPreference}`,
      `Source Page: ${inquiry.sourcePage}`,
      `Timestamp: ${inquiry.createdAt}`,
      '',
      'Message:',
      inquiry.message
    ].join('\n'),
    html: adminHtml
  });

  if (SEND_CLIENT_AUTO_REPLY) {
    await transporter.sendMail({
      from: MAIL_FROM,
      to: inquiry.email,
      replyTo: MAIL_TO,
      subject: `We received your query (${inquiry.referenceId}) — Proxima Centauri Consultant`,
      text: [
        `Dear ${inquiry.name},`,
        '',
        `Thank you for contacting Proxima Centauri Consultant regarding "${inquiry.service}".`,
        `Your Reference ID is: ${inquiry.referenceId}`,
        '',
        'Our advisory team has received your live query and will connect with you shortly.',
        'For urgent assistance, call +91 6364930612 or WhatsApp +91 98440 48393.',
        '',
        'Warm regards,',
        'Proxima Centauri Consultant',
        'No 10, Whitefield Main Road, Bangalore - 560066'
      ].join('\n')
    });
  }

  return { emailSent: true };
}

async function sendWebhookNotification(inquiry) {
  if (!WEBHOOK_URL) return false;
  try {
    const text = [
      `🔔 *New Live Query (${inquiry.referenceId})*`,
      `• *Name:* ${inquiry.name}`,
      `• *Phone:* ${inquiry.phone}`,
      `• *Email:* ${inquiry.email}`,
      `• *Service:* ${inquiry.service}`,
      `• *Preferred:* ${inquiry.contactPreference}`,
      `• *Message:* ${inquiry.message}`
    ].join('\n');

    await fetch(WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, content: text, inquiry })
    });
    return true;
  } catch (err) {
    console.error('[Webhook] Dispatch failed:', err.message);
    return false;
  }
}

/* ---------- Public API Routes ---------- */
app.get('/api/health', async (_req, res) => {
  const inquiries = await readInquiries();
  res.json({
    ok: true,
    status: 'online',
    smtpConfigured: isSmtpConfigured(),
    webhookConfigured: Boolean(WEBHOOK_URL),
    totalInquiries: inquiries.length,
    timestamp: new Date().toISOString()
  });
});

app.post('/api/inquiries', async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    if (isRateLimited(ip)) {
      return res.status(429).json({
        ok: false,
        error: 'Too many requests from this IP. Please wait a few minutes or contact us via WhatsApp.'
      });
    }

    const body = req.body || {};

    // Honeypot anti-spam check
    if (typeof body.website === 'string' && body.website.trim().length > 0) {
      return res.status(200).json({ ok: true, referenceId: generateReferenceId(), emailSent: false });
    }

    const name = String(body.name || '').trim().slice(0, 120);
    const email = String(body.email || '').trim().slice(0, 160);
    const phone = String(body.phone || '').trim().slice(0, 40);
    const service = String(body.service || 'General Consultation').trim().slice(0, 140);
    const contactPreference = String(body.contactPreference || 'Phone Call').trim().slice(0, 40);
    const message = String(body.message || '').trim().slice(0, 3000);
    const sourcePage = String(body.sourcePage || 'index.html').trim().slice(0, 80);

    if (!name || !email || !phone || !message) {
      return res.status(400).json({ ok: false, error: 'Name, email, phone, and message are required.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid email address.' });
    }
    if (phone.replace(/\D/g, '').length < 7) {
      return res.status(400).json({ ok: false, error: 'Please provide a valid phone or WhatsApp number.' });
    }

    const inquiry = {
      id: crypto.randomUUID(),
      referenceId: generateReferenceId(),
      name,
      email,
      phone,
      service,
      contactPreference,
      message,
      sourcePage,
      status: 'New',
      notes: '',
      createdAt: new Date().toISOString()
    };

    await withWriteLock(async () => {
      const list = await readInquiries();
      list.unshift(inquiry);
      await writeInquiries(list);
    });

    // Broadcast instantaneously to any open Staff Live Desk tabs
    broadcastInquiryEvent('new-inquiry', inquiry);

    // Send live email + optional webhook (do not fail query save if SMTP isn't configured yet)
    let emailSent = false;
    try {
      const emailResult = await sendEmailNotifications(inquiry);
      emailSent = emailResult.emailSent;
    } catch (mailErr) {
      console.error('[SMTP] Failed to send email:', mailErr.message);
    }

    const webhookSent = await sendWebhookNotification(inquiry);

    return res.status(201).json({
      ok: true,
      referenceId: inquiry.referenceId,
      emailSent,
      webhookSent,
      createdAt: inquiry.createdAt
    });
  } catch (err) {
    console.error('[POST /api/inquiries] Error:', err);
    return res.status(500).json({ ok: false, error: 'Internal server error while saving your query.' });
  }
});

/* ---------- Protected Staff Live Desk API Routes ---------- */
app.get('/api/inquiries/stream', requireAdmin, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': keep-alive\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

app.get('/api/inquiries', requireAdmin, async (_req, res) => {
  const inquiries = await readInquiries();
  res.json({
    ok: true,
    smtpConfigured: isSmtpConfigured(),
    webhookConfigured: Boolean(WEBHOOK_URL),
    inquiries
  });
});

app.get('/api/inquiries/export.csv', requireAdmin, async (_req, res) => {
  const inquiries = await readInquiries();
  const headers = ['Reference ID', 'Created At', 'Status', 'Name', 'Phone', 'Email', 'Service', 'Preferred Contact', 'Source Page', 'Message', 'Notes'];
  const csvEscape = (val) => `"${String(val || '').replace(/"/g, '""')}"`;
  const rows = [
    headers.join(','),
    ...inquiries.map((q) =>
      [
        q.referenceId,
        q.createdAt,
        q.status,
        q.name,
        q.phone,
        q.email,
        q.service,
        q.contactPreference,
        q.sourcePage,
        q.message,
        q.notes
      ]
        .map(csvEscape)
        .join(',')
    )
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="proxima-centauri-inquiries.csv"');
  res.send(rows.join('\n'));
});

app.patch('/api/inquiries/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  const allowedStatuses = ['New', 'In Progress', 'Contacted', 'Closed'];
  const status = req.body && req.body.status;
  const notes = req.body && typeof req.body.notes === 'string' ? req.body.notes.slice(0, 1000) : undefined;

  if (status && !allowedStatuses.includes(status)) {
    return res.status(400).json({ ok: false, error: 'Invalid status value.' });
  }

  let updated = null;
  await withWriteLock(async () => {
    const list = await readInquiries();
    const idx = list.findIndex((item) => item.id === id);
    if (idx === -1) return;
    if (status) list[idx].status = status;
    if (notes !== undefined) list[idx].notes = notes;
    list[idx].updatedAt = new Date().toISOString();
    updated = list[idx];
    await writeInquiries(list);
  });

  if (!updated) {
    return res.status(404).json({ ok: false, error: 'Inquiry not found.' });
  }
  broadcastInquiryEvent('update-inquiry', updated);
  return res.json({ ok: true, inquiry: updated });
});

app.delete('/api/inquiries/:id', requireAdmin, async (req, res) => {
  const { id } = req.params;
  let removed = false;
  await withWriteLock(async () => {
    const list = await readInquiries();
    const next = list.filter((item) => item.id !== id);
    if (next.length !== list.length) {
      removed = true;
      await writeInquiries(next);
    }
  });
  if (!removed) {
    return res.status(404).json({ ok: false, error: 'Inquiry not found.' });
  }
  broadcastInquiryEvent('delete-inquiry', { id });
  return res.json({ ok: true });
});

ensureDataFile().then(() => {
  app.listen(PORT, () => {
    console.log(`\nProxima Centauri Consultant server running at http://localhost:${PORT}`);
    console.log(`Live Staff Desk: http://localhost:${PORT}/admin.html`);
    console.log(`SMTP configured: ${isSmtpConfigured() ? 'YES' : 'NO (set SMTP_* in .env for email delivery)'}`);
  });
});

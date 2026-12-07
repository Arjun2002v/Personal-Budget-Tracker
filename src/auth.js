// Simple single-password login.
// If APP_PASSWORD is not set, the app is open (handy for local development).
const crypto = require('crypto');
const express = require('express');

const PASSWORD = process.env.APP_PASSWORD || '';
const SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update(`budget:${PASSWORD}`).digest('hex');
const COOKIE = 'budget_session';
const MAX_AGE_DAYS = 90;

const sign = (value) => crypto.createHmac('sha256', SECRET).update(value).digest('hex');

function makeToken() {
  const expires = String(Date.now() + MAX_AGE_DAYS * 864e5);
  return `${expires}.${sign(expires)}`;
}

function validToken(token) {
  if (!token) return false;
  const [expires, sig] = token.split('.');
  if (!expires || !sig || Number(expires) < Date.now()) return false;
  const expected = sign(expires);
  return sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

function readCookie(header = '', name = COOKIE) {
  const match = header.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

const isAuthed = (cookieHeader) => !PASSWORD || validToken(readCookie(cookieHeader));

const router = express.Router();

router.get('/auth', (req, res) =>
  res.json({ required: Boolean(PASSWORD), authed: isAuthed(req.headers.cookie) }));

router.post('/login', (req, res) => {
  const given = String(req.body?.password || '');
  const ok = PASSWORD &&
    crypto.timingSafeEqual(crypto.createHash('sha256').update(given).digest(), crypto.createHash('sha256').update(PASSWORD).digest());
  if (!ok) return setTimeout(() => res.status(401).json({ error: 'Wrong password' }), 600);
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie',
    `${COOKIE}=${makeToken()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_DAYS * 86400}${secure ? '; Secure' : ''}`);
  res.json({ ok: true });
});

router.post('/logout', (_req, res) => {
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

// Protects every API route registered after it
function requireAuth(req, res, next) {
  if (isAuthed(req.headers.cookie)) return next();
  res.status(401).json({ error: 'Login required' });
}

// Protects the Socket.io connection
function socketAuth(socket, next) {
  if (isAuthed(socket.handshake.headers.cookie)) return next();
  next(new Error('Login required'));
}

module.exports = { router, requireAuth, socketAuth, passwordEnabled: Boolean(PASSWORD) };

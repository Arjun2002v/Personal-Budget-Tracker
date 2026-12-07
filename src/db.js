require('dotenv').config();
// Dates ("today", "this month") follow Indian time unless TZ says otherwise
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const { Pool, Client } = require('pg');

const connectionString =
  process.env.DATABASE_URL || 'postgres://budget:budget@localhost:5432/budget_tracker';

// Hosted databases reached over the internet usually need SSL: set DATABASE_SSL=true
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined;

const options = `-c timezone=${process.env.TZ}`;
const pool = new Pool({ connectionString, ssl, options });

// A dedicated, long-lived connection for LISTEN (pooled clients get recycled).
function createListenerClient() {
  return new Client({ connectionString, ssl, options });
}

module.exports = { pool, createListenerClient, connectionString };

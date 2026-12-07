require('dotenv').config();
const { Pool, Client } = require('pg');

const connectionString =
  process.env.DATABASE_URL || 'postgres://budget:budget@localhost:5432/budget_tracker';

// Hosted databases reached over the internet usually need SSL: set DATABASE_SSL=true
const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined;

const pool = new Pool({ connectionString, ssl });

// A dedicated, long-lived connection for LISTEN (pooled clients get recycled).
function createListenerClient() {
  return new Client({ connectionString, ssl });
}

module.exports = { pool, createListenerClient, connectionString };

import { Pool } from 'pg';

const email = process.argv[2]?.trim().toLowerCase();
const action = process.argv[3] ?? 'grant';
if (!process.env.DATABASE_URL || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !['grant', 'revoke'].includes(action)) {
  throw new Error('Usage: admin-role <existing-email> [grant|revoke] with DATABASE_URL set.');
}
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  const result = await pool.query('UPDATE users SET is_admin = $1 WHERE email = $2 RETURNING id', [action === 'grant', email]);
  if (result.rowCount !== 1) throw new Error('No existing account matched that email.');
  console.info(action === 'grant' ? 'Administrator access granted.' : 'Administrator access revoked.');
} finally {
  await pool.end();
}

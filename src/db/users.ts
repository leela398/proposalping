import { Pool } from 'pg';
import { SafeUser, User } from './types.js';
import { generateMcpToken } from '../utils/tokens.js';

function mapUser(row: Record<string, unknown>): User {
  return {
    id: Number(row.id),
    email: String(row.email),
    password_hash: String(row.password_hash),
    name: String(row.name),
    mcp_token: String(row.mcp_token),
    created_at: new Date(row.created_at as string | Date),
  };
}

export function toSafeUser(user: User): SafeUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    mcp_token: user.mcp_token,
    created_at: user.created_at,
  };
}

export async function findUserByEmail(pool: Pool, email: string): Promise<User | null> {
  const normalized = email.trim().toLowerCase();
  const res = await pool.query('SELECT * FROM users WHERE email = $1 LIMIT 1', [normalized]);
  if (res.rowCount === 0) return null;
  return mapUser(res.rows[0]);
}

export async function findUserById(pool: Pool, id: number): Promise<User | null> {
  const res = await pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
  if (res.rowCount === 0) return null;
  return mapUser(res.rows[0]);
}

export async function findUserByMcpToken(pool: Pool, token: string): Promise<User | null> {
  if (!token || token.length < 16) return null;
  const res = await pool.query('SELECT * FROM users WHERE mcp_token = $1 LIMIT 1', [token]);
  if (res.rowCount === 0) return null;
  return mapUser(res.rows[0]);
}

export async function createUser(
  pool: Pool,
  input: {
    email: string;
    passwordHash: string;
    name: string;
    mcpToken?: string;
  }
): Promise<User> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const mcpToken = input.mcpToken || generateMcpToken();
  const res = await pool.query(
    `INSERT INTO users (email, password_hash, name, mcp_token)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [normalizedEmail, input.passwordHash, input.name.trim(), mcpToken]
  );
  return mapUser(res.rows[0]);
}

export async function regenerateMcpToken(pool: Pool, userId: number): Promise<string | null> {
  const newToken = generateMcpToken();
  const res = await pool.query(
    `UPDATE users SET mcp_token = $1 WHERE id = $2 RETURNING mcp_token`,
    [newToken, userId]
  );
  if (res.rowCount === 0) return null;
  return String(res.rows[0].mcp_token);
}

export async function countUsers(pool: Pool): Promise<number> {
  const res = await pool.query('SELECT COUNT(*)::int AS total FROM users');
  return Number(res.rows[0].total);
}

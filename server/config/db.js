import mysql from "mysql2/promise";
import "./env.js";

const DB_CONFIG = {
  host: process.env.DB_HOST || "127.0.0.1",
  user: process.env.DB_USER || "ruangmarket",
  password: process.env.DB_PASSWORD || "Jazman@271998",
  database: process.env.DB_NAME || "ruangmarket",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

export const pool = mysql.createPool(DB_CONFIG);

// Pool khusus untuk membaca langsung data tabel asli dari database Laravel (marketplace)
export const laravelPool = mysql.createPool({
  host: process.env.LARAVEL_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  user: process.env.LARAVEL_DB_USER || "marketplace",
  password:
    process.env.LARAVEL_DB_PASSWORD ||
    process.env.DB_PASSWORD ||
    "Jazman@271998",
  database: process.env.LARAVEL_DB_NAME || "marketplace",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

// Cek koneksi database MySQL saat startup
export async function initDb() {
  try {
    const conn = await pool.getConnection();
    console.log("[MySQL] Berhasil terhubung ke database:", DB_CONFIG.database);
    conn.release();
  } catch (err) {
    console.error("[MySQL Init Error]:", err.message);
  }
}

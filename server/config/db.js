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

export const laravelPool = mysql.createPool({
  ...DB_CONFIG,
  database: process.env.LARAVEL_DB_NAME || "marketplace",
  connectionLimit: 5,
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

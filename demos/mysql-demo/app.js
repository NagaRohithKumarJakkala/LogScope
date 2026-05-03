const mysql = require("mysql2");

const conn = mysql.createConnection({
  host: "mysql",
  user: "root",
  password: "root",
  database: "testdb"
});

conn.connect();

setInterval(() => {
  const msg = `log ${Date.now()}`;
  conn.query("CREATE TABLE IF NOT EXISTS logs (msg TEXT)");
  conn.query("INSERT INTO logs (msg) VALUES (?)", [msg]);
  console.log("[MYSQL APP]", msg);
}, 2000);

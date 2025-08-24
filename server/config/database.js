const mysql = require('mysql2');
require('dotenv').config();

// יצירת חיבור לבסיס הנתונים
const connection = mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  port: process.env.DB_PORT
});

// בדיקת חיבור
connection.connect((err) => {
  if (err) {
    console.error('Error connecting to database:', err.message);
    return;
  }
  console.log('✅ Connected to MySQL database successfully!');
});

module.exports = connection;
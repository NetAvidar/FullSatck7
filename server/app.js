const express = require('express');
const cors = require('cors');
require('dotenv').config();

// יבוא חיבור בסיס הנתונים
const db = require('./config/database');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors()); // מאפשר לReact לתקשר עם השרת
app.use(express.json()); // מאפשר לקרוא JSON מבקשות
app.use(express.urlencoded({ extended: true })); // מאפשר לקרוא form data

// נתיב בדיקה בסיסי
app.get('/', (req, res) => {
  res.json({ message: 'Events API Server is running!' });
});

// נתיב בדיקה לבסיס הנתונים
app.get('/api/test-db', (req, res) => {
  db.query('SELECT 1 + 1 AS result', (err, results) => {
    if (err) {
      return res.status(500).json({ error: 'Database connection failed' });
    }
    res.json({ 
      message: 'Database connected successfully!', 
      result: results[0].result 
    });
  });
});


// נתיב הרשמה למערכת
app.post('/api/register', (req, res) => {
  const { firstName, lastName, email, password, userType } = req.body;
  
  console.log('בקשת הרשמה עבור:', email);
  
  // בדיקות בסיסיות
  if (!firstName || !lastName || !email || !password) {
    return res.status(400).json({ 
      error: 'חסרים פרטים',
      message: 'נא למלא את כל השדות החובה' 
    });
  }
  
  // בדיקה שהמייל לא קיים כבר
  const checkEmailQuery = 'SELECT user_id FROM users WHERE email = ? LIMIT 1';
  
  db.query(checkEmailQuery, [email], (err, existingUsers) => {
    if (err) {
      console.error('שגיאה בבדיקת מייל קיים:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    // אם המייל כבר קיים
    if (existingUsers.length > 0) {
      console.log('ניסיון הרשמה עם מייל קיים:', email);
      return res.status(409).json({ 
        error: 'משתמש קיים',
        message: 'כתובת המייל כבר רשומה במערכת' 
      });
    }
    
    // יצירת משתמש חדש
    const insertUserQuery = `
      INSERT INTO users (email, password, first_name, last_name, user_type, created_at) 
      VALUES (?, ?, ?, ?, ?, NOW())
    `;
    
    const userTypeValue = userType || 'attendee';
    
    db.query(insertUserQuery, [email, password, firstName, lastName, userTypeValue], (insertErr, result) => {
      if (insertErr) {
        console.error('שגיאה ביצירת משתמש:', insertErr);
        return res.status(500).json({ error: 'שגיאה במערכת' });
      }
      
      console.log('משתמש חדש נוצר בהצלחה:', email);
      
      res.status(201).json({
        success: true,
        message: 'חשבון נוצר בהצלחה!',
        user: {
          id: result.insertId,
          email: email,
          name: `${firstName} ${lastName}`,
          type: userTypeValue
        }
      });
    });
  });
});

// נתיב כניסה פשוט ונקי
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  
  console.log('ניסיון כניסה עבור:', email);
  
  // בדיקה בסיסית שהנתונים הגיעו
  if (!email || !password) {
    return res.status(400).json({ 
      error: 'חסרים פרטי כניסה',
      message: 'נא להזין מייל וסיסמה' 
    });
  }
  
  // שאילתא פשוטה - בדיקת מייל וסיסמה יחד
  const query = 'SELECT user_id, email, first_name, last_name, user_type FROM users WHERE email = ? AND password = ? LIMIT 1';
  
  db.query(query, [email, password], (err, results) => {
    if (err) {
      console.error('שגיאה בבדיקת משתמש:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    // אם לא נמצא משתמש עם המייל והסיסמה
    if (results.length === 0) {
      console.log('ניסיון כניסה עם פרטים שגויים עבור:', email);
      return res.status(401).json({ 
        error: 'פרטי כניסה שגויים',
        message: 'משתמש או סיסמה שגויים'
      });
    }
    
    // כניסה בהצלחה!
    const user = results[0];
    console.log('כניסה בהצלחה עבור:', email);
    
    res.json({
      success: true,
      message: 'התחברות בהצלחה!',
      user: {
        id: user.user_id,
        email: user.email,
        name: `${user.first_name} ${user.last_name}`,
        type: user.user_type
      }
    });
  });
});

// נתיב לקבלת כל האירועים (בדיקה)
app.get('/api/events', (req, res) => {
  const query = `
    SELECT 
      e.event_id,
      e.title,
      e.description,
      e.category,
      e.event_date,
      e.event_time,
      e.price,
      e.current_attendees,
      e.max_attendees,
      v.name as venue_name,
      v.address as venue_address,
      CONCAT(u.first_name, ' ', u.last_name) as organizer_name
    FROM events e
    JOIN venues v ON e.venue_id = v.venue_id
    JOIN users u ON e.organizer_id = u.user_id
    ORDER BY e.event_date ASC
  `;
  
  db.query(query, (err, results) => {
    if (err) {
      console.error('Error fetching events:', err);
      return res.status(500).json({ error: 'Failed to fetch events' });
    }
    res.json(results);
  });
});

// נתיב לקבלת אירוע ספציפי
app.get('/api/events/:eventId', (req, res) => {
  const { eventId } = req.params;
  
  console.log('מבקש פרטי אירוע:', eventId);
  
  // בדיקה שה-ID הוא מספר
  if (!eventId || isNaN(eventId)) {
    return res.status(400).json({ 
      error: 'מזהה אירוע לא תקין',
      message: 'נדרש מזהה אירוע תקין' 
    });
  }
  
  const query = `
    SELECT 
      e.event_id,
      e.title,
      e.description,
      e.category,
      e.event_date,
      e.event_time,
      e.price,
      e.current_attendees,
      e.max_attendees,
      e.event_image,
      v.venue_id,
      v.name as venue_name,
      v.address as venue_address,
      v.max_capacity as venue_capacity,
      u.user_id as organizer_id,
      CONCAT(u.first_name, ' ', u.last_name) as organizer_name,
      u.user_type as organizer_type
    FROM events e
    JOIN venues v ON e.venue_id = v.venue_id
    JOIN users u ON e.organizer_id = u.user_id
    WHERE e.event_id = ?
    LIMIT 1
  `;
  
  db.query(query, [eventId], (err, results) => {
    if (err) {
      console.error('שגיאה בשליפת אירוע:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    // אם האירוע לא נמצא
    if (results.length === 0) {
      console.log('אירוע לא נמצא:', eventId);
      return res.status(404).json({ 
        error: 'אירוע לא נמצא',
        message: 'האירוע המבוקש לא קיים במערכת' 
      });
    }
    
    const event = results[0];
    console.log('אירוע נמצא:', event.title);
    
    res.json(event);
  });
});



// נתיב הזמנת כרטיסים
app.post('/api/bookings', (req, res) => {
  const { eventId, quantity, totalPrice } = req.body;
  
  // זמני - נשתמש במשתמש קבוע (אחר כך נשלוף מה-token)
  const userId = 2; // Sara Levi
  
  console.log('בקשת הזמנה:', { userId, eventId, quantity, totalPrice });
  
  // בדיקות בסיסיות
  if (!eventId || !quantity || quantity <= 0) {
    return res.status(400).json({ 
      error: 'נתונים חסרים',
      message: 'נדרשים פרטי אירוע וכמות תקינה' 
    });
  }
  
  // בדיקת זמינות במסד הנתונים
  const checkAvailabilityQuery = `
    SELECT current_attendees, max_attendees, title, price
    FROM events 
    WHERE event_id = ?
  `;
  
  db.query(checkAvailabilityQuery, [eventId], (err, eventResults) => {
    if (err) {
      console.error('שגיאה בבדיקת זמינות:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    if (eventResults.length === 0) {
      return res.status(404).json({ 
        error: 'אירוע לא נמצא',
        message: 'האירוע המבוקש לא קיים' 
      });
    }
    
    const event = eventResults[0];
    const available = event.max_attendees - event.current_attendees;
    
    // בדיקת זמינות
    if (quantity > available) {
      return res.status(409).json({ 
        error: 'אין מספיק מקומות',
        message: `זמינים רק ${available} כרטיסים` 
      });
    }
    
    // בדיקת מחיר
    const expectedPrice = quantity * parseFloat(event.price);
    if (Math.abs(totalPrice - expectedPrice) > 0.01) {
      return res.status(400).json({ 
        error: 'מחיר לא תקין',
        message: 'יש אי התאמה במחיר הכולל' 
      });
    }
    
    // יצירת ההזמנה
    const insertBookingQuery = `
      INSERT INTO bookings (user_id, event_id, quantity, total_price, booking_date) 
      VALUES (?, ?, ?, ?, NOW())
    `;
    
    db.query(insertBookingQuery, [userId, eventId, quantity, totalPrice], (insertErr, bookingResult) => {
      if (insertErr) {
        console.error('שגיאה ביצירת הזמנה:', insertErr);
        return res.status(500).json({ error: 'שגיאה במערכת' });
      }
      
      // עדכון מספר המשתתפים באירוע
      const updateEventQuery = `
        UPDATE events 
        SET current_attendees = current_attendees + ? 
        WHERE event_id = ?
      `;
      
      db.query(updateEventQuery, [quantity, eventId], (updateErr, updateResult) => {
        if (updateErr) {
          console.error('שגיאה בעדכון אירוע:', updateErr);
          // במקרה של שגיאה - נמחק את ההזמנה שנוצרה
          db.query('DELETE FROM bookings WHERE booking_id = ?', [bookingResult.insertId]);
          return res.status(500).json({ error: 'שגיאה במערכת' });
        }
        
        console.log(`הזמנה נוצרה בהצלחה: ${bookingResult.insertId}`);
        
        res.status(201).json({
          success: true,
          message: 'ההזמנה בוצעה בהצלחה!',
          data: {
            bookingId: bookingResult.insertId,
            eventTitle: event.title,
            quantity: quantity,
            totalPrice: totalPrice,
            bookingDate: new Date().toISOString()
          }
        });
      });
    });
  });
});



// נתיב לקבלת הזמנות המשתמש
app.get('/api/user/bookings', (req, res) => {
  // זמני - נשתמש במשתמש קבוע (אחר כך נשלוף מה-token)
  const userId = 2; // Sara Levi
  
  console.log('מבקש הזמנות עבור משתמש:', userId);
  
  const query = `
    SELECT 
      b.booking_id,
      b.quantity,
      b.total_price,
      b.booking_date,
      e.event_id,
      e.title as event_title,
      e.description as event_description,
      e.event_date,
      e.event_time,
      e.category,
      v.name as venue_name,
      v.address as venue_address,
      CONCAT(u.first_name, ' ', u.last_name) as organizer_name
    FROM bookings b
    JOIN events e ON b.event_id = e.event_id
    JOIN venues v ON e.venue_id = v.venue_id
    JOIN users u ON e.organizer_id = u.user_id
    WHERE b.user_id = ?
    ORDER BY e.event_date ASC
  `;
  
  db.query(query, [userId], (err, results) => {
    if (err) {
      console.error('שגיאה בשליפת הזמנות:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    console.log(`נמצאו ${results.length} הזמנות עבור המשתמש`);
    res.json(results);
  });
});



// הפעלת השרת
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`📊 Test database: http://localhost:${PORT}/api/test-db`);
  console.log(`🎉 Events API: http://localhost:${PORT}/api/events`);
  console.log(`🔐 Login API: http://localhost:${PORT}/api/login`);
});

//////
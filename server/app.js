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

// נתיב לקבלת אירועים של מארגן ספציפי
app.get('/api/organizer/:organizerId/events', (req, res) => {
  const { organizerId } = req.params;
  
  console.log('מבקש אירועים של מארגן:', organizerId);
  
  // בדיקה שה-organizerId הוא מספר
  if (!organizerId || isNaN(organizerId)) {
    return res.status(400).json({ 
      error: 'מזהה מארגן לא תקין',
      message: 'נדרש מזהה מארגן תקין' 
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
      e.created_at,
      CASE 
        WHEN e.event_date < CURDATE() THEN 'past'
        ELSE 'active' 
      END as status,
      v.name as venue_name,
      v.address as venue_address,
      COUNT(b.booking_id) as total_bookings
    FROM events e
    JOIN venues v ON e.venue_id = v.venue_id
    LEFT JOIN bookings b ON e.event_id = b.event_id
    WHERE e.organizer_id = ?
    GROUP BY e.event_id
    ORDER BY e.event_date DESC
  `;
  
  db.query(query, [organizerId], (err, results) => {
    if (err) {
      console.error('שגיאה בשליפת אירועי מארגן:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    console.log(`נמצאו ${results.length} אירועים עבור המארגן`);
    res.json(results);
  });
});

// נתיב לביטול אירוע
app.put('/api/events/:eventId/cancel', (req, res) => {
  const { eventId } = req.params;
  
  console.log('בקשת ביטול אירוע:', eventId);
  
  // בדיקה שה-eventId הוא מספר
  if (!eventId || isNaN(eventId)) {
    return res.status(400).json({ 
      error: 'מזהה אירוע לא תקין',
      message: 'נדרש מזהה אירוע תקין' 
    });
  }
  
  // בדיקה שהאירוע קיים ובעתיד
  const checkEventQuery = `
    SELECT event_id, title, event_date, current_attendees, organizer_id
    FROM events 
    WHERE event_id = ? AND event_date >= CURDATE()
  `;
  
  db.query(checkEventQuery, [eventId], (err, eventResults) => {
    if (err) {
      console.error('שגיאה בבדיקת אירוע:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    if (eventResults.length === 0) {
      return res.status(404).json({ 
        error: 'אירוע לא נמצא',
        message: 'האירוע לא קיים או כבר עבר' 
      });
    }
    
    const event = eventResults[0];
    
    // עדכון סטטוס האירוע לבוטל
    const updateEventQuery = `
      UPDATE events 
      SET status = 'cancelled'
      WHERE event_id = ?
    `;
    
    db.query(updateEventQuery, [eventId], (updateErr, updateResult) => {
      if (updateErr) {
        console.error('שגיאה בביטול אירוע:', updateErr);
        return res.status(500).json({ error: 'שגיאה במערכת' });
      }
      
      console.log(`אירוע ${eventId} בוטל בהצלחה`);
      
      // TODO: בעתיד - החזרת תשלומים למשתתפים
      
      res.json({
        success: true,
        message: 'האירוע בוטל בהצלחה',
        data: {
          eventId: eventId,
          title: event.title,
          affectedAttendees: event.current_attendees
        }
      });
    });
  });
});

// נתיב לקבלת הזמנות משתמש ספציפי
app.get('/api/user/:userId/bookings', (req, res) => {
  const { userId } = req.params;
  
  console.log('מבקש הזמנות עבור משתמש:', userId);
  
  // בדיקה שה-userId הוא מספר
  if (!userId || isNaN(userId)) {
    return res.status(400).json({ 
      error: 'מזהה משתמש לא תקין',
      message: 'נדרש מזהה משתמש תקין' 
    });
  }
  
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

// נתיב לקבלת רשימת מקומות
app.get('/api/venues', (req, res) => {
  console.log('מבקש רשימת מקומות');
  
  const query = `
    SELECT 
      venue_id,
      name,
      address,
      max_capacity,
      venue_image
    FROM venues
    ORDER BY name ASC
  `;
  
  db.query(query, (err, results) => {
    if (err) {
      console.error('שגיאה בשליפת מקומות:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    console.log(`נמצאו ${results.length} מקומות`);
    res.json(results);
  });
});

// נתיב ליצירת אירוע חדש
app.post('/api/events', (req, res) => {
  const { 
    title, description, category, eventDate, eventTime, 
    price, maxAttendees, venueId, organizerId 
  } = req.body;
  
  console.log('בקשת יצירת אירוע:', { title, organizerId, venueId });
  
  // בדיקות בסיסיות
  if (!title || !description || !category || !eventDate || !eventTime || 
      !maxAttendees || !venueId || !organizerId) {
    return res.status(400).json({ 
      error: 'נתונים חסרים',
      message: 'נא למלא את כל השדות החובה' 
    });
  }
  
  // בדיקת תאריך בעתיד
  const eventDateTime = new Date(`${eventDate}T${eventTime}`);
  if (eventDateTime <= new Date()) {
    return res.status(400).json({ 
      error: 'תאריך לא תקין',
      message: 'האירוע חייב להיות בעתיד' 
    });
  }
  
  // בדיקת מארגן קיים
  const checkOrganizerQuery = 'SELECT user_id, user_type FROM users WHERE user_id = ? AND user_type = "organizer"';
  
  db.query(checkOrganizerQuery, [organizerId], (err, organizerResults) => {
    if (err) {
      console.error('שגיאה בבדיקת מארגן:', err);
      return res.status(500).json({ error: 'שגיאה במערכת' });
    }
    
    if (organizerResults.length === 0) {
      return res.status(403).json({ 
        error: 'אין הרשאה',
        message: 'רק מארגנים יכולים ליצור אירועים' 
      });
    }
    
    // בדיקת מקום קיים
    const checkVenueQuery = 'SELECT venue_id, max_capacity FROM venues WHERE venue_id = ?';
    
    db.query(checkVenueQuery, [venueId], (venueErr, venueResults) => {
      if (venueErr) {
        console.error('שגיאה בבדיקת מקום:', venueErr);
        return res.status(500).json({ error: 'שגיאה במערכת' });
      }
      
      if (venueResults.length === 0) {
        return res.status(400).json({ 
          error: 'מקום לא קיים',
          message: 'המקום שנבחר לא קיים במערכת' 
        });
      }
      
      const venue = venueResults[0];
      
      // בדיקה שמספר המשתתפים לא חורג מקיבולת המקום
      if (parseInt(maxAttendees) > venue.max_capacity) {
        return res.status(400).json({ 
          error: 'חריגה מקיבולת',
          message: `המקום מכיל עד ${venue.max_capacity} איש בלבד` 
        });
      }
      
      // יצירת האירוע
      const insertEventQuery = `
        INSERT INTO events (
          organizer_id, venue_id, title, description, category, 
          event_date, event_time, price, max_attendees, current_attendees, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NOW())
      `;
      
      const finalPrice = parseFloat(price) || 0;
      
      db.query(insertEventQuery, [
        organizerId, venueId, title, description, category, 
        eventDate, eventTime, finalPrice, maxAttendees
      ], (insertErr, result) => {
        if (insertErr) {
          console.error('שגיאה ביצירת אירוע:', insertErr);
          return res.status(500).json({ error: 'שגיאה במערכת' });
        }
        
        console.log(`אירוע חדש נוצר בהצלחה: ${result.insertId}`);
        
        res.status(201).json({
          success: true,
          message: 'האירוע נוצר בהצלחה!',
          data: {
            eventId: result.insertId,
            title: title,
            eventDate: eventDate,
            eventTime: eventTime
          }
        });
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
  const { eventId, quantity, totalPrice, userId } = req.body;
  
  // אם לא הגיע userId מהקלייט - השתמש ברירת מחדל
  const finalUserId = userId || 2;
  
  console.log('בקשת הזמנה:', { userId: finalUserId, eventId, quantity, totalPrice });
  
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
    
    db.query(insertBookingQuery, [finalUserId, eventId, quantity, totalPrice], (insertErr, bookingResult) => {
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

// הפעלת השרת
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`📊 Test database: http://localhost:${PORT}/api/test-db`);
  console.log(`🎉 Events API: http://localhost:${PORT}/api/events`);
  console.log(`🔐 Login API: http://localhost:${PORT}/api/login`);
});
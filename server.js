const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const QRCode = require('qrcode');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// 初始化数据库
const db = new sqlite3.Database('./messages.db');

// 创建表结构
db.serialize(() => {
  // 用户表
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // 配对关系表
  db.run(`CREATE TABLE IF NOT EXISTS pairs (
    id TEXT PRIMARY KEY,
    user1_id TEXT NOT NULL,
    user2_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user1_id) REFERENCES users(id),
    FOREIGN KEY (user2_id) REFERENCES users(id),
    UNIQUE(user1_id, user2_id)
  )`);

  // 留言表
  db.run(`CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    sender_id TEXT NOT NULL,
    receiver_id TEXT NOT NULL,
    content TEXT NOT NULL,
    pair_id TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (sender_id) REFERENCES users(id),
    FOREIGN KEY (receiver_id) REFERENCES users(id),
    FOREIGN KEY (pair_id) REFERENCES pairs(id)
  )`);
});

// API路由

// 创建新用户
app.post('/api/users', (req, res) => {
  const { username } = req.body;
  const userId = uuidv4();
  
  db.run('INSERT INTO users (id, username) VALUES (?, ?)', [userId, username], function(err) {
    if (err) {
      return res.status(400).json({ error: '用户名已存在' });
    }
    res.json({ userId, username });
  });
});

// 获取用户二维码
app.get('/api/users/:userId/qr', async (req, res) => {
  const { userId } = req.params;
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const qrData = `${baseUrl}/scan/${userId}`;
  
  try {
    const qrCode = await QRCode.toDataURL(qrData);
    res.json({ qrCode, url: qrData });
  } catch (error) {
    res.status(500).json({ error: '生成二维码失败' });
  }
});

// 扫描二维码页面
app.get('/scan/:userId', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'scan.html'));
});

// 创建配对关系
app.post('/api/pairs', (req, res) => {
  const { scannerId, targetUserId, scannerUsername } = req.body;
  const pairId = uuidv4();
  
  // 确保scannerId存在
  db.get('SELECT id FROM users WHERE id = ?', [scannerId], (err, row) => {
    if (!row) {
      // 创建扫描者用户
      db.run('INSERT INTO users (id, username) VALUES (?, ?)', [scannerId, scannerUsername], function(err) {
        if (err) {
          return res.status(400).json({ error: '创建用户失败' });
        }
        createPair(scannerId, targetUserId, pairId, res);
      });
    } else {
      createPair(scannerId, targetUserId, pairId, res);
    }
  });
});

function createPair(user1Id, user2Id, pairId, res) {
  // 确保user1_id < user2_id 避免重复配对
  const [finalUser1Id, finalUser2Id] = user1Id < user2Id ? [user1Id, user2Id] : [user2Id, user1Id];
  
  db.run('INSERT OR IGNORE INTO pairs (id, user1_id, user2_id) VALUES (?, ?, ?)', 
    [pairId, finalUser1Id, finalUser2Id], function(err) {
    if (err) {
      return res.status(400).json({ error: '配对失败' });
    }
    if (this.changes === 0) {
      // 配对已存在，获取现有配对ID
      db.get('SELECT id FROM pairs WHERE (user1_id = ? AND user2_id = ?) OR (user1_id = ? AND user2_id = ?)', 
        [finalUser1Id, finalUser2Id, finalUser2Id, finalUser1Id], (err, row) => {
        if (err) {
          return res.status(500).json({ error: '查询配对失败' });
        }
        res.json({ pairId: row.id });
      });
    } else {
      res.json({ pairId });
    }
  });
}

// 发送留言
app.post('/api/messages', (req, res) => {
  const { senderId, receiverId, content, pairId } = req.body;
  const messageId = uuidv4();
  
  db.run('INSERT INTO messages (id, sender_id, receiver_id, content, pair_id) VALUES (?, ?, ?, ?, ?)', 
    [messageId, senderId, receiverId, content, pairId], function(err) {
    if (err) {
      return res.status(400).json({ error: '发送留言失败' });
    }
    res.json({ messageId, created_at: new Date().toISOString() });
  });
});

// 获取配对留言
app.get('/api/pairs/:pairId/messages', (req, res) => {
  const { pairId } = req.params;
  
  db.all(`SELECT m.*, u1.username as sender_name, u2.username as receiver_name 
    FROM messages m 
    JOIN users u1 ON m.sender_id = u1.id 
    JOIN users u2 ON m.receiver_id = u2.id 
    WHERE m.pair_id = ? 
    ORDER BY m.created_at ASC`, [pairId], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: '获取留言失败' });
    }
    res.json(rows);
  });
});

// 获取用户信息
app.get('/api/users/:userId', (req, res) => {
  const { userId } = req.params;
  
  db.get('SELECT id, username, created_at FROM users WHERE id = ?', [userId], (err, row) => {
    if (err) {
      return res.status(500).json({ error: '获取用户信息失败' });
    }
    if (!row) {
      return res.status(404).json({ error: '用户不存在' });
    }
    res.json(row);
  });
});

// 获取用户的所有配对
app.get('/api/users/:userId/pairs', (req, res) => {
  const { userId } = req.params;
  
  db.all(`SELECT p.*, 
    CASE 
      WHEN p.user1_id = ? THEN u2.username 
      ELSE u1.username 
    END as partner_name,
    CASE 
      WHEN p.user1_id = ? THEN p.user2_id 
      ELSE p.user1_id 
    END as partner_id
    FROM pairs p
    JOIN users u1 ON p.user1_id = u1.id
    JOIN users u2 ON p.user2_id = u2.id
    WHERE p.user1_id = ? OR p.user2_id = ?
    ORDER BY p.created_at DESC`, [userId, userId, userId, userId], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: '获取配对失败' });
    }
    res.json(rows);
  });
});

app.listen(PORT, () => {
  console.log(`服务器运行在端口 ${PORT}`);
  console.log(`访问 http://localhost:${PORT} 查看应用`);
});
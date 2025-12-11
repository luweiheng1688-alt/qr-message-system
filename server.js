const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;

// 中间件
app.use(express.json());
app.use(express.static('public'));

// 简单的测试路由 - 确保服务器正常运行
app.get('/api/test', (req, res) => {
  res.json({ 
    message: '二维码留言系统服务器运行正常！', 
    timestamp: new Date().toISOString(),
    version: '1.0.0'
  });
});

// 主页路由
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`🚀 服务器运行在端口 ${PORT}`);
  console.log(`📱 访问 http://localhost:${PORT} 查看应用`);
});
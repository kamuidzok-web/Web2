const express = require("express");
const path = require("path");
const sqlite3 = require("sqlite3").verbose();
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH ||
  "a64c4133787f66a6a8f9bc82b3e9274abfe6914a4511caa960d15d883020a07a";

app.use(express.json({limit:"64kb"}));
app.use(express.static(path.join(__dirname, "public")));

const db = new sqlite3.Database(process.env.DB_FILE || path.join(__dirname, "data.sqlite"));

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS config (
    id INTEGER PRIMARY KEY CHECK(id=1),
    mainLink TEXT NOT NULL DEFAULT 'https://example.com',
    proofLink TEXT NOT NULL DEFAULT 'https://example.com/minhchung',
    taskNote TEXT NOT NULL DEFAULT 'Vui lòng hoàn thành nhiệm vụ đúng yêu cầu và gửi minh chứng đầy đủ.'
  )`);
  db.run(`INSERT OR IGNORE INTO config(id) VALUES(1)`);
});

let clients = new Set();

function getConfig(cb) {
  db.get("SELECT mainLink, proofLink, taskNote FROM config WHERE id=1", cb);
}

function broadcast(config) {
  const payload = `data: ${JSON.stringify(config)}\n\n`;
  for (const res of clients) res.write(payload);
}

function sha256(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function auth(req, res, next) {
  const token = req.headers.authorization || "";
  if (token !== `Bearer ${process.env.ADMIN_TOKEN || "CHANGE_THIS_TOKEN"}`) {
    return res.status(401).json({error:"Unauthorized"});
  }
  next();
}

app.get("/api/config", (req,res) => {
  getConfig((err,row) => {
    if (err) return res.status(500).json({error:"Database error"});
    res.json(row);
  });
});

app.get("/api/events", (req,res) => {
  res.setHeader("Content-Type","text/event-stream");
  res.setHeader("Cache-Control","no-cache");
  res.setHeader("Connection","keep-alive");
  res.flushHeaders();
  clients.add(res);

  getConfig((err,row) => {
    if (!err && row) res.write(`data: ${JSON.stringify(row)}\n\n`);
  });

  req.on("close", () => clients.delete(res));
});

app.post("/api/admin/login", (req,res) => {
  const password = String(req.body?.password || "");
  if (sha256(password) !== ADMIN_PASSWORD_HASH) {
    return res.status(401).json({error:"Sai mật khẩu"});
  }
  const token = process.env.ADMIN_TOKEN || "CHANGE_THIS_TOKEN";
  res.json({token});
});

app.put("/api/config", auth, (req,res) => {
  const mainLink = String(req.body?.mainLink || "").trim();
  const proofLink = String(req.body?.proofLink || "").trim();
  const taskNote = String(req.body?.taskNote || "").trim();

  if (!/^https?:\/\/\S+$/i.test(mainLink) ||
      !/^https?:\/\/\S+$/i.test(proofLink)) {
    return res.status(400).json({error:"Link phải bắt đầu bằng http:// hoặc https://"});
  }
  if (taskNote.length > 5000) {
    return res.status(400).json({error:"Ghi chú quá dài"});
  }

  db.run(
    "UPDATE config SET mainLink=?, proofLink=?, taskNote=? WHERE id=1",
    [mainLink, proofLink, taskNote],
    err => {
      if (err) return res.status(500).json({error:"Không thể lưu"});
      getConfig((e,row) => {
        if (e) return res.status(500).json({error:"Không thể đọc cấu hình"});
        broadcast(row);
        res.json(row);
      });
    }
  );
});

app.get("*", (req,res) => {
  res.sendFile(path.join(__dirname,"public","index.html"));
});

app.listen(PORT, () => console.log(`Web 2 running on port ${PORT}`));

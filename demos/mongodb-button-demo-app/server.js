import express from "express";
import { MongoClient } from "mongodb";

const app = express();
const PORT = process.env.PORT || 3002;
const MONGODB_URI = process.env.MONGODB_URI || "mongodb://mongo:27017/mongo_demo";
const MONGODB_DB = process.env.MONGODB_DB || "mongo_demo";

let mongoClient = null;
let mongoCollection = null;

app.use(express.json());

async function connectMongo() {
  try {
    mongoClient = new MongoClient(MONGODB_URI);
    await mongoClient.connect();
    mongoCollection = mongoClient.db(MONGODB_DB).collection("button_clicks");
    console.log(`MongoDB connected: ${MONGODB_URI}`);
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
  }
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "mongodb-demo-app" });
});

app.get("/api/mongo-health", async (_req, res) => {
  try {
    if (!mongoCollection) {
      return res.status(503).json({ ok: false, error: "MongoDB not connected" });
    }

    await mongoCollection.estimatedDocumentCount();
    return res.json({ ok: true, connected: true });
  } catch (error) {
    return res.status(500).json({ ok: false, connected: false, error: error.message });
  }
});

app.post("/api/click", async (req, res) => {
  const { label, message } = req.body ?? {};

  if (!message) {
    return res.status(400).json({ ok: false, error: "message is required" });
  }

  if (!mongoCollection) {
    return res.status(503).json({ ok: false, error: "MongoDB not connected" });
  }

  try {
    const timestamp = new Date().toISOString();
    const document = {
      label: label || "button-click",
      message: String(message),
      source: "mongodb-demo-app",
      createdAt: timestamp,
    };

    const insertResult = await mongoCollection.insertOne(document);
    return res.json({
      ok: true,
      timestamp,
      insertedId: insertResult.insertedId.toString(),
    });
  } catch (error) {
    return res.status(500).json({ ok: false, error: error.message });
  }
});

connectMongo()
  .catch((error) => {
    console.error("Failed to connect MongoDB:", error.message);
  })
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`MongoDB demo app listening on http://localhost:${PORT}`);
    });
  });

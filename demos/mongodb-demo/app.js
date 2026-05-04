const { MongoClient } = require("mongodb");

(async () => {
  const client = new MongoClient("mongodb://mongo:27017");
  await client.connect();
  const db = client.db("test");

  setInterval(async () => {
    const log = { msg: "mongo log", time: new Date() };
    await db.collection("logs").insertOne(log);
    console.log("[MONGO APP]", log);
  }, 2000);
})();

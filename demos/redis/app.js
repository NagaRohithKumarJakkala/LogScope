const redis = require("redis");

(async () => {
  const client = redis.createClient({ url: "redis://redis:6379" });
  await client.connect();

  setInterval(async () => {
    const msg = `redis log ${Date.now()}`;
    await client.lPush("logs", msg);
    console.log("[REDIS APP]", msg);
  }, 2000);
})();

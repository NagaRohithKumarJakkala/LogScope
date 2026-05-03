const axios = require("axios");

setInterval(async () => {
  const log = { message: "elastic log", time: new Date() };

  await axios.post("http://elastic:9200/logs/_doc", log);
  console.log("[ELASTIC]", log);
}, 2000);

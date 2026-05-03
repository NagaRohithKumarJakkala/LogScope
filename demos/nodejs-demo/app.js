const http = require("http");

http.createServer((req, res) => {
  console.log(`[NODE] ${req.method} ${req.url}`);
  res.end("Hello");
}).listen(3000);

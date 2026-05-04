const { Kafka } = require("kafkajs");

const kafka = new Kafka({ brokers: ["kafka:9092"] });
const producer = kafka.producer();

(async () => {
  await producer.connect();

  setInterval(async () => {
    const msg = `kafka log ${Date.now()}`;
    await producer.send({
      topic: "logs",
      messages: [{ value: msg }]
    });
    console.log("[KAFKA]", msg);
  }, 2000);
})();

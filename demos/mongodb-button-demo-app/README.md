# MongoDB Button Demo App

A simple Node.js/Express app that writes button-click events to MongoDB on request.

## Quick Start

```bash
docker compose up -d
```

### Health Checks

```bash
curl http://localhost:3002/api/health
curl http://localhost:3002/api/mongo-health
```

### Send a Click Event

```bash
curl -X POST http://localhost:3002/api/click \
  -H "Content-Type: application/json" \
  -d '{"label": "test-button", "message": "Button clicked from curl"}'
```

### View Data in MongoDB

```bash
docker compose exec mongo mongosh mongo_demo --eval "db.button_clicks.find().pretty()"
```

## Endpoints

- **GET /api/health** — Returns service status
- **GET /api/mongo-health** — Returns MongoDB connection status
- **POST /api/click** — Insert a button-click event into MongoDB
  - Body: `{ "label": "string", "message": "string" }`
  - Response: `{ "ok": true, "timestamp": "ISO8601", "insertedId": "id" }`

## Stop

```bash
docker compose down
```

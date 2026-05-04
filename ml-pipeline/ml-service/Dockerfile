FROM python:3.11-slim

WORKDIR /app

# Install system deps for LightGBM
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY train.py .
COPY app.py .
COPY drain.py .
COPY feature_store.py .
COPY drift_monitor.py .
COPY milvus_store.py .
COPY entrypoint.sh /usr/local/bin/ml-service-entrypoint.sh

RUN chmod 0755 /usr/local/bin/ml-service-entrypoint.sh

ENV MODEL_DIR=/models
RUN mkdir -p /models

EXPOSE 8000

HEALTHCHECK --interval=20s --timeout=5s --start-period=60s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health')"

ENTRYPOINT ["/usr/local/bin/ml-service-entrypoint.sh"]
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--log-level", "info"]

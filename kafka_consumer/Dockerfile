FROM python:3.11-slim

WORKDIR /app

COPY kafka_consumer/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY kafka_consumer/src/ ./src/
COPY warehouse/ ./warehouse/

CMD ["python", "-m", "src.main"]

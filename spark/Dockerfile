# Bitnami removed bitnami/spark from Docker Hub. This copy gets no more updates, but
# docker-compose.yml relies on its /opt/bitnami scripts.
FROM bitnamilegacy/spark:3.5

USER root

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY . /app/
WORKDIR /app

USER 1001

# OpenDesk Self-Hosted Enterprise Server (Apache-2.0)
FROM node:22-alpine

WORKDIR /app
RUN addgroup -S opendesk && adduser -S opendesk -G opendesk

COPY apps/enterprise-server ./apps/enterprise-server
COPY docs/openapi.yaml ./docs/openapi.yaml
COPY packages/plugin-sdk ./packages/plugin-sdk

RUN mkdir -p /data && chown -R opendesk:opendesk /app /data
USER opendesk

ENV OPENDESK_ENTERPRISE_PORT=8082
EXPOSE 8082

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8082/api/v1/health || exit 1

CMD ["node", "apps/enterprise-server/server.js"]

# Production multi-stage Dockerfile for AWS App Runner, ECS Fargate, EC2, or GCP Cloud Run
# Pass `--build-arg VITE_API_BASE_URL=https://api.yourdomain.com` for split-domain cloud deployments,
# or leave blank and set runtime `API_UPSTREAM=http://server:8080` for single-origin reverse-proxy deployments.
FROM node:20-alpine AS build
WORKDIR /app
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
RUN printf '#!/bin/sh\nset -e\nif [ -n "${API_UPSTREAM:-}" ]; then\n  cat > /etc/nginx/conf.d/api-proxy.inc <<EOF\nlocation /api/ {\n  proxy_pass ${API_UPSTREAM};\n  proxy_http_version 1.1;\n  proxy_set_header Host \\$host;\n  proxy_set_header X-Real-IP \\$remote_addr;\n  proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;\n  proxy_set_header X-Forwarded-Proto \\$scheme;\n}\nlocation /v1/ {\n  proxy_pass ${API_UPSTREAM};\n  proxy_http_version 1.1;\n  proxy_set_header Host \\$host;\n  proxy_set_header X-Real-IP \\$remote_addr;\n  proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;\n  proxy_set_header X-Forwarded-Proto \\$scheme;\n  proxy_request_buffering off;\n  proxy_read_timeout 300s;\n}\nlocation /ws {\n  proxy_pass ${API_UPSTREAM};\n  proxy_http_version 1.1;\n  proxy_set_header Upgrade \\$http_upgrade;\n  proxy_set_header Connection "upgrade";\n  proxy_set_header Host \\$host;\n  proxy_set_header X-Forwarded-For \\$proxy_add_x_forwarded_for;\n  proxy_set_header X-Forwarded-Proto \\$scheme;\n  proxy_read_timeout 3600s;\n}\nEOF\nelse\n  : > /etc/nginx/conf.d/api-proxy.inc\nfi\n' > /docker-entrypoint.d/40-api-proxy.sh && chmod +x /docker-entrypoint.d/40-api-proxy.sh
EXPOSE 8080
CMD ["nginx", "-g", "daemon off;"]

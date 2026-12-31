FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# Plain Alpine (not nginx:alpine) so nginx and nginx-mod-http-brotli come from
# the SAME apk repo build and share one ABI version. The official nginx:alpine
# image ships an nginx.org-built binary that doesn't match Alpine's own
# nginx-mod-http-brotli package version, and nginx refuses to load a dynamic
# module built against a different nginx version ("module ... version X
# instead of Y") — verified against nginx:1.27-alpine and nginx:1.27-bookworm
# before picking this path.
FROM alpine:3.25

RUN apk add --no-cache nginx nginx-mod-http-brotli

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf

RUN mkdir -p /run/nginx

# 80: behind Caddy. 8080: opened directly, for development (nginx.conf).
EXPOSE 80 8080

CMD ["nginx", "-g", "daemon off;"]

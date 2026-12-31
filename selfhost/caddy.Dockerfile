# The edge of a self-hosted AVIkeep server: Caddy with the HTTPS modes
# baked in. Nothing is mounted from the host, so it also runs unchanged on
# hosts with SELinux (which would refuse an unlabelled mount).
# docker-compose.selfhost.yml picks the mode with AVIKEEP_HTTPS_MODE.
FROM caddy:2-alpine

COPY Caddyfile.local Caddyfile.letsencrypt Caddyfile.local-ca Caddyfile.behind-proxy avikeep-site.caddy /etc/caddy/

# Extra global options, one *.caddy file each; empty unless you add one.
RUN mkdir -p /etc/caddy/global.d

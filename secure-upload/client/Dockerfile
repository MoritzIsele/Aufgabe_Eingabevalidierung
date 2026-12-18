FROM nginx:alpine

# Template: ${API_KEY} wird beim Containerstart eingesetzt (envsubst des offiziellen nginx-Images)
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY web /usr/share/nginx/html

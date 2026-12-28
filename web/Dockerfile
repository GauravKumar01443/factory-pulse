FROM node:22-slim AS build
WORKDIR /srv/web
COPY web/package*.json ./
RUN npm ci
COPY shared /srv/shared
COPY web ./
ARG VITE_API_URL=http://localhost:8000
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:alpine
COPY --from=build /srv/web/dist /usr/share/nginx/html

FROM node:22-alpine AS build
WORKDIR /app
COPY . .
RUN node scripts/build.mjs

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY server.mjs ./server.mjs
ENV HOST=0.0.0.0 SITE_PORT=18400
USER node
EXPOSE 18400
CMD ["node", "server.mjs"]
